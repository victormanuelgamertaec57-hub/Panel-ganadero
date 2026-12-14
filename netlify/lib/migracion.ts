/**
 * migracion.ts — Pasa los lotes guardados con el formato VIEJO de la hoja (Lotes A–I + "Items por Lote",
 * "Gastos Operativos", "Pagos y Destino") al formato NUEVO que usa la app (Lotes A–M + "Animales por Lote",
 * "Gastos por Lote", "Distribución Dinero").
 * Nunca borra pestañas: antes de tocar "Lotes" guarda una copia en "Lotes (respaldo)".
 */
import { ENCABEZADOS, HOJAS, aNumero } from './lotes.ts'
import type { HojaGoogle } from './sheetsApi.ts'

export const HOJA_RESPALDO = 'Lotes (respaldo)'
const H_ITEMS = 'Items por Lote'
const H_GASTOS_VIEJA = 'Gastos Operativos'
const H_PAGOS_VIEJA = 'Pagos y Destino'

const n = (v: unknown): number => aNumero(v) ?? 0
const nuevoId = (): string => `${Date.now()}-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`

export type EstadoDisposicion = 'nueva' | 'vieja' | 'vacia' | 'desconocida'

/** Mira el encabezado de la pestaña Lotes para saber qué formato tiene. */
export const detectarDisposicion = (encabezado: string[] | undefined): EstadoDisposicion => {
  if (!encabezado || !encabezado[0]) return 'vacia'
  const f = (encabezado[5] ?? '').toLowerCase()
  if (f.includes('total cabezas')) return 'nueva'
  if (f.includes('total bruto')) return 'vieja'
  return 'desconocida'
}

export interface PlanMigracion {
  disposicion: EstadoDisposicion
  lotes: { id: string; fecha: string; nombre: string; cabezas: number; pesoKg: number; bruto: number; gastos: number; neto: number; animales: number }[]
  filasLotes: string[][]
  filasAnimales: string[][]
  filasGastos: string[][]
  filasDistribucion: string[][]
  respaldo: string[][]
  avisos: string[]
}

export async function planificarMigracion(hoja: HojaGoogle): Promise<PlanMigracion> {
  const vacio = (d: EstadoDisposicion): PlanMigracion => ({ disposicion: d, lotes: [], filasLotes: [], filasAnimales: [], filasGastos: [], filasDistribucion: [], respaldo: [], avisos: [] })
  const todo = await hoja.leer(HOJAS.LOTES, 'A1:Z')
  const disposicion = detectarDisposicion(todo[0])
  if (disposicion !== 'vieja') return vacio(disposicion)

  const plan = vacio('vieja')
  plan.respaldo = todo
  const titulos = new Set(await hoja.titulos())
  const leerOpc = async (t: string, r: string): Promise<string[][]> => (titulos.has(t) ? hoja.leer(t, r) : [])

  const items = (await leerOpc(H_ITEMS, 'A2:L')).filter(f => f[0] || f[1])
  const gastosV = (await leerOpc(H_GASTOS_VIEJA, 'A2:D')).filter(f => f[0] || f[1])
  const pagosV = (await leerOpc(H_PAGOS_VIEJA, 'A2:E')).filter(f => f[0] || f[1])
  const animalesYa = new Set((await leerOpc(HOJAS.ANIMALES, 'B2:B')).map(f => f[0]))
  const gastosYa = new Set((await leerOpc(HOJAS.GASTOS, 'B2:B')).map(f => f[0]))
  const distribYa = new Set((await leerOpc(HOJAS.DISTRIBUCION, 'B2:B')).map(f => f[0]))
  const ahora = new Date().toISOString()

  for (const f of todo.slice(1)) {
    const [id, fecha, nombre, descripcion, razon, bruto, gastos, neto, notas] = f
    if (!id) continue
    const susItems = items.filter(i => i[1] === id)
    const cabezas = susItems.reduce((s, i) => s + n(i[6]), 0)
    const peso = susItems.reduce((s, i) => s + n(i[8]), 0)
    if (susItems.length === 0) plan.avisos.push(`El lote "${nombre}" no tiene animales en "${H_ITEMS}": quedará con 0 cabezas.`)

    if (!animalesYa.has(id)) {
      for (const i of susItems) {
        const porKilo = (i[7] ?? '').toLowerCase().includes('kilo') || (i[7] ?? '').toLowerCase() === 'por_kg'
        plan.filasAnimales.push([i[0] || nuevoId(), id, i[5] ?? '', String(n(i[6])), String(n(i[8])), porKilo ? 'por_kg' : 'por_cabeza', String(i[9] ?? ''), String(i[10] ?? ''), String(n(i[11]))])
      }
    }
    if (!gastosYa.has(id)) {
      for (const g of gastosV.filter(x => x[1] === id)) plan.filasGastos.push([g[0] || nuevoId(), id, g[2] ?? '', String(n(g[3])), ''])
    }
    if (!distribYa.has(id)) {
      for (const p of pagosV.filter(x => x[1] === id && ((x[2] ?? '').trim() || n(x[4]) > 0))) {
        plan.filasDistribucion.push([p[0] || nuevoId(), id, p[2] ?? '', p[3] ?? '', String(n(p[4])), fecha ?? '', ''])
      }
    }
    const obs = [descripcion && descripcion !== nombre ? descripcion : '', notas ?? ''].filter(Boolean).join(' · ')
    plan.filasLotes.push([id, fecha ?? '', nombre ?? '', '', razon ?? '', String(cabezas), String(peso), String(n(bruto)), String(n(gastos)), String(n(neto)), obs, ahora, 'Migración'])
    plan.lotes.push({ id, fecha: fecha ?? '', nombre: nombre ?? '', cabezas, pesoKg: peso, bruto: n(bruto), gastos: n(gastos), neto: n(neto), animales: susItems.length })
    // Coherencia: bruto de la hoja vs suma de los animales
    const sumaItems = susItems.reduce((s, i) => s + n(i[11]), 0)
    if (susItems.length > 0 && Math.abs(sumaItems - n(bruto)) > 1) plan.avisos.push(`"${nombre}": el total bruto (${n(bruto)}) no coincide con la suma de sus animales (${sumaItems}).`)
    if (n(neto) !== n(bruto) - n(gastos)) plan.avisos.push(`"${nombre}": neto (${n(neto)}) ≠ bruto − gastos (${n(bruto) - n(gastos)}).`)
  }
  return plan
}

export async function aplicarMigracion(hoja: HojaGoogle, plan: PlanMigracion): Promise<void> {
  // 1. Respaldo (nunca se borra nada)
  await hoja.crearHojaSiFalta(HOJA_RESPALDO)
  if ((await hoja.leer(HOJA_RESPALDO, 'A1:A1')).length === 0) await hoja.escribir(HOJA_RESPALDO, 'A1', plan.respaldo)
  // 2. Detalles primero
  await hoja.asegurarHojas({ [HOJAS.ANIMALES]: ENCABEZADOS[HOJAS.ANIMALES], [HOJAS.GASTOS]: ENCABEZADOS[HOJAS.GASTOS], [HOJAS.DISTRIBUCION]: ENCABEZADOS[HOJAS.DISTRIBUCION] })
  await hoja.agregarFilas(HOJAS.ANIMALES, plan.filasAnimales)
  await hoja.agregarFilas(HOJAS.GASTOS, plan.filasGastos)
  await hoja.agregarFilas(HOJAS.DISTRIBUCION, plan.filasDistribucion)
  // 3. Lotes al final, en el formato nuevo
  await hoja.limpiar(HOJAS.LOTES, 'A1:Z')
  await hoja.escribir(HOJAS.LOTES, 'A1', [ENCABEZADOS[HOJAS.LOTES], ...plan.filasLotes])
}
