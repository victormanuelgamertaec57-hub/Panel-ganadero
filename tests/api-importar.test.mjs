import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { HojaFalsa, instalarFetchFalso } from './fakeSheet.mjs'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const CLAVE = 'clave-de-prueba-con-mas-de-24-caracteres'
process.env.IMPORT_API_KEY = CLAVE
process.env.GOOGLE_SHEET_ID = 'SHEET1'
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@x.iam.gserviceaccount.com', private_key: privateKey })

const { default: handler } = await import('../netlify/functions/importar.ts')

let hoja
beforeEach(() => { hoja = new HojaFalsa(['Lotes']); instalarFetchFalso(hoja) })

const llamar = async (cuerpo, { clave = CLAVE, metodo = 'POST', url = 'http://x/api/importar' } = {}) => {
  const res = await handler(new Request(url, { method: metodo, headers: clave ? { 'x-api-key': clave } : {}, body: metodo === 'POST' ? JSON.stringify(cuerpo) : undefined }))
  return { status: res.status, json: await res.json() }
}

const lote = (extra = {}) => ({
  fecha: '14/03/2026', nombreLote: 'Venta Marzo', comprador: 'Frigorífico Sur', razonVenta: 'Venta comercial',
  animales: [
    { categoriaAnimal: 'novillo pesado', cantidadCabezas: 40, pesoTotalKg: '19.200', modalidadPrecio: 'por_kg', precioPorKg: 7800 },
    { categoriaAnimal: 'Hembra de Descarte', cantidadCabezas: 10, pesoTotalKg: 4000, modalidadPrecio: 'por_cabeza', precioPorCabeza: '2.900.000' },
  ],
  gastos: [{ concepto: 'Flete', valorCOP: 1800000 }],
  distribucion: [{ beneficiario: 'Mayordomo', concepto: 'Pago a Mayordomos y Administradores de Finca', valorCOP: 3000000 }],
  ...extra,
})

test('GET devuelve instrucciones sin pedir clave', async () => {
  const r = await llamar(undefined, { metodo: 'GET', clave: '' })
  assert.equal(r.status, 200)
  assert.ok(r.json.ejemplo_de_peticion.lotes.length > 0)
})

test('GET ?formato=openapi devuelve la especificación OpenAPI', async () => {
  const r = await llamar(undefined, { metodo: 'GET', clave: '', url: 'http://x/api/importar?formato=openapi' })
  assert.equal(r.status, 200)
  assert.match(r.json.openapi, /^3\./)
  assert.ok(r.json.paths['/api/importar'].post)
})

test('rechaza clave mala o ausente', async () => {
  assert.equal((await llamar({ lotes: [lote()] }, { clave: 'mala' })).status, 401)
  assert.equal((await llamar({ lotes: [lote()] }, { clave: '' })).status, 401)
})

test('503 si la clave del servidor es demasiado corta', async () => {
  process.env.IMPORT_API_KEY = 'corta'
  try { assert.equal((await llamar({ lotes: [lote()] }, { clave: 'corta' })).status, 503) }
  finally { process.env.IMPORT_API_KEY = CLAVE }
})

test('por defecto es dryRun: valida, calcula y NO escribe', async () => {
  const r = await llamar({ lotes: [lote()] })
  assert.equal(r.status, 200)
  assert.equal(r.json.dryRun, true)
  assert.equal(r.json.importados, 0)
  assert.equal(r.json.listos_para_importar, 1)
  assert.deepEqual(r.json.totales, { cabezas: 50, pesoKg: 23200, brutoCOP: 178760000, gastosCOP: 1800000, netoCOP: 176960000 })
  assert.equal(hoja.escrituras, 0)
})

test('dryRun:false escribe las 4 hojas con encabezados y ids consistentes', async () => {
  const r = await llamar({ dryRun: false, lotes: [lote()] })
  assert.equal(r.status, 200)
  assert.equal(r.json.importados, 1)
  const [l] = hoja.datos('Lotes')
  assert.equal(l[1], '2026-03-14')
  assert.equal(l[5], '50'); assert.equal(l[7], '178760000'); assert.equal(l[9], '176960000')
  assert.equal(hoja.datos('Animales por Lote').length, 2)
  assert.ok(hoja.datos('Animales por Lote').every(f => f[1] === l[0]))
  assert.equal(hoja.datos('Gastos por Lote')[0][1], l[0])
  assert.equal(hoja.datos('Distribución Dinero')[0][5], '2026-03-14') // fechaPago por defecto = fecha del lote
  assert.deepEqual(hoja.hojas.get('Lotes')[0].slice(0, 3), ['ID', 'Fecha', 'Nombre Lote'])
})

test('es todo-o-nada: un lote con error bloquea todo', async () => {
  const r = await llamar({ dryRun: false, lotes: [lote(), lote({ nombreLote: 'Malo', animales: [{ categoriaAnimal: 'Vaca', cantidadCabezas: 0, modalidadPrecio: 'x' }] })] })
  assert.equal(r.status, 422)
  assert.equal(r.json.errores[0].lote, 1)
  assert.equal(hoja.datos('Lotes').length, 0)
})

test('no duplica al reenviar (mismo lote en el envío y contra la hoja)', async () => {
  let r = await llamar({ dryRun: false, lotes: [lote(), lote()] })
  assert.equal(r.json.importados, 1); assert.equal(r.json.duplicados_omitidos.length, 1)
  r = await llamar({ dryRun: false, lotes: [lote()] })
  assert.equal(r.json.importados, 0); assert.equal(r.json.duplicados_omitidos.length, 1)
  assert.equal(hoja.datos('Lotes').length, 1)
})

test('100 lotes se importan con pocas escrituras y ids únicos', async () => {
  const lotes = Array.from({ length: 100 }, (_, i) => lote({ nombreLote: `Lote ${i}`, fecha: '2026-05-10' }))
  const r = await llamar({ dryRun: false, lotes })
  assert.equal(r.json.importados, 100)
  const ids = new Set([...hoja.datos('Lotes'), ...hoja.datos('Animales por Lote'), ...hoja.datos('Gastos por Lote'), ...hoja.datos('Distribución Dinero')].map(f => f[0]))
  assert.equal(ids.size, 100 + 200 + 100 + 100)
  assert.ok(hoja.escrituras <= 8, `demasiadas escrituras: ${hoja.escrituras}`)
})

test('subtotal enviado distinto del calculado genera advertencia y se respeta', async () => {
  const r = await llamar({ lotes: [lote({ animales: [{ categoriaAnimal: 'Novillo Pesado', cantidadCabezas: 10, pesoTotalKg: 4000, modalidadPrecio: 'por_kg', precioPorKg: 8000, subtotalCOP: 30000000 }] })] })
  assert.equal(r.status, 200)
  assert.equal(r.json.totales.brutoCOP, 30000000)
  assert.ok(r.json.advertencias.some(a => a.includes('difiere')))
})

test('categoría desconocida falla salvo permitirCategoriasNuevas', async () => {
  const raro = lote({ animales: [{ categoriaAnimal: 'Búfalo', cantidadCabezas: 2, pesoTotalKg: 800, modalidadPrecio: 'por_cabeza', precioPorCabeza: 3000000 }] })
  assert.equal((await llamar({ lotes: [raro] })).status, 422)
  assert.equal((await llamar({ lotes: [raro], permitirCategoriasNuevas: true })).status, 200)
})

test('?salud=1 con clave verifica el acceso a la hoja', async () => {
  const r = await llamar(undefined, { metodo: 'GET', url: 'http://x/api/importar?salud=1' })
  assert.equal(r.status, 200)
  assert.equal(r.json.ok, true)
  assert.equal(r.json.hoja_accesible, true)
})

test('?salud=1 sin clave responde 401', async () => {
  const r = await llamar(undefined, { metodo: 'GET', clave: '', url: 'http://x/api/importar?salud=1' })
  assert.equal(r.status, 401)
})
