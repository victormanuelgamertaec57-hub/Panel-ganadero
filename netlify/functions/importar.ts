/**
 * /api/importar — Importación masiva de lotes para GanApp, pensada para que cualquier IA la use.
 *
 *   GET  /api/importar  → instrucciones y esquema (público, sin datos)
 *   POST /api/importar  → importa lotes (requiere clave en header x-api-key)
 *
 * Variables de entorno (Netlify): IMPORT_API_KEY, GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_SHEET_ID
 */
import { timingSafeEqual } from 'node:crypto'
import {
  CATEGORIAS_ANIMALES, RAZONES_VENTA, HOJAS, ENCABEZADOS, MAX_LOTES_POR_PETICION,
  normalizarLote, claveDuplicado, filaLote, filasAnimales, filasGastos, filasDistribucion,
  type LoteNormalizado,
} from '../lib/lotes.ts'
import { HojaGoogle, leerCuentaServicio } from '../lib/sheetsApi.ts'

const json = (cuerpo: unknown, status = 200): Response =>
  new Response(JSON.stringify(cuerpo, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const clavesIguales = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const EJEMPLO = {
  dryRun: true,
  lotes: [
    {
      fecha: '2026-03-14',
      nombreLote: 'Venta Marzo - Frigorífico del Sur',
      comprador: 'Frigorífico del Sur',
      razonVenta: 'Venta comercial',
      observaciones: 'Pago a 8 días',
      animales: [
        { categoriaAnimal: 'Novillo Pesado', cantidadCabezas: 40, pesoTotalKg: 19200, modalidadPrecio: 'por_kg', precioPorKg: 7800 },
        { categoriaAnimal: 'Hembra de Descarte', cantidadCabezas: 10, pesoTotalKg: 4000, modalidadPrecio: 'por_cabeza', precioPorCabeza: 2900000 },
      ],
      gastos: [{ concepto: 'Flete', valorCOP: 1800000 }, { concepto: 'Comisión', valorCOP: 900000 }],
      distribucion: [{ beneficiario: 'Mayordomo', concepto: 'Pago a Mayordomos y Administradores de Finca', valorCOP: 3000000, fechaPago: '2026-03-20' }],
    },
  ],
}

function instrucciones(): unknown {
  return {
    servicio: 'GanApp / Panel Ganadero — importación de lotes de venta',
    como_usar: [
      '1) Arma el JSON con los lotes (un lote = una venta de ganado, con sus líneas de animales, gastos y distribución).',
      '2) Envía POST a esta misma URL con el header x-api-key y "dryRun": true. No escribe nada: solo valida y calcula.',
      '3) Si la respuesta trae errores, corrige el JSON y repite. Si todo está bien, envía lo mismo con "dryRun": false.',
      '4) La app muestra los lotes nuevos en ~1 minuto (se sincroniza sola con la hoja de Google).',
    ],
    reglas: {
      todo_o_nada: 'Si algún lote tiene errores no se importa NINGUNO. Corrige y reenvía.',
      sin_duplicados: 'Un lote con misma fecha + nombreLote + comprador + total bruto que ya exista se omite (reenviar es seguro).',
      maximo_lotes_por_peticion: MAX_LOTES_POR_PETICION,
      totales: 'No envíes totales: cabezas, peso, bruto, gastos y neto se calculan solos.',
      subtotal: 'Por animal: por_kg → precioPorKg × pesoTotalKg; por_cabeza → precioPorCabeza × cantidadCabezas. Puedes enviar subtotalCOP si la factura trae un valor distinto.',
      numeros: 'Pesos COP sin símbolos (ej. 7800 o "7.800"). pesoTotalKg es el peso de TODA la línea, no por animal.',
      fechas: 'YYYY-MM-DD (también acepta DD/MM/AAAA).',
      opcion_categorias: 'Con "permitirCategoriasNuevas": true se aceptan categorías fuera de la lista (úsalo solo si es necesario).',
    },
    campos: {
      lote: { fecha: 'obligatorio', nombreLote: 'obligatorio', comprador: 'opcional', razonVenta: `opcional, una de: ${RAZONES_VENTA.join(' | ')}`, observaciones: 'opcional', animales: 'obligatorio, mínimo 1', gastos: 'opcional', distribucion: 'opcional' },
      animal: { categoriaAnimal: `una de: ${CATEGORIAS_ANIMALES.join(' | ')}`, cantidadCabezas: 'entero > 0', pesoTotalKg: 'número ≥ 0', modalidadPrecio: 'por_kg | por_cabeza', precioPorKg: 'si por_kg', precioPorCabeza: 'si por_cabeza', subtotalCOP: 'opcional' },
      gasto: { concepto: 'texto', valorCOP: 'número', observaciones: 'opcional' },
      distribucion: { beneficiario: 'texto', concepto: 'texto', valorCOP: 'número', fechaPago: 'opcional (por defecto la fecha del lote)', observaciones: 'opcional' },
    },
    ejemplo_de_peticion: EJEMPLO,
  }
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'GET') return json(instrucciones())
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido. Usa GET o POST.' }, 405)

  // ── Autenticación ──
  const claveEsperada = process.env.IMPORT_API_KEY
  if (!claveEsperada) return json({ ok: false, error: 'El servidor no tiene IMPORT_API_KEY configurada.' }, 503)
  const auth = req.headers.get('authorization')
  const claveRecibida = req.headers.get('x-api-key') ?? (auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '')
  if (!claveRecibida || !clavesIguales(claveRecibida, claveEsperada)) return json({ ok: false, error: 'Clave inválida o ausente (header x-api-key).' }, 401)

  // ── Cuerpo ──
  let cuerpo: unknown
  try { cuerpo = await req.json() } catch { return json({ ok: false, error: 'El cuerpo no es JSON válido.' }, 400) }
  const peticion = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as { lotes?: unknown; dryRun?: unknown; permitirCategoriasNuevas?: unknown }
  if (!Array.isArray(peticion.lotes) || peticion.lotes.length === 0) return json({ ok: false, error: 'Falta "lotes": una lista con al menos un lote.' }, 400)
  if (peticion.lotes.length > MAX_LOTES_POR_PETICION) return json({ ok: false, error: `Máximo ${MAX_LOTES_POR_PETICION} lotes por petición; divide el envío.` }, 400)
  const dryRun = peticion.dryRun !== false // por seguridad: solo escribe si dryRun es explícitamente false

  // ── Validación ──
  const resultados = peticion.lotes.map((l, i) => normalizarLote(l, i, { permitirCategoriasNuevas: peticion.permitirCategoriasNuevas === true }))
  const conErrores = resultados.filter(r => r.errores.length > 0)
  const advertencias = resultados.flatMap(r => r.advertencias.map(a => `lote[${r.indice}]: ${a}`))
  if (conErrores.length > 0) {
    return json({
      ok: false, dryRun, importados: 0,
      mensaje: 'No se importó nada: corrige los errores y reenvía.',
      errores: conErrores.map(r => ({ lote: r.indice, nombreLote: (peticion.lotes as { nombreLote?: unknown }[])[r.indice]?.nombreLote ?? null, errores: r.errores })),
      advertencias,
    }, 422)
  }

  // ── Conexión a la hoja ──
  let hoja: HojaGoogle
  try {
    const sheetId = process.env.GOOGLE_SHEET_ID
    if (!sheetId) throw new Error('Falta la variable GOOGLE_SHEET_ID')
    hoja = new HojaGoogle(leerCuentaServicio(process.env.GOOGLE_SERVICE_ACCOUNT_JSON), sheetId)
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 503)
  }

  try {
    if (!dryRun) await hoja.asegurarHojas(ENCABEZADOS)

    // Duplicados contra lo que ya hay en la hoja y dentro del mismo envío
    let existentes: string[][] = []
    try { existentes = await hoja.leer(HOJAS.LOTES, 'A2:M') } catch (e) { if (!dryRun) throw e }
    const vistos = new Set(existentes.map(f => claveDuplicado(f[1] ?? '', f[2] ?? '', f[3] ?? '', f[7] ?? '0')))

    const nuevos: LoteNormalizado[] = []
    const duplicados: { lote: number; nombreLote: string }[] = []
    for (const r of resultados) {
      const l = r.lote as LoteNormalizado
      const k = claveDuplicado(l.fecha, l.nombreLote, l.comprador, l.totalBrutoCOP)
      if (vistos.has(k)) { duplicados.push({ lote: r.indice, nombreLote: l.nombreLote }); continue }
      vistos.add(k)
      nuevos.push(l)
    }

    if (!dryRun && nuevos.length > 0) {
      // Primero los detalles y al final el lote: si algo falla a la mitad, no queda un lote "vacío" visible en la app.
      await hoja.agregarFilas(HOJAS.ANIMALES, nuevos.flatMap(filasAnimales))
      await hoja.agregarFilas(HOJAS.GASTOS, nuevos.flatMap(filasGastos))
      await hoja.agregarFilas(HOJAS.DISTRIBUCION, nuevos.flatMap(filasDistribucion))
      await hoja.agregarFilas(HOJAS.LOTES, nuevos.map(l => filaLote(l, 'Importación IA')))
    }

    const suma = (f: (l: LoteNormalizado) => number): number => nuevos.reduce((s, l) => s + f(l), 0)
    return json({
      ok: true,
      dryRun,
      mensaje: dryRun
        ? `Validación correcta (nada guardado). ${nuevos.length} lotes listos; reenvía con "dryRun": false para importar.`
        : `Importados ${nuevos.length} lotes. Aparecen en la app en ~1 minuto.`,
      recibidos: resultados.length,
      importados: dryRun ? 0 : nuevos.length,
      listos_para_importar: nuevos.length,
      duplicados_omitidos: duplicados,
      advertencias,
      totales: { cabezas: suma(l => l.totalCabezas), pesoKg: suma(l => l.pesoTotalKg), brutoCOP: suma(l => l.totalBrutoCOP), gastosCOP: suma(l => l.totalGastosCOP), netoCOP: suma(l => l.totalNetoCOP) },
      lotes: nuevos.map(l => ({ id: l.id, fecha: l.fecha, nombreLote: l.nombreLote, cabezas: l.totalCabezas, brutoCOP: l.totalBrutoCOP, netoCOP: l.totalNetoCOP })),
    })
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 502)
  }
}

export const config = { path: '/api/importar' }
