/**
 * Prueba la capa de datos de la app (googleSheetsDB.ts) contra una hoja falsa que aplica
 * las mismas reglas estrictas que Google, y comprueba que lo que escribe la API de IA
 * (/api/importar) lo lee correctamente la app.
 */
import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { HojaFalsa, instalarGapiFalso, instalarFetchFalso } from './fakeSheet.mjs'

const raiz = new URL('..', import.meta.url).pathname
const salida = join(mkdtempSync(join(tmpdir(), 'ganapp-')), 'sheetsdb.mjs')
execFileSync('npx', ['rolldown', 'src/services/googleSheetsDB.ts', '--format', 'esm', '--platform', 'node', '--file', salida], { cwd: raiz, stdio: 'pipe' })

// Entorno de navegador mínimo
const almacen = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.sessionStorage = almacen()
globalThis.localStorage = almacen()
globalThis.document = { querySelector: () => null }

let hoja, gapiFalso, sheetsDB, SesionGoogleVencida
before(async () => {
  hoja = new HojaFalsa(['Lotes'])
  const bundle = await import(salida)
  sheetsDB = bundle.sheetsDB
})

const sesionVigente = () => {
  sessionStorage.setItem('ganapp_token', 'tok')
  sessionStorage.setItem('ganapp_token_expiry', String(Date.now() + 3600_000))
}

beforeEach(() => {
  hoja = new HojaFalsa(['Lotes'])
  gapiFalso = instalarGapiFalso(hoja)
  globalThis.gapi = gapiFalso.gapi
  globalThis.window = { gapi: gapiFalso.gapi }
  sesionVigente()
  sheetsDB.setSpreadsheetId('SHEET1')
})

const nuevoLote = (i, extra = {}) => ({
  fecha: '2026-04-10', nombreLote: `Lote ${i}`, nombre_lote: `Lote ${i}`, comprador: 'Comprador', razonVenta: 'Venta comercial', razon_venta: 'Venta comercial',
  items: [{ id: `it${i}`, codigo: '', descripcion: 'x', tipo_animal: 'Novillo Pesado', cantidad: 10, modalidad: 'por_kilo', peso_total_kg: 4000, precio_por_kg: 8000, valor_total: 32000000 }],
  gastos_operativos: [{ id: `g${i}`, descripcion: 'Flete', monto: 500000 }],
  pagos_destino: [{ id: `p${i}`, beneficiario: 'Mayordomo', concepto: 'Pago', monto: 1000000 }],
  totalCabezas: 10, pesoTotalKg: 4000, totalBrutoCOP: 32000000, totalGastosCOP: 500000, totalNetoCOP: 31500000,
  total_bruto: 32000000, total_gastos: 500000, total_neto: 31500000, ...extra,
})

test('initSheets crea las hojas con espacios sin romper el rango (nombres entre comillas)', async () => {
  await sheetsDB.initSheets()
  assert.deepEqual([...hoja.hojas.keys()].sort(), ['Animales por Lote', 'Distribución Dinero', 'Gastos por Lote', 'Lotes'])
  assert.equal(hoja.hojas.get('Animales por Lote')[0][0], 'ID')
})

test('createLotes: 3 lotes con solo 4 escrituras y se leen completos', async () => {
  await sheetsDB.initSheets()
  const antes = hoja.escrituras
  const creados = await sheetsDB.createLotes([nuevoLote(1), nuevoLote(2), nuevoLote(3)])
  assert.equal(hoja.escrituras - antes, 4)
  assert.equal(creados.length, 3)
  const leidos = await sheetsDB.getLotes()
  assert.equal(leidos.length, 3)
  const l = leidos.find(x => x.nombreLote === 'Lote 2')
  assert.equal(l.animales.length, 1); assert.equal(l.animales[0].subtotalCOP, 32000000)
  assert.equal(l.gastos[0].concepto, 'Flete'); assert.equal(l.distribucion[0].beneficiario, 'Mayordomo')
  assert.equal(l.totalNetoCOP, 31500000)
})

test('300 lotes en una tanda: ids únicos y solo 4 escrituras', async () => {
  await sheetsDB.initSheets()
  const antes = hoja.escrituras
  const creados = await sheetsDB.createLotes(Array.from({ length: 300 }, (_, i) => nuevoLote(i)))
  assert.equal(new Set(creados.map(l => l.id)).size, 300)
  assert.equal(hoja.escrituras - antes, 4)
})

test('updateLote reescribe los detalles y deleteLote deja de mostrarlo', async () => {
  await sheetsDB.initSheets()
  const [a, b] = await sheetsDB.createLotes([nuevoLote(1), nuevoLote(2)])
  const [leidoA] = (await sheetsDB.getLotes()).filter(l => l.id === a.id)
  await sheetsDB.updateLote({ ...leidoA, comprador: 'Nuevo Comprador', gastos_operativos: [{ id: 'z', descripcion: 'Comisión', monto: 1 }], gastos: [] })
  let todos = await sheetsDB.getLotes()
  assert.equal(todos.find(l => l.id === a.id).comprador, 'Nuevo Comprador')
  assert.equal(todos.find(l => l.id === a.id).gastos[0].concepto, 'Comisión')
  assert.equal(todos.find(l => l.id === b.id).gastos[0].concepto, 'Flete') // el otro lote intacto
  await sheetsDB.deleteLote(b.id)
  todos = await sheetsDB.getLotes()
  assert.deepEqual(todos.map(l => l.id), [a.id])
})

test('sesión de Google vencida: error claro y sin reintentos', async () => {
  await sheetsDB.initSheets()
  sessionStorage.setItem('ganapp_token_expiry', String(Date.now() - 1000))
  const t0 = Date.now()
  await assert.rejects(() => sheetsDB.createLotes([nuevoLote(1)]), /sesión de Google venció/i)
  assert.ok(Date.now() - t0 < 400, 'no debe esperar reintentos')
})

test('integración: lo que importa la API de IA lo lee la app', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
  process.env.IMPORT_API_KEY = 'clave-de-prueba-con-mas-de-24-caracteres'
  process.env.GOOGLE_SHEET_ID = 'SHEET1'
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@x.iam.gserviceaccount.com', private_key: privateKey })
  const fetchOriginal = globalThis.fetch
  instalarFetchFalso(hoja)
  const { default: api } = await import('../netlify/functions/importar.ts')
  const res = await api(new Request('http://x/api/importar', {
    method: 'POST', headers: { 'x-api-key': process.env.IMPORT_API_KEY },
    body: JSON.stringify({ dryRun: false, lotes: [{ fecha: '2026-06-02', nombreLote: 'Venta Junio', comprador: 'Frigo', razonVenta: 'Venta comercial',
      animales: [{ categoriaAnimal: 'Novillo Pesado', cantidadCabezas: 20, pesoTotalKg: 9000, modalidadPrecio: 'por_kg', precioPorKg: 7500 }],
      gastos: [{ concepto: 'Flete', valorCOP: 900000 }], distribucion: [{ beneficiario: 'Socio', concepto: 'Distribución entre Socios', valorCOP: 5000000, fechaPago: '2026-06-05' }] }] }),
  }))
  assert.equal((await res.json()).importados, 1)
  globalThis.fetch = fetchOriginal
  const [l] = await sheetsDB.getLotes()
  assert.equal(l.nombreLote, 'Venta Junio'); assert.equal(l.fecha, '2026-06-02')
  assert.equal(l.totalCabezas, 20); assert.equal(l.totalBrutoCOP, 67500000); assert.equal(l.totalNetoCOP, 66600000)
  assert.equal(l.animales[0].modalidadPrecio, 'por_kg'); assert.equal(l.animales[0].precioPorKg, 7500)
  assert.equal(l.gastos[0].valorCOP, 900000); assert.equal(l.distribucion[0].fechaPago, '2026-06-05')
  assert.equal(l.registradoPor, 'Importación IA')
})
