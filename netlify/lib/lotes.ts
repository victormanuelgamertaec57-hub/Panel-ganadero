/**
 * lotes.ts — Validación y normalización de lotes para la API de importación.
 * Código puro (sin red) para poder probarlo fácil. Mismo modelo de datos que la app:
 * Lotes / Animales por Lote / Gastos por Lote / Distribución Dinero.
 */

export const CATEGORIAS_ANIMALES = [
  'Novillo Pesado', 'Novillo Caído', 'Novillo Levante', 'Hembra Buena', 'Hembra Regular',
  'Hembra de Descarte', 'Macho Cebú', 'Hembra Brahman', 'Toro Reproductor',
] as const

export const RAZONES_VENTA = [
  'Venta comercial', 'Descarte por edad', 'Descarte por enfermedad',
  'Necesidad de liquidez', 'Fin de ciclo productivo',
] as const

export const HOJAS = {
  LOTES: 'Lotes',
  ANIMALES: 'Animales por Lote',
  GASTOS: 'Gastos por Lote',
  DISTRIBUCION: 'Distribución Dinero',
} as const

export const ENCABEZADOS: Record<string, string[]> = {
  [HOJAS.LOTES]: [
    'ID', 'Fecha', 'Nombre Lote', 'Comprador', 'Razón Venta', 'Total Cabezas', 'Peso Total Kg',
    'Total Bruto COP', 'Total Gastos COP', 'Total Neto COP', 'Observaciones', 'Fecha Registro', 'Registrado Por',
  ],
  [HOJAS.ANIMALES]: [
    'ID', 'ID Lote', 'Categoría Animal', 'Cantidad Cabezas', 'Peso Total Kg',
    'Modalidad Precio', 'Precio Por Kg', 'Precio Por Cabeza', 'Subtotal COP',
  ],
  [HOJAS.GASTOS]: ['ID', 'ID Lote', 'Concepto', 'Valor COP', 'Observaciones'],
  [HOJAS.DISTRIBUCION]: ['ID', 'ID Lote', 'Beneficiario', 'Concepto', 'Valor COP', 'Fecha Pago', 'Observaciones'],
}

export const MAX_LOTES_POR_PETICION = 100

// ─── Utilidades ───────────────────────────────────────────────────────────────

export const norm = (s: unknown): string =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

/** Mismo formato que la app (timestamp-hex) pero con 8 hex aleatorios: en importaciones masivas muchos ids caen en el mismo milisegundo. */
export const newId = (): string =>
  `${Date.now()}-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Acepta número o texto tipo "1.500.000" / "$1,500,000" / "8200". Devuelve undefined si no es válido. */
export function aNumero(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v !== 'string') return undefined
  const s = v.replace(/COP|\$|\s/gi, '')
  if (s === '') return undefined
  // Colombia usa punto de miles y coma decimal: "1.500.000", "1.500,50"; también se acepta "1,500,000" y "8.5".
  let limpio: string
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) limpio = s.replace(/[.,]/g, '') // solo separadores de miles
  else if (s.includes('.') && s.includes(',')) {
    const decimalEsComa = s.lastIndexOf(',') > s.lastIndexOf('.')
    limpio = decimalEsComa ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else limpio = s.replace(',', '.')
  const n = Number(limpio)
  return Number.isFinite(n) ? n : undefined
}

/** Acepta YYYY-MM-DD o DD/MM/AAAA. Devuelve ISO o undefined. */
export function aFechaISO(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  let y: number, m: number, d: number
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3] }
  else if (dmy) { d = +dmy[1]; m = +dmy[2]; y = +dmy[3] }
  else return undefined
  const f = new Date(Date.UTC(y, m - 1, d))
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return undefined
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())

// ─── Modelo normalizado ───────────────────────────────────────────────────────

export interface LoteNormalizado {
  id: string
  fecha: string
  nombreLote: string
  comprador: string
  razonVenta: string
  observaciones: string
  totalCabezas: number
  pesoTotalKg: number
  totalBrutoCOP: number
  totalGastosCOP: number
  totalNetoCOP: number
  animales: { id: string; categoriaAnimal: string; cantidadCabezas: number; pesoTotalKg: number; modalidadPrecio: 'por_kg' | 'por_cabeza'; precioPorKg?: number; precioPorCabeza?: number; subtotalCOP: number }[]
  gastos: { id: string; concepto: string; valorCOP: number; observaciones: string }[]
  distribucion: { id: string; beneficiario: string; concepto: string; valorCOP: number; fechaPago: string; observaciones: string }[]
}

export interface ResultadoLote {
  indice: number
  lote?: LoteNormalizado
  errores: string[]
  advertencias: string[]
}

export interface OpcionesValidacion {
  permitirCategoriasNuevas?: boolean
}

export function normalizarLote(raw: unknown, indice: number, op: OpcionesValidacion = {}): ResultadoLote {
  const errores: string[] = []
  const advertencias: string[] = []
  const fallo = (): ResultadoLote => ({ indice, errores, advertencias })

  if (!esObjeto(raw)) {
    errores.push('El lote debe ser un objeto JSON')
    return fallo()
  }

  const fecha = aFechaISO(raw.fecha)
  if (!fecha) errores.push('fecha inválida: usa YYYY-MM-DD (o DD/MM/AAAA)')

  const nombreLote = texto(raw.nombreLote)
  if (!nombreLote) errores.push('nombreLote es obligatorio')

  const razonVenta = texto(raw.razonVenta) || 'Venta comercial'
  if (!raw.razonVenta) advertencias.push('razonVenta vacía: se usó "Venta comercial"')

  // Animales
  const animalesRaw = Array.isArray(raw.animales) ? raw.animales : []
  if (animalesRaw.length === 0) errores.push('animales: debe haber al menos una línea de animales')

  const animales: LoteNormalizado['animales'] = []
  animalesRaw.forEach((a, i) => {
    const p = `animales[${i}]`
    if (!esObjeto(a)) { errores.push(`${p}: debe ser un objeto`); return }

    const catIn = texto(a.categoriaAnimal)
    const cat = CATEGORIAS_ANIMALES.find(c => norm(c) === norm(catIn))
    let categoriaAnimal = cat as string | undefined
    if (!categoriaAnimal) {
      if (op.permitirCategoriasNuevas && catIn) {
        categoriaAnimal = catIn
        advertencias.push(`${p}: categoría nueva "${catIn}"`)
      } else {
        errores.push(`${p}.categoriaAnimal "${catIn}" no existe. Válidas: ${CATEGORIAS_ANIMALES.join(', ')}`)
      }
    }

    const cantidad = aNumero(a.cantidadCabezas)
    if (cantidad === undefined || cantidad <= 0 || !Number.isInteger(cantidad)) errores.push(`${p}.cantidadCabezas debe ser un entero mayor a 0`)

    const peso = aNumero(a.pesoTotalKg)
    if (peso === undefined || peso < 0) errores.push(`${p}.pesoTotalKg debe ser un número (kg totales de la línea; usa 0 si no se pesó)`)

    const modIn = norm(a.modalidadPrecio).replace(/[ _-]/g, '')
    const modalidad: 'por_kg' | 'por_cabeza' | undefined = modIn === 'porkg' || modIn === 'porkilo' ? 'por_kg' : modIn === 'porcabeza' ? 'por_cabeza' : undefined
    if (!modalidad) errores.push(`${p}.modalidadPrecio debe ser "por_kg" o "por_cabeza"`)

    const pKg = a.precioPorKg === undefined || a.precioPorKg === null || a.precioPorKg === '' ? undefined : aNumero(a.precioPorKg)
    const pCab = a.precioPorCabeza === undefined || a.precioPorCabeza === null || a.precioPorCabeza === '' ? undefined : aNumero(a.precioPorCabeza)
    if (a.precioPorKg !== undefined && a.precioPorKg !== null && a.precioPorKg !== '' && pKg === undefined) errores.push(`${p}.precioPorKg no es un número`)
    if (a.precioPorCabeza !== undefined && a.precioPorCabeza !== null && a.precioPorCabeza !== '' && pCab === undefined) errores.push(`${p}.precioPorCabeza no es un número`)

    let calculado: number | undefined
    if (modalidad === 'por_kg') {
      if (pKg === undefined) errores.push(`${p}: modalidad por_kg requiere precioPorKg`)
      else if (peso !== undefined) calculado = Math.round(pKg * peso)
    } else if (modalidad === 'por_cabeza') {
      if (pCab === undefined) errores.push(`${p}: modalidad por_cabeza requiere precioPorCabeza`)
      else if (cantidad !== undefined) calculado = Math.round(pCab * cantidad)
    }

    let subtotal = a.subtotalCOP === undefined || a.subtotalCOP === null || a.subtotalCOP === '' ? undefined : aNumero(a.subtotalCOP)
    if (a.subtotalCOP !== undefined && a.subtotalCOP !== null && a.subtotalCOP !== '' && subtotal === undefined) errores.push(`${p}.subtotalCOP no es un número`)
    if (subtotal === undefined) subtotal = calculado
    else if (calculado !== undefined && calculado > 0 && Math.abs(subtotal - calculado) / calculado > 0.01) {
      advertencias.push(`${p}: subtotalCOP (${subtotal}) difiere más de 1% del calculado (${calculado}); se respetó el subtotalCOP enviado`)
    }
    if (subtotal === undefined || subtotal < 0) errores.push(`${p}: no se pudo determinar subtotalCOP`)

    if (categoriaAnimal && cantidad !== undefined && peso !== undefined && modalidad && subtotal !== undefined && errores.length === 0) {
      animales.push({
        id: newId(), categoriaAnimal, cantidadCabezas: cantidad, pesoTotalKg: peso, modalidadPrecio: modalidad,
        precioPorKg: pKg, precioPorCabeza: pCab, subtotalCOP: Math.round(subtotal),
      })
    }
  })

  // Gastos
  const gastos: LoteNormalizado['gastos'] = []
  const gastosRaw = raw.gastos === undefined ? [] : raw.gastos
  if (!Array.isArray(gastosRaw)) errores.push('gastos debe ser una lista')
  else gastosRaw.forEach((g, i) => {
    const p = `gastos[${i}]`
    if (!esObjeto(g)) { errores.push(`${p}: debe ser un objeto`); return }
    const concepto = texto(g.concepto)
    const valor = aNumero(g.valorCOP)
    if (!concepto) errores.push(`${p}.concepto es obligatorio`)
    if (valor === undefined || valor < 0) errores.push(`${p}.valorCOP debe ser un número`)
    if (concepto && valor !== undefined && valor >= 0) gastos.push({ id: newId(), concepto, valorCOP: Math.round(valor), observaciones: texto(g.observaciones) })
  })

  // Distribución
  const distribucion: LoteNormalizado['distribucion'] = []
  const distRaw = raw.distribucion === undefined ? [] : raw.distribucion
  if (!Array.isArray(distRaw)) errores.push('distribucion debe ser una lista')
  else distRaw.forEach((d, i) => {
    const p = `distribucion[${i}]`
    if (!esObjeto(d)) { errores.push(`${p}: debe ser un objeto`); return }
    const beneficiario = texto(d.beneficiario)
    const concepto = texto(d.concepto)
    const valor = aNumero(d.valorCOP)
    if (!beneficiario) errores.push(`${p}.beneficiario es obligatorio`)
    if (!concepto) errores.push(`${p}.concepto es obligatorio`)
    if (valor === undefined || valor < 0) errores.push(`${p}.valorCOP debe ser un número`)
    let fechaPago = fecha ?? ''
    if (d.fechaPago !== undefined && d.fechaPago !== '') {
      const f = aFechaISO(d.fechaPago)
      if (!f) errores.push(`${p}.fechaPago inválida: usa YYYY-MM-DD`)
      else fechaPago = f
    }
    if (beneficiario && concepto && valor !== undefined && valor >= 0) distribucion.push({ id: newId(), beneficiario, concepto, valorCOP: Math.round(valor), fechaPago, observaciones: texto(d.observaciones) })
  })

  if (errores.length > 0 || !fecha) return fallo()

  const totalCabezas = animales.reduce((s, a) => s + a.cantidadCabezas, 0)
  const pesoTotalKg = animales.reduce((s, a) => s + a.pesoTotalKg, 0)
  const totalBrutoCOP = animales.reduce((s, a) => s + a.subtotalCOP, 0)
  const totalGastosCOP = gastos.reduce((s, g) => s + g.valorCOP, 0)
  const totalNetoCOP = totalBrutoCOP - totalGastosCOP
  const totalDistribuido = distribucion.reduce((s, d) => s + d.valorCOP, 0)

  if (totalNetoCOP < 0) advertencias.push('Los gastos superan el total bruto (neto negativo)')
  if (distribucion.length > 0 && totalDistribuido > totalNetoCOP) advertencias.push(`La distribución (${totalDistribuido}) supera el neto (${totalNetoCOP})`)

  return {
    indice,
    errores,
    advertencias,
    lote: {
      id: newId(), fecha, nombreLote, comprador: texto(raw.comprador), razonVenta, observaciones: texto(raw.observaciones),
      totalCabezas, pesoTotalKg, totalBrutoCOP, totalGastosCOP, totalNetoCOP, animales, gastos, distribucion,
    },
  }
}

/** Clave para detectar lotes repetidos (reintentos de la IA o importaciones dobles). */
export const claveDuplicado = (fecha: string, nombreLote: string, comprador: string, totalBrutoCOP: number | string): string =>
  [fecha, norm(nombreLote), norm(comprador), String(Math.round(Number(totalBrutoCOP) || 0))].join('|')

// ─── Filas para Google Sheets (mismo orden de columnas que usa la app) ───────

export const filaLote = (l: LoteNormalizado, registradoPor: string): string[] => [
  l.id, l.fecha, l.nombreLote, l.comprador, l.razonVenta, String(l.totalCabezas), String(l.pesoTotalKg),
  String(l.totalBrutoCOP), String(l.totalGastosCOP), String(l.totalNetoCOP), l.observaciones, new Date().toISOString(), registradoPor,
]

export const filasAnimales = (l: LoteNormalizado): string[][] =>
  l.animales.map(a => [a.id, l.id, a.categoriaAnimal, String(a.cantidadCabezas), String(a.pesoTotalKg), a.modalidadPrecio, String(a.precioPorKg ?? ''), String(a.precioPorCabeza ?? ''), String(a.subtotalCOP)])

export const filasGastos = (l: LoteNormalizado): string[][] =>
  l.gastos.map(g => [g.id, l.id, g.concepto, String(g.valorCOP), g.observaciones])

export const filasDistribucion = (l: LoteNormalizado): string[][] =>
  l.distribucion.map(d => [d.id, l.id, d.beneficiario, d.concepto, String(d.valorCOP), d.fechaPago, d.observaciones])
