/**
 * excelParser.ts — Parseador Excel para GanApp
 * Lee hojas Ventas / Gastos por Venta / Distribución con detección por similitud.
 * Convierte fechas DD/MM/AAAA → ISO, limpia números (COP, $, puntos, comas).
 * Celdas vacías o con "REVISAR" se marcan como PENDIENTE.
 */

import * as XLSX from 'xlsx';
import type {
  DatosImportacion,
  RawLote,
  RawAnimal,
  RawGasto,
  RawDistribucion,
  ValidationResult,
  ErrorImportacion,
} from '../types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Normaliza texto: minúsculas, sin tildes, sin espacios extra */
const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/** Detecta la hoja más similar a un conjunto de palabras clave */
function detectarHoja(nombres: string[], claves: string[]): string {
  for (const clave of claves) {
    const match = nombres.find(n => norm(n).includes(norm(clave)));
    if (match) return match;
  }
  return nombres[0] ?? '';
}

/** Convierte fecha DD/MM/AAAA o DD-MM-AAAA a ISO YYYY-MM-DD */
export function fechaAISO(raw: string | number | undefined): string {
  if (raw === undefined || raw === null || String(raw).trim() === '') return '';

  // Si es número serial de Excel
  if (typeof raw === 'number') {
    const date = XLSX.SSF.parse_date_code(raw);
    if (date) {
      const y = date.y;
      const m = String(date.m).padStart(2, '0');
      const d = String(date.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const s = String(raw).trim();

  // DD/MM/AAAA o DD-MM-AAAA
  const matchDMY = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (matchDMY) {
    const [, d, m, y] = matchDMY;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // YYYY-MM-DD ya en formato ISO
  const matchISO = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (matchISO) return s;

  // Intentar parseo genérico
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];

  return s; // devolver tal cual si no se puede parsear
}

/** Limpia un valor numérico: quita $, COP, puntos de miles, comas decimales */
export function limpiarNumero(raw: string | number | undefined): number | 'PENDIENTE' {
  if (raw === undefined || raw === null) return 'PENDIENTE';
  if (typeof raw === 'number') return isNaN(raw) ? 'PENDIENTE' : raw;

  const s = String(raw).trim();
  if (s === '' || norm(s) === 'revisar' || norm(s) === 'pendiente' || s === '-') return 'PENDIENTE';

  // Quitar símbolos monetarios y texto
  const cleaned = s
    .replace(/COP/gi, '')
    .replace(/\$/g, '')
    .replace(/\s/g, '')
    // Detectar si usa punto como separador de miles (ej: 1.500.000) o decimal
    // Heurística: si hay más de un punto, son separadores de miles
    .replace(/\.(?=\d{3}(?:[.,]|$))/g, '') // quitar puntos de miles
    .replace(/,/g, '.'); // coma decimal → punto

  const n = parseFloat(cleaned);
  return isNaN(n) ? 'PENDIENTE' : n;
}

/** Limpia texto: si está vacío o dice REVISAR → PENDIENTE */
function limpiarTexto(raw: string | number | undefined): string {
  if (raw === undefined || raw === null) return 'PENDIENTE';
  const s = String(raw).trim();
  if (s === '' || norm(s) === 'revisar') return 'PENDIENTE';
  return s;
}

// ─── Mapeo flexible de columnas ───────────────────────────────────────────────

type ColMap = Record<string, number>;

/** Construye un mapa { aliasNormalizado → índice } desde la fila de headers */
function buildColMap(headers: (string | undefined)[]): ColMap {
  const map: ColMap = {};
  headers.forEach((h, i) => {
    if (h !== undefined && h !== null) {
      map[norm(String(h))] = i;
    }
  });
  return map;
}

/** Busca el índice de columna por lista de alias (primer match gana) */
function col(map: ColMap, aliases: string[]): number {
  for (const alias of aliases) {
    const idx = map[norm(alias)];
    if (idx !== undefined) return idx;
  }
  return -1;
}

/** Obtiene el valor de una celda por alias */
function getCell(row: (string | number | undefined)[], map: ColMap, aliases: string[]): string | number | undefined {
  const idx = col(map, aliases);
  return idx >= 0 ? row[idx] : undefined;
}

// ─── Parseo de hojas ──────────────────────────────────────────────────────────

function parsearHojaVentas(ws: XLSX.WorkSheet): RawLote[] {
  const data = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(ws, {
    header: 1,
    defval: undefined,
    raw: true,
  }) as (string | number | undefined)[][];

  if (data.length < 2) return [];

  const headers = (data[0] ?? []).map(h => (h !== undefined ? String(h) : undefined));
  const map = buildColMap(headers);

  const lotes: RawLote[] = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row || row.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

    const fecha = fechaAISO(getCell(row, map, ['fecha', 'fecha venta', 'date', 'fecha_venta']));
    const nombreLote = limpiarTexto(getCell(row, map, ['nombre lote', 'nombre_lote', 'lote', 'nombrelote', 'nombre']));
    const comprador = limpiarTexto(getCell(row, map, ['comprador', 'buyer', 'cliente']));
    const razonVenta = limpiarTexto(getCell(row, map, ['razon venta', 'razon_venta', 'razon', 'motivo', 'reason']));
    const observaciones = limpiarTexto(getCell(row, map, ['observaciones', 'notas', 'notes', 'obs']));

    // Animal embebido en la misma fila
    const categoriaAnimal = limpiarTexto(getCell(row, map, ['categoria animal', 'categoria_animal', 'tipo animal', 'tipo_animal', 'categoria', 'animal']));
    const cantidadCabezas = limpiarNumero(getCell(row, map, ['cantidad cabezas', 'cantidad_cabezas', 'cabezas', 'cantidad', 'cant']));
    const pesoTotalKg = limpiarNumero(getCell(row, map, ['peso total kg', 'peso_total_kg', 'peso total', 'peso kg', 'peso']));
    const modalidadRaw = limpiarTexto(getCell(row, map, ['modalidad precio', 'modalidad_precio', 'modalidad', 'tipo precio']));
    const modalidadPrecio: 'por_kg' | 'por_cabeza' = norm(modalidadRaw).includes('cabeza') ? 'por_cabeza' : 'por_kg';
    const precioPorKg = limpiarNumero(getCell(row, map, ['precio por kg', 'precio_por_kg', 'precio kg', 'precio/kg']));
    const precioPorCabeza = limpiarNumero(getCell(row, map, ['precio por cabeza', 'precio_por_cabeza', 'precio cabeza']));
    const subtotalCOP = limpiarNumero(getCell(row, map, ['subtotal cop', 'subtotal_cop', 'subtotal', 'valor', 'total']));

    const animal: RawAnimal = {
      categoriaAnimal,
      cantidadCabezas,
      pesoTotalKg,
      modalidadPrecio,
      precioPorKg: precioPorKg !== 'PENDIENTE' ? precioPorKg : undefined,
      precioPorCabeza: precioPorCabeza !== 'PENDIENTE' ? precioPorCabeza : undefined,
      subtotalCOP,
      _filaExcel: i + 1,
    };

    const advertencias: string[] = [];
    if (fecha === '') advertencias.push(`Fila ${i + 1}: fecha no reconocida`);
    if (nombreLote === 'PENDIENTE') advertencias.push(`Fila ${i + 1}: nombre de lote vacío`);

    lotes.push({
      fecha: fecha || new Date().toISOString().split('T')[0],
      nombreLote: nombreLote === 'PENDIENTE' ? `Lote fila ${i + 1}` : nombreLote,
      comprador: comprador === 'PENDIENTE' ? undefined : comprador,
      razonVenta: razonVenta === 'PENDIENTE' ? 'Sin especificar' : razonVenta,
      observaciones: observaciones === 'PENDIENTE' ? undefined : observaciones,
      animales: [animal],
      gastos: [],
      distribucion: [],
      _filaExcel: i + 1,
      _advertencias: advertencias,
    });
  }

  return lotes;
}

function parsearHojaGastos(ws: XLSX.WorkSheet): Map<string, RawGasto[]> {
  const data = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(ws, {
    header: 1,
    defval: undefined,
    raw: true,
  }) as (string | number | undefined)[][];

  const result = new Map<string, RawGasto[]>();
  if (data.length < 2) return result;

  const headers = (data[0] ?? []).map(h => (h !== undefined ? String(h) : undefined));
  const map = buildColMap(headers);

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row || row.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

    const idLote = limpiarTexto(getCell(row, map, ['id lote', 'id_lote', 'lote', 'nombre lote', 'nombre_lote']));
    const concepto = limpiarTexto(getCell(row, map, ['concepto', 'descripcion', 'gasto', 'detalle']));
    const valorCOP = limpiarNumero(getCell(row, map, ['valor cop', 'valor_cop', 'valor', 'monto', 'costo']));
    const observaciones = limpiarTexto(getCell(row, map, ['observaciones', 'notas', 'obs']));

    const gasto: RawGasto = {
      concepto: concepto === 'PENDIENTE' ? 'Sin concepto' : concepto,
      valorCOP,
      observaciones: observaciones === 'PENDIENTE' ? undefined : observaciones,
      _filaExcel: i + 1,
    };

    const key = idLote === 'PENDIENTE' ? '__sin_lote__' : idLote;
    const arr = result.get(key) ?? [];
    arr.push(gasto);
    result.set(key, arr);
  }

  return result;
}

function parsearHojaDistribucion(ws: XLSX.WorkSheet): Map<string, RawDistribucion[]> {
  const data = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(ws, {
    header: 1,
    defval: undefined,
    raw: true,
  }) as (string | number | undefined)[][];

  const result = new Map<string, RawDistribucion[]>();
  if (data.length < 2) return result;

  const headers = (data[0] ?? []).map(h => (h !== undefined ? String(h) : undefined));
  const map = buildColMap(headers);

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row || row.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

    const idLote = limpiarTexto(getCell(row, map, ['id lote', 'id_lote', 'lote', 'nombre lote', 'nombre_lote']));
    const beneficiario = limpiarTexto(getCell(row, map, ['beneficiario', 'destinatario', 'persona', 'nombre']));
    const concepto = limpiarTexto(getCell(row, map, ['concepto', 'descripcion', 'detalle', 'destino']));
    const valorCOP = limpiarNumero(getCell(row, map, ['valor cop', 'valor_cop', 'valor', 'monto', 'pago']));
    const fechaPago = fechaAISO(getCell(row, map, ['fecha pago', 'fecha_pago', 'fecha', 'date']));
    const observaciones = limpiarTexto(getCell(row, map, ['observaciones', 'notas', 'obs']));

    const dist: RawDistribucion = {
      beneficiario: beneficiario === 'PENDIENTE' ? 'Sin especificar' : beneficiario,
      concepto: concepto === 'PENDIENTE' ? 'Sin concepto' : concepto,
      valorCOP,
      fechaPago: fechaPago || new Date().toISOString().split('T')[0],
      observaciones: observaciones === 'PENDIENTE' ? undefined : observaciones,
      _filaExcel: i + 1,
    };

    const key = idLote === 'PENDIENTE' ? '__sin_lote__' : idLote;
    const arr = result.get(key) ?? [];
    arr.push(dist);
    result.set(key, arr);
  }

  return result;
}

// ─── Función principal ────────────────────────────────────────────────────────

export async function parsearExcelGanapp(file: File): Promise<DatosImportacion> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  const nombres = wb.SheetNames;
  const advertencias: string[] = [];

  // Detectar hojas por similitud
  const hojaVentas = detectarHoja(nombres, ['ventas', 'lotes', 'venta', 'animales', 'datos']);
  const hojaGastos = detectarHoja(
    nombres.filter(n => n !== hojaVentas),
    ['gastos por venta', 'gastos_por_venta', 'gastos venta', 'gastos', 'gasto'],
  );
  const hojaDistribucion = detectarHoja(
    nombres.filter(n => n !== hojaVentas && n !== hojaGastos),
    ['distribucion', 'distribución', 'pagos', 'destino', 'distribuir'],
  );

  if (!hojaVentas) advertencias.push('No se encontró hoja de Ventas/Lotes');
  if (!hojaGastos) advertencias.push('No se encontró hoja de Gastos');
  if (!hojaDistribucion) advertencias.push('No se encontró hoja de Distribución');

  const wsVentas = wb.Sheets[hojaVentas];
  const wsGastos = wb.Sheets[hojaGastos];
  const wsDistribucion = wb.Sheets[hojaDistribucion];

  const lotes = wsVentas ? parsearHojaVentas(wsVentas) : [];
  const gastosPorLote = wsGastos ? parsearHojaGastos(wsGastos) : new Map<string, RawGasto[]>();
  const distPorLote = wsDistribucion ? parsearHojaDistribucion(wsDistribucion) : new Map<string, RawDistribucion[]>();

  // Asociar gastos y distribución a lotes por nombre
  for (const lote of lotes) {
    const key = lote.nombreLote;
    // Solo lo que pertenece al lote por nombre. Antes los registros sin lote se copiaban a TODOS
    // los lotes sin gastos propios, inflando gastos y distribución.
    const gastosLote = gastosPorLote.get(key) ?? [];
    const distLote = distPorLote.get(key) ?? [];
    lote.gastos = gastosLote;
    lote.distribucion = distLote;
  }

  // Registros sin lote asociado → advertencia (no se asignan a ningún lote)
  if (gastosPorLote.has('__sin_lote__')) {
    advertencias.push(`${gastosPorLote.get('__sin_lote__')!.length} gastos sin lote identificado (no se importarán)`);
  }
  if (distPorLote.has('__sin_lote__')) {
    advertencias.push(`${distPorLote.get('__sin_lote__')!.length} pagos de distribución sin lote identificado (no se importarán)`);
  }
  // Nombres de lote en Gastos/Distribución que no existen en Ventas
  const nombresLotes = new Set(lotes.map(l => l.nombreLote));
  for (const [clave, arr] of [...gastosPorLote, ...distPorLote]) {
    if (clave !== '__sin_lote__' && !nombresLotes.has(clave)) {
      advertencias.push(`"${clave}" aparece en Gastos/Distribución (${arr.length} filas) pero no existe en Ventas`);
    }
  }

  return {
    lotes,
    hojaVentas,
    hojaGastos,
    hojaDistribucion,
    totalFilas: lotes.length,
    advertencias,
  };
}

// ─── Validación ───────────────────────────────────────────────────────────────

export function validarDatosImportacion(datos: DatosImportacion): ValidationResult {
  const errores: string[] = [];
  const advertencias: string[] = [...datos.advertencias];
  const erroresDetallados: ErrorImportacion[] = [];

  if (datos.lotes.length === 0) {
    errores.push('No se encontraron lotes para importar');
    return { valido: false, errores, advertencias, erroresDetallados };
  }

  for (const lote of datos.lotes) {
    const fila = lote._filaExcel ?? 0;

    // Fecha
    if (!lote.fecha || lote.fecha === '') {
      errores.push(`Fila ${fila}: fecha inválida o vacía`);
      erroresDetallados.push({ fila, campo: 'fecha', mensaje: 'Fecha inválida o vacía', valorOriginal: '' });
    }

    // Nombre lote
    if (!lote.nombreLote || lote.nombreLote.startsWith('Lote fila')) {
      advertencias.push(`Fila ${fila}: nombre de lote generado automáticamente`);
    }

    // Animales
    for (const animal of lote.animales) {
      const filaA = animal._filaExcel ?? fila;

      if (animal.cantidadCabezas === 'PENDIENTE') {
        erroresDetallados.push({ fila: filaA, campo: 'cantidadCabezas', mensaje: 'Cantidad de cabezas vacía o inválida', valorOriginal: 'PENDIENTE' });
        advertencias.push(`Fila ${filaA}: cantidad de cabezas PENDIENTE`);
      }

      if (animal.subtotalCOP === 'PENDIENTE') {
        erroresDetallados.push({ fila: filaA, campo: 'subtotalCOP', mensaje: 'Subtotal COP vacío o inválido', valorOriginal: 'PENDIENTE' });
        advertencias.push(`Fila ${filaA}: subtotal COP PENDIENTE`);
      }

      if (animal.modalidadPrecio === 'por_kg' && animal.precioPorKg === undefined) {
        advertencias.push(`Fila ${filaA}: modalidad por_kg sin precio por kg`);
      }
    }

    // Gastos
    for (const gasto of lote.gastos) {
      if (gasto.valorCOP === 'PENDIENTE') {
        erroresDetallados.push({
          fila: gasto._filaExcel ?? fila,
          campo: 'valorCOP',
          mensaje: 'Valor de gasto vacío o inválido',
          valorOriginal: 'PENDIENTE',
        });
      }
    }

    // Advertencias propias del lote
    if (lote._advertencias) {
      advertencias.push(...lote._advertencias);
    }
  }

  return {
    valido: errores.length === 0,
    errores,
    advertencias,
    erroresDetallados,
  };
}

// ─── Generador de reporte de errores Excel ────────────────────────────────────

export function generarReporteErrores(
  erroresDetallados: ErrorImportacion[],
  advertencias: string[],
): Blob {
  const wb = XLSX.utils.book_new();

  // Hoja de errores detallados
  const errData = [
    ['Fila Excel', 'Campo', 'Mensaje', 'Valor Original'],
    ...erroresDetallados.map(e => [e.fila, e.campo, e.mensaje, e.valorOriginal]),
  ];
  const wsErr = XLSX.utils.aoa_to_sheet(errData);
  XLSX.utils.book_append_sheet(wb, wsErr, 'Errores');

  // Hoja de advertencias
  const advData = [
    ['#', 'Advertencia'],
    ...advertencias.map((a, i) => [i + 1, a]),
  ];
  const wsAdv = XLSX.utils.aoa_to_sheet(advData);
  XLSX.utils.book_append_sheet(wb, wsAdv, 'Advertencias');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
