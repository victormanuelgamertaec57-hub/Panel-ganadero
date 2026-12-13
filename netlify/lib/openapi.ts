/**
 * openapi.ts — Especificación OpenAPI 3.1 de /api/importar.
 * Cualquier agente (ChatGPT Actions, Claude, Gemini, n8n, scripts) puede leerla en
 * GET /api/importar?formato=openapi y saber cómo llamar la API sin documentación aparte.
 */
import { CATEGORIAS_ANIMALES, RAZONES_VENTA, MAX_LOTES_POR_PETICION } from './lotes.ts'

export function especificacionOpenAPI(origen: string): Record<string, unknown> {
  const animal = {
    type: 'object',
    required: ['categoriaAnimal', 'cantidadCabezas', 'pesoTotalKg', 'modalidadPrecio'],
    properties: {
      categoriaAnimal: { type: 'string', enum: [...CATEGORIAS_ANIMALES], description: 'Se acepta sin importar mayúsculas/tildes.' },
      cantidadCabezas: { type: 'integer', minimum: 1 },
      pesoTotalKg: { type: 'number', minimum: 0, description: 'Peso de TODA la línea (no por animal). Usa 0 si no se pesó.' },
      modalidadPrecio: { type: 'string', enum: ['por_kg', 'por_cabeza'] },
      precioPorKg: { type: 'number', description: 'COP. Obligatorio si modalidadPrecio = por_kg.' },
      precioPorCabeza: { type: 'number', description: 'COP. Obligatorio si modalidadPrecio = por_cabeza.' },
      subtotalCOP: { type: 'number', description: 'Opcional. Si se omite se calcula (kg × precio o cabezas × precio).' },
    },
  }
  const gasto = {
    type: 'object', required: ['concepto', 'valorCOP'],
    properties: { concepto: { type: 'string' }, valorCOP: { type: 'number', minimum: 0 }, observaciones: { type: 'string' } },
  }
  const distribucion = {
    type: 'object', required: ['beneficiario', 'concepto', 'valorCOP'],
    properties: {
      beneficiario: { type: 'string' }, concepto: { type: 'string' }, valorCOP: { type: 'number', minimum: 0 },
      fechaPago: { type: 'string', description: 'YYYY-MM-DD. Por defecto, la fecha del lote.' }, observaciones: { type: 'string' },
    },
  }
  const lote = {
    type: 'object', required: ['fecha', 'nombreLote', 'animales'],
    properties: {
      fecha: { type: 'string', description: 'YYYY-MM-DD (también DD/MM/AAAA).', examples: ['2026-03-14'] },
      nombreLote: { type: 'string' },
      comprador: { type: 'string' },
      razonVenta: { type: 'string', description: `Sugeridas: ${RAZONES_VENTA.join(', ')}. Por defecto "Venta comercial".` },
      observaciones: { type: 'string' },
      animales: { type: 'array', minItems: 1, items: { $ref: '#/components/schemas/Animal' } },
      gastos: { type: 'array', items: { $ref: '#/components/schemas/Gasto' } },
      distribucion: { type: 'array', items: { $ref: '#/components/schemas/Distribucion' } },
    },
  }
  const clave = [{ ClaveApi: [] }]
  return {
    openapi: '3.1.0',
    info: {
      title: 'GenApp — Importación de lotes de venta',
      version: '1.0.0',
      description: 'Carga ventas de ganado (lotes) a GenApp. Flujo: POST con dryRun=true (valida y calcula, no escribe) → revisar → POST con dryRun=false. Todo o nada; los repetidos se omiten.',
    },
    servers: [{ url: origen }],
    paths: {
      '/api/importar': {
        get: {
          operationId: 'obtenerInstrucciones', summary: 'Instrucciones, esquema y ejemplo (sin clave)',
          parameters: [
            { name: 'formato', in: 'query', required: false, schema: { type: 'string', enum: ['openapi'] }, description: 'Con "openapi" devuelve esta especificación.' },
            { name: 'salud', in: 'query', required: false, schema: { type: 'string', enum: ['1'] }, description: 'Con "1" (y clave) verifica la configuración y el acceso a la hoja.' },
          ],
          responses: { '200': { description: 'JSON con instrucciones, o esta especificación, o el estado de salud.' }, '401': { description: 'Con salud=1: clave inválida.' } },
        },
        post: {
          operationId: 'importarLotes', summary: 'Validar o importar lotes', security: clave,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: {
              type: 'object', required: ['lotes'],
              properties: {
                dryRun: { type: 'boolean', default: true, description: 'true (por defecto): solo valida. false: escribe en la hoja.' },
                permitirCategoriasNuevas: { type: 'boolean', default: false },
                lotes: { type: 'array', minItems: 1, maxItems: MAX_LOTES_POR_PETICION, items: { $ref: '#/components/schemas/Lote' } },
              },
            } } },
          },
          responses: {
            '200': { description: 'Validación correcta o importación realizada (ver campos ok, dryRun, importados, totales, duplicados_omitidos, advertencias).' },
            '400': { description: 'Cuerpo inválido o demasiados lotes.' },
            '401': { description: 'Clave inválida o ausente.' },
            '422': { description: 'Hay errores de validación; no se importó nada. Ver "errores" por lote.' },
            '502': { description: 'Google Sheets rechazó la operación.' },
            '503': { description: 'El servidor no está configurado (faltan variables).' },
          },
        },
      },
    },
    components: {
      securitySchemes: { ClaveApi: { type: 'apiKey', in: 'header', name: 'x-api-key' } },
      schemas: { Lote: lote, Animal: animal, Gasto: gasto, Distribucion: distribucion },
    },
  }
}
