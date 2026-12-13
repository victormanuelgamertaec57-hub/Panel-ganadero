#!/usr/bin/env node
/**
 * importar-ia.mjs — Cliente de línea de comandos para /api/importar (sin dependencias).
 * Pensado para agentes de IA y para Victor: valida primero y solo guarda si todo está bien.
 *
 *   GANAPP_URL=https://tu-sitio.netlify.app GANAPP_API_KEY=... node scripts/importar-ia.mjs lotes.json
 *   ... node scripts/importar-ia.mjs lotes.json --aplicar     # valida y, si todo OK, guarda
 *   ... node scripts/importar-ia.mjs --salud                  # revisa que el servidor esté bien configurado
 *
 * lotes.json: una lista de lotes, o { "lotes": [...] }. Formato: GET {GANAPP_URL}/api/importar
 * Códigos de salida: 0 = OK, 1 = errores de validación o del servidor, 2 = uso incorrecto.
 */
import { readFileSync } from 'node:fs'

const MAX_POR_PETICION = 100
const args = process.argv.slice(2)
const flags = new Set(args.filter(a => a.startsWith('--')))
const archivo = args.find(a => !a.startsWith('--'))
const base = (process.env.GANAPP_URL ?? '').replace(/\/+$/, '')
const clave = process.env.GANAPP_API_KEY ?? ''

const salir = (msg, codigo) => { console.error(msg); process.exit(codigo) }
if (!base) salir('Falta GANAPP_URL (ej. https://tu-sitio.netlify.app)', 2)
if (!clave) salir('Falta GANAPP_API_KEY (la IMPORT_API_KEY configurada en Netlify)', 2)

const llamar = async (ruta, opciones = {}) => {
  const res = await fetch(`${base}${ruta}`, { ...opciones, headers: { 'content-type': 'application/json', 'x-api-key': clave } })
  const texto = await res.text()
  try { return { status: res.status, cuerpo: JSON.parse(texto) } } catch { return { status: res.status, cuerpo: { error: texto.slice(0, 300) } } }
}

if (flags.has('--salud')) {
  const { status, cuerpo } = await llamar('/api/importar?salud=1')
  console.log(JSON.stringify(cuerpo, null, 2))
  process.exit(status === 200 && cuerpo.ok ? 0 : 1)
}

if (!archivo) salir('Uso: node scripts/importar-ia.mjs lotes.json [--aplicar] | --salud', 2)

let datos
try { datos = JSON.parse(readFileSync(archivo, 'utf8')) } catch (e) { salir(`No pude leer ${archivo}: ${e.message}`, 2) }
const lotes = Array.isArray(datos) ? datos : datos.lotes
if (!Array.isArray(lotes) || lotes.length === 0) salir('El archivo no trae una lista de lotes.', 2)

const aplicar = flags.has('--aplicar')
const tandas = []
for (let i = 0; i < lotes.length; i += MAX_POR_PETICION) tandas.push(lotes.slice(i, i + MAX_POR_PETICION))
const permitirCategoriasNuevas = flags.has('--categorias-nuevas')
const enviar = (tanda, dryRun) => llamar('/api/importar', { method: 'POST', body: JSON.stringify({ dryRun, permitirCategoriasNuevas, lotes: tanda }) })

console.log(`Validando ${lotes.length} lotes en ${tandas.length} tanda(s)…`)
const total = { cabezas: 0, brutoCOP: 0, netoCOP: 0, listos: 0, duplicados: 0 }
let hayErrores = false
for (const [i, tanda] of tandas.entries()) {
  const { status, cuerpo } = await enviar(tanda, true)
  if (status !== 200) {
    hayErrores = true
    console.error(`✗ Tanda ${i + 1}: ${cuerpo.mensaje ?? cuerpo.error ?? `HTTP ${status}`}`)
    for (const e of cuerpo.errores ?? []) console.error(`   lote ${i * MAX_POR_PETICION + e.lote} (${e.nombreLote ?? '?'}): ${e.errores.join(' | ')}`)
    continue
  }
  total.cabezas += cuerpo.totales.cabezas; total.brutoCOP += cuerpo.totales.brutoCOP; total.netoCOP += cuerpo.totales.netoCOP
  total.listos += cuerpo.listos_para_importar; total.duplicados += cuerpo.duplicados_omitidos.length
  for (const a of cuerpo.advertencias ?? []) console.warn(`  ⚠ ${a}`)
}
if (hayErrores) salir('\nNo se guardó nada. Corrige los errores y vuelve a ejecutar.', 1)

console.log(`✓ Validación correcta: ${total.listos} lotes nuevos, ${total.duplicados} ya existían (se omiten).`)
console.log(`  Cabezas: ${total.cabezas} · Bruto: $${total.brutoCOP.toLocaleString('es-CO')} · Neto: $${total.netoCOP.toLocaleString('es-CO')}`)
if (!aplicar) { console.log('\nNada guardado (modo prueba). Para guardar agrega --aplicar'); process.exit(0) }

let guardados = 0
for (const [i, tanda] of tandas.entries()) {
  const { status, cuerpo } = await enviar(tanda, false)
  if (status !== 200) salir(`✗ Falló la tanda ${i + 1} (${guardados} lotes ya guardados antes): ${cuerpo.mensaje ?? cuerpo.error ?? `HTTP ${status}`}. Reejecuta: los ya guardados se omiten solos.`, 1)
  guardados += cuerpo.importados
}
console.log(`\n✓ Guardados ${guardados} lotes en GanApp. Aparecen en la app en ~1 minuto.`)
