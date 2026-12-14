/**
 * Migración del formato viejo de la hoja (los 3 lotes reales de Víctor) al formato nuevo,
 * y comprobación de que la app los lee con todas sus métricas.
 */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { HojaFalsa, instalarGapiFalso, instalarFetchFalso } from './fakeSheet.mjs'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const CLAVE = 'clave-de-prueba-con-mas-de-24-caracteres'
process.env.IMPORT_API_KEY = CLAVE
process.env.GOOGLE_SHEET_ID = 'SHEET1'
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@x.iam.gserviceaccount.com', private_key: privateKey })
const { default: handler } = await import('../netlify/functions/importar.ts')

const raiz = new URL('..', import.meta.url).pathname
const salida = join(mkdtempSync(join(tmpdir(), 'ganapp-')), 'sheetsdb.mjs')
execFileSync('npx', ['rolldown', 'src/services/googleSheetsDB.ts', '--format', 'esm', '--platform', 'node', '--file', salida], { cwd: raiz, stdio: 'pipe' })
const almacen = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.sessionStorage = almacen(); globalThis.localStorage = almacen(); globalThis.document = { querySelector: () => null }

let hoja, sheetsDB
const hojaVieja = () => {
  const h = new HojaFalsa(['Lotes', 'Items por Lote', 'Gastos Operativos', 'Pagos y Destino', 'Animales por Lote', 'Gastos por Lote', 'Distribución Dinero'])
  h.escribir("'Lotes'!A1", [
    ['ID Lote', 'Fecha', 'Nombre Lote', 'Descripción', 'Razón', 'Total Bruto', 'Total Gastos', 'Total Neto', 'Notas'],
    ['L1', '2026-04-06', 'Venta destetos', '', 'Planificada', '52200000', '0', '52200000', ''],
    ['L2', '2026-04-01', 'Venta Girolandos', '', 'Planificada', '27930000', '0', '27930000', ''],
    ['L3', '2026-03-28', "Venta torete 'Cur'", "Venta torete 'Cur'", 'Planificada', '3500000', '0', '3500000', ''],
  ])
  h.escribir("'Items por Lote'!A1", [
    ['ID Item', 'ID Lote', 'Fecha Lote', 'Código', 'Descripción', 'Tipo', 'Cantidad', 'Modalidad', 'Peso Total', 'Precio/kg', 'Precio/Cabeza', 'Valor Total'],
    ['I1', 'L1', '2026-04-06', '', '', 'Novillo Levante', '29', 'por_kilo', '8700', '6000', '', '52200000'],
    ['I2', 'L2', '2026-04-01', 'NP', 'Novillos girolandos', 'Novillo Levante', '20', 'por_kilo', '399', '70000', '', '27930000'],
    ['I3', 'L3', '2026-03-28', '', 'Novillo pesado', 'Novillo', '1', 'por_kilo', '500', '7000', '', '3500000'],
  ])
  h.escribir("'Gastos Operativos'!A1", [['ID', 'ID Lote', 'Descripción', 'Monto'], ['G1', 'OTRO-LOTE', 'Flete', '1800000']])
  h.escribir("'Pagos y Destino'!A1", [['ID', 'ID Lote', 'Beneficiario', 'Concepto', 'Monto'], ['P1', 'L3', '', '', '0']])
  return h
}
const llamar = async (query = '') => {
  const res = await handler(new Request(`http://x/api/importar?accion=migrar${query}`, { method: 'POST', headers: { 'x-api-key': CLAVE }, body: '{}' }))
  return { status: res.status, json: await res.json() }
}

before(async () => { sheetsDB = (await import(salida)).sheetsDB })

test('vista previa: muestra los 3 lotes y no escribe nada', async () => {
  hoja = hojaVieja(); instalarFetchFalso(hoja)
  const antes = hoja.escrituras
  const r = await llamar()
  assert.equal(r.status, 200)
  assert.equal(r.json.aplicado, false)
  assert.equal(r.json.lotes.length, 3)
  assert.equal(hoja.escrituras, antes)
  assert.equal(hoja.leer("'Lotes'!F1")[0][0], 'Total Bruto')
})

test('aplicar: respalda, migra y la app lee todas las métricas; es idempotente', async () => {
  hoja = hojaVieja(); instalarFetchFalso(hoja)
  const r = await llamar('&aplicar=1')
  assert.equal(r.json.aplicado, true)
  assert.ok(hoja.hojas.has('Lotes (respaldo)'))
  assert.equal(hoja.leer("'Lotes (respaldo)'!F1")[0][0], 'Total Bruto') // respaldo conserva el formato viejo
  assert.equal(hoja.leer("'Lotes'!F1")[0][0], 'Total Cabezas')
  assert.equal(hoja.datos('Animales por Lote').length, 3)
  assert.equal(hoja.datos('Gastos por Lote').length, 0) // el gasto era de otro lote
  assert.equal(hoja.datos('Distribución Dinero').length, 0) // fila vacía no se copia

  // La app lee los lotes con cabezas, kilos y neto
  sessionStorage.setItem('ganapp_token', 't'); sessionStorage.setItem('ganapp_token_expiry', String(Date.now() + 3600_000))
  const gf = instalarGapiFalso(hoja)
  globalThis.gapi = gf.gapi
  globalThis.window = { gapi: gf.gapi }
  sheetsDB.setSpreadsheetId('SHEET1')
  const lotes = await sheetsDB.getLotes()
  const l1 = lotes.find(l => l.id === 'L1')
  assert.equal(l1.totalCabezas, 29); assert.equal(l1.pesoTotalKg, 8700)
  assert.equal(l1.totalBrutoCOP, 52200000); assert.equal(l1.totalNetoCOP, 52200000)
  assert.equal(l1.animales.length, 1); assert.equal(l1.animales[0].categoriaAnimal, 'Novillo Levante')
  assert.equal(l1.animales[0].modalidadPrecio, 'por_kg')
  assert.equal(lotes.reduce((s, l) => s + l.totalBrutoCOP, 0), 83630000)

  const otra = await llamar('&aplicar=1') // segunda vez: ya no hay nada que migrar
  assert.equal(otra.json.migracion, false)
  assert.equal(hoja.datos('Animales por Lote').length, 3)
})

test('la importación normal se frena si la hoja aún tiene el formato viejo', async () => {
  hoja = hojaVieja(); instalarFetchFalso(hoja)
  const res = await handler(new Request('http://x/api/importar', { method: 'POST', headers: { 'x-api-key': CLAVE }, body: JSON.stringify({ lotes: [{ fecha: '2026-05-01', nombreLote: 'X', razonVenta: 'Venta comercial', animales: [{ categoriaAnimal: 'Novillo Pesado', cantidadCabezas: 1, pesoTotalKg: 400, modalidadPrecio: 'por_kg', precioPorKg: 7000 }] }], dryRun: false }) }))
  assert.equal(res.status, 409)
  assert.equal(hoja.leer("'Lotes'!A1:A5").length, 4) // nada agregado
})
