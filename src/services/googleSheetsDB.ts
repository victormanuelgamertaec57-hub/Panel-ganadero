import { HOJAS_SHEETS, CACHE_TTL_MINUTOS, MAX_REINTENTOS_API } from '../constants';
import type { Lote, KPIs, AnimalLote, GastoLote, DistribucionDinero } from '../types';
import { cache } from './cache';
import { asegurarGapi, SesionGoogleVencida } from './gapiClient';

// ─── Constants ────────────────────────────────────────────────────────────────

const TTL_MS = CACHE_TTL_MINUTOS * 60 * 1000;

const CACHE_KEYS = {
  LOTES: 'lotes',
  LOTE: (id: string) => `lotes:${id}`,
  KPIS: 'kpis',
} as const;

// ─── gapi type shim (loaded via CDN script tag) ───────────────────────────────

interface SheetsValues {
  get: (params: {
    spreadsheetId: string;
    range: string;
    valueRenderOption?: string;
  }) => Promise<{ result: { values?: string[][] } }>;
  update: (params: {
    spreadsheetId: string;
    range: string;
    valueInputOption: string;
    resource: { values: string[][] };
  }) => Promise<unknown>;
  batchUpdate: (params: {
    spreadsheetId: string;
    resource: { valueInputOption: string; data: { range: string; values: string[][] }[] };
  }) => Promise<unknown>;
  clear: (params: { spreadsheetId: string; range: string }) => Promise<unknown>;
}

interface GapiSheets {
  spreadsheets: {
    values: SheetsValues;
    batchUpdate: (params: {
      spreadsheetId: string;
      resource: { requests: unknown[] };
    }) => Promise<unknown>;
    get: (params: { spreadsheetId: string }) => Promise<{
      result: { sheets: { properties: { title: string } }[] };
    }>;
  };
}

declare const gapi: {
  client: {
    sheets: GapiSheets;
  };
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Exponential backoff retry wrapper. */
async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number = MAX_REINTENTOS_API,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await asegurarGapi(); // carga gapi y entrega el token vigente
      return await fn();
    } catch (err) {
      lastError = err;
      if (err instanceof SesionGoogleVencida) throw err; // reintentar no sirve
      if (attempt < retries) {
        const delay = Math.pow(2, attempt) * 500; // 500ms, 1s, 2s
        await new Promise(res => setTimeout(res, delay));
      }
    }
  }
  throw lastError;
}

/** Generate a unique ID: timestamp + 8-char random hex (4 chars colisionaban al crear cientos de lotes en el mismo milisegundo). */
const newId = (): string => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return `${Date.now()}-${buf[0].toString(16).padStart(8, '0')}`;
};

/** Rango A1 con el nombre de hoja entre comillas (obligatorio si tiene espacios o tildes). */
const rango = (hoja: string, celdas: string): string => `'${hoja.replace(/'/g, "''")}'!${celdas}`;

/** Parse a numeric string safely. */
const num = (v: string | undefined): number => parseFloat(v ?? '0') || 0;

// ─── Row ↔ Lote serialisation ─────────────────────────────────────────────────

/**
 * Column layout for the "Lotes" sheet:
 * A=id  B=fecha  C=nombreLote  D=comprador  E=razonVenta
 * F=totalCabezas  G=pesoTotalKg  H=totalBrutoCOP  I=totalGastosCOP
 * J=totalNetoCOP  K=observaciones  L=fechaRegistro  M=registradoPor
 */
const loteToRow = (l: Lote): string[] => [
  l.id,
  l.fecha,
  l.nombreLote ?? l.nombre_lote,
  l.comprador ?? '',
  l.razonVenta ?? l.razon_venta,
  String(l.totalCabezas ?? ''),
  String(l.pesoTotalKg ?? ''),
  String(l.totalBrutoCOP ?? l.total_bruto ?? ''),
  String(l.totalGastosCOP ?? l.total_gastos ?? ''),
  String(l.totalNetoCOP ?? l.total_neto ?? ''),
  l.observaciones ?? l.notas ?? '',
  l.fechaRegistro ?? new Date().toISOString(),
  l.registradoPor ?? '',
];

/** Deja la fecha como AAAA-MM-DD aunque en la hoja esté como 15/03/2026, 15-3-26 o 2026/3/15. */
export const normalizarFecha = (v: string | undefined): string => {
  const t = (v ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  let m = t.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})/)
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return t
}

const rowToLote = (row: string[]): Lote => {
  const [
    id, fecha, nombreLote, comprador, razonVenta,
    totalCabezas, pesoTotalKg, totalBrutoCOP, totalGastosCOP,
    totalNetoCOP, observaciones, fechaRegistro, registradoPor,
  ] = row;

  return {
    id,
    fecha: normalizarFecha(fecha),
    nombreLote,
    nombre_lote: nombreLote,
    comprador,
    razonVenta,
    razon_venta: razonVenta,
    totalCabezas: num(totalCabezas),
    pesoTotalKg: num(pesoTotalKg),
    totalBrutoCOP: num(totalBrutoCOP),
    totalGastosCOP: num(totalGastosCOP),
    totalNetoCOP: num(totalNetoCOP),
    total_bruto: num(totalBrutoCOP),
    total_gastos: num(totalGastosCOP),
    total_neto: num(totalNetoCOP),
    observaciones,
    notas: observaciones,
    fechaRegistro,
    registradoPor,
    items: [],
    gastos_operativos: [],
    pagos_destino: [],
  };
};

// ─── Sub-table row serialisation ──────────────────────────────────────────────

const animalToRow = (a: AnimalLote): string[] => [
  a.id,
  a.idLote,
  a.categoriaAnimal,
  String(a.cantidadCabezas),
  String(a.pesoTotalKg),
  a.modalidadPrecio,
  String(a.precioPorKg ?? ''),
  String(a.precioPorCabeza ?? ''),
  String(a.subtotalCOP),
];

const rowToAnimal = (r: string[]): AnimalLote => ({
  id: r[0],
  idLote: r[1],
  categoriaAnimal: r[2],
  cantidadCabezas: num(r[3]),
  pesoTotalKg: num(r[4]),
  modalidadPrecio: (r[5] as 'por_kg' | 'por_cabeza') ?? 'por_kg',
  precioPorKg: num(r[6]) || undefined,
  precioPorCabeza: num(r[7]) || undefined,
  subtotalCOP: num(r[8]),
});

const gastoToRow = (g: GastoLote): string[] => [
  g.id,
  g.idLote,
  g.concepto,
  String(g.valorCOP),
  g.observaciones ?? '',
];

const rowToGasto = (r: string[]): GastoLote => ({
  id: r[0],
  idLote: r[1],
  concepto: r[2],
  valorCOP: num(r[3]),
  observaciones: r[4],
});

const distToRow = (d: DistribucionDinero): string[] => [
  d.id,
  d.idLote,
  d.beneficiario,
  d.concepto,
  String(d.valorCOP),
  d.fechaPago ?? '',
  d.observaciones ?? '',
];

const rowToDist = (r: string[]): DistribucionDinero => ({
  id: r[0],
  idLote: r[1],
  beneficiario: r[2],
  concepto: r[3],
  valorCOP: num(r[4]),
  fechaPago: r[5],
  observaciones: r[6],
});

// ─── GoogleSheetsDB ───────────────────────────────────────────────────────────

class GoogleSheetsDB {
  private spreadsheetId: string | null = null;

  // ── Configuration ──────────────────────────────────────────────────────────

  setSpreadsheetId(id: string): void {
    this.spreadsheetId = id;
    cache.invalidateAll(); // new sheet → stale cache
  }

  getSpreadsheetId(): string | null {
    return this.spreadsheetId;
  }

  isConfigured(): boolean {
    return !!this.spreadsheetId;
  }

  private get sid(): string {
    if (!this.spreadsheetId) throw new Error('GoogleSheetsDB: spreadsheetId no configurado');
    return this.spreadsheetId;
  }

  // ── Sheet initialisation ───────────────────────────────────────────────────

  /**
   * Ensure all required sheets exist; create missing ones with header rows.
   */
  async initSheets(): Promise<void> {
    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.get({ spreadsheetId: this.sid }),
    );

    const existing = new Set(
      res.result.sheets.map((s) => s.properties.title),
    );

    const headers: Record<string, string[]> = {
      [HOJAS_SHEETS.LOTES]: [
        'ID', 'Fecha', 'Nombre Lote', 'Comprador', 'Razón Venta',
        'Total Cabezas', 'Peso Total Kg', 'Total Bruto COP', 'Total Gastos COP',
        'Total Neto COP', 'Observaciones', 'Fecha Registro', 'Registrado Por',
      ],
      [HOJAS_SHEETS.ANIMALES]: [
        'ID', 'ID Lote', 'Categoría Animal', 'Cantidad Cabezas', 'Peso Total Kg',
        'Modalidad Precio', 'Precio Por Kg', 'Precio Por Cabeza', 'Subtotal COP',
      ],
      [HOJAS_SHEETS.GASTOS]: [
        'ID', 'ID Lote', 'Concepto', 'Valor COP', 'Observaciones',
      ],
      [HOJAS_SHEETS.DISTRIBUCION]: [
        'ID', 'ID Lote', 'Beneficiario', 'Concepto', 'Valor COP',
        'Fecha Pago', 'Observaciones',
      ],
    };

    const toCreate = Object.keys(headers).filter((h) => !existing.has(h));
    if (toCreate.length > 0) {
      await withRetry(() =>
        gapi.client.sheets.spreadsheets.batchUpdate({
          spreadsheetId: this.sid,
          resource: {
            requests: toCreate.map((title) => ({
              addSheet: { properties: { title } },
            })),
          },
        }),
      );
    }

    // Hojas nuevas + hojas que ya existían pero están vacías (sin encabezado): sin la fila 1 la app,
    // que lee desde la fila 2, no mostraría el primer lote guardado.
    const needHeaders = [...toCreate];
    for (const title of Object.keys(headers).filter((h) => existing.has(h))) {
      const a1 = await withRetry(() =>
        gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: this.sid, range: rango(title, 'A1:A1') }),
      );
      if (!a1.result.values?.[0]?.[0]) needHeaders.push(title);
    }

    if (needHeaders.length > 0) {
      await withRetry(() =>
        gapi.client.sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: this.sid,
          resource: {
            valueInputOption: 'RAW',
            data: needHeaders.map((title) => ({
              range: rango(title, 'A1'),
              values: [headers[title]],
            })),
          },
        }),
      );
    }
  }

  // ── Lotes ──────────────────────────────────────────────────────────────────

  async getLotes(): Promise<Lote[]> {
    const cached = cache.get<Lote[]>(CACHE_KEYS.LOTES);
    if (cached) return cached;

    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.LOTES, `A2:M`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );

    const rows: string[][] = res.result.values ?? [];
    const baseLotes = rows.filter((r) => r[0]).map(rowToLote);

    // Enrich lotes with their sub-table data
    const [allAnimales, allGastos, allDist] = await Promise.all([
      this._getAllAnimales(),
      this._getAllGastos(),
      this._getAllDistribucion(),
    ]);

    const lotes = baseLotes.map(lote => ({
      ...lote,
      animales: allAnimales.filter(a => a.idLote === lote.id),
      gastos: allGastos.filter(g => g.idLote === lote.id),
      distribucion: allDist.filter(d => d.idLote === lote.id),
      // Map to legacy fields too
      items: allAnimales.filter(a => a.idLote === lote.id).map(a => ({
        id: a.id,
        codigo: '',
        descripcion: a.categoriaAnimal,
        tipo_animal: a.categoriaAnimal,
        cantidad: a.cantidadCabezas,
        modalidad: (a.modalidadPrecio === 'por_kg' ? 'por_kilo' : 'por_cabeza') as 'por_kilo' | 'por_cabeza',
        peso_total_kg: a.pesoTotalKg,
        precio_por_kg: a.precioPorKg,
        precio_por_cabeza: a.precioPorCabeza,
        valor_total: a.subtotalCOP,
      })),
      gastos_operativos: allGastos.filter(g => g.idLote === lote.id).map(g => ({
        id: g.id,
        descripcion: g.concepto,
        monto: g.valorCOP,
      })),
      pagos_destino: allDist.filter(d => d.idLote === lote.id).map(d => ({
        id: d.id,
        beneficiario: d.beneficiario,
        concepto: d.concepto,
        monto: d.valorCOP,
      })),
    }));

    cache.set(CACHE_KEYS.LOTES, lotes, TTL_MS);
    return lotes;
  }

  async getLoteById(id: string): Promise<Lote | undefined> {
    const cacheKey = CACHE_KEYS.LOTE(id);
    const cached = cache.get<Lote>(cacheKey);
    if (cached) return cached;

    const lotes = await this.getLotes();
    const lote = lotes.find((l) => l.id === id);
    if (lote) cache.set(cacheKey, lote, TTL_MS);
    return lote;
  }

  /**
   * Convierte un lote en las filas de las 4 hojas (acepta el modelo nuevo y el legacy).
   * Compartido por createLote y createLotes para que ambos escriban exactamente igual.
   */
  private _filasDeLote(lote: Lote): { lote: string[]; animales: string[][]; gastos: string[][]; distribucion: string[][] } {
    const id = lote.id;

    const animales = lote.animales?.length
      ? lote.animales.map(a => animalToRow({ ...a, idLote: id }))
      : (lote.items ?? []).map(item => animalToRow({
          id: item.id || newId(),
          idLote: id,
          categoriaAnimal: item.tipo_animal,
          cantidadCabezas: item.cantidad,
          pesoTotalKg: item.peso_total_kg ?? 0,
          modalidadPrecio: item.modalidad === 'por_kilo' ? 'por_kg' : 'por_cabeza',
          precioPorKg: item.precio_por_kg,
          precioPorCabeza: item.precio_por_cabeza,
          subtotalCOP: item.valor_total,
        }));

    const gastos = lote.gastos?.length
      ? lote.gastos.map(g => gastoToRow({ ...g, idLote: id }))
      : (lote.gastos_operativos ?? []).map(g => gastoToRow({
          id: g.id || newId(),
          idLote: id,
          concepto: g.descripcion,
          valorCOP: g.monto,
        }));

    const distribucion = lote.distribucion?.length
      ? lote.distribucion.map(d => distToRow({ ...d, idLote: id }))
      : (lote.pagos_destino ?? []).map(p => distToRow({
          id: p.id || newId(),
          idLote: id,
          beneficiario: p.beneficiario,
          concepto: p.concepto,
          valorCOP: p.monto,
          fechaPago: lote.fecha,
        }));

    return { lote: loteToRow(lote), animales, gastos, distribucion };
  }

  async createLote(data: Omit<Lote, 'id'>): Promise<Lote> {
    const [creado] = await this.createLotes([data]);
    return creado;
  }

  /**
   * Crea varios lotes con solo 4 llamadas a la API (una por hoja), sin importar cuántos sean.
   * Orden: detalles primero y el lote al final, para que un fallo a medias no deje un lote
   * visible sin sus animales. Importar 200 lotes uno por uno supera la cuota de Google (60 escrituras/min).
   */
  async createLotes(datos: Omit<Lote, 'id'>[]): Promise<Lote[]> {
    if (datos.length === 0) return [];

    const lotes: Lote[] = datos.map(d => ({ ...d, id: newId() }) as Lote);
    const filas = lotes.map(l => this._filasDeLote(l));

    await this._appendRows(HOJAS_SHEETS.ANIMALES, filas.flatMap(f => f.animales));
    await this._appendRows(HOJAS_SHEETS.GASTOS, filas.flatMap(f => f.gastos));
    await this._appendRows(HOJAS_SHEETS.DISTRIBUCION, filas.flatMap(f => f.distribucion));
    await this._appendRows(HOJAS_SHEETS.LOTES, filas.map(f => f.lote));

    lotes.forEach(l => this._invalidateLoteCache(l.id));
    return lotes;
  }

  async updateLote(lote: Lote): Promise<void> {
    // 1. Update lote master row
    const lotes = await this._getRawLoteRows();
    const rowIndex = lotes.findIndex((r) => r[0] === lote.id);
    if (rowIndex === -1) throw new Error(`Lote ${lote.id} no encontrado en Sheets`);

    const sheetRow = rowIndex + 2; // +1 header, +1 1-based
    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.LOTES, `A${sheetRow}:M${sheetRow}`),
        valueInputOption: 'RAW',
        resource: { values: [loteToRow(lote)] },
      }),
    );

    // 2. Delete old sub-rows for this lote and re-write
    await this._deleteSubRowsForLote(lote.id);

    // 3. Re-write animales
    if (lote.animales?.length) {
      const rows = lote.animales.map(a => animalToRow({ ...a, idLote: lote.id }));
      await this._appendRows(HOJAS_SHEETS.ANIMALES, rows);
    } else if (lote.items?.length) {
      const rows = lote.items.map(item => animalToRow({
        id: item.id || newId(),
        idLote: lote.id,
        categoriaAnimal: item.tipo_animal,
        cantidadCabezas: item.cantidad,
        pesoTotalKg: item.peso_total_kg ?? 0,
        modalidadPrecio: item.modalidad === 'por_kilo' ? 'por_kg' : 'por_cabeza',
        precioPorKg: item.precio_por_kg,
        precioPorCabeza: item.precio_por_cabeza,
        subtotalCOP: item.valor_total,
      }));
      await this._appendRows(HOJAS_SHEETS.ANIMALES, rows);
    }

    // 4. Re-write gastos
    if (lote.gastos?.length) {
      const rows = lote.gastos.map(g => gastoToRow({ ...g, idLote: lote.id }));
      await this._appendRows(HOJAS_SHEETS.GASTOS, rows);
    } else if (lote.gastos_operativos?.length) {
      const rows = lote.gastos_operativos.map(g => gastoToRow({
        id: g.id || newId(),
        idLote: lote.id,
        concepto: g.descripcion,
        valorCOP: g.monto,
      }));
      await this._appendRows(HOJAS_SHEETS.GASTOS, rows);
    }

    // 5. Re-write distribución
    if (lote.distribucion?.length) {
      const rows = lote.distribucion.map(d => distToRow({ ...d, idLote: lote.id }));
      await this._appendRows(HOJAS_SHEETS.DISTRIBUCION, rows);
    } else if (lote.pagos_destino?.length) {
      const rows = lote.pagos_destino.map(p => distToRow({
        id: p.id || newId(),
        idLote: lote.id,
        beneficiario: p.beneficiario,
        concepto: p.concepto,
        valorCOP: p.monto,
        fechaPago: lote.fecha,
      }));
      await this._appendRows(HOJAS_SHEETS.DISTRIBUCION, rows);
    }

    this._invalidateLoteCache(lote.id);
  }

  async deleteLote(id: string): Promise<void> {
    // 1. Delete lote master row
    const lotes = await this._getRawLoteRows();
    const rowIndex = lotes.findIndex((r) => r[0] === id);
    if (rowIndex === -1) return; // already gone

    const sheetRow = rowIndex + 2;
    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.clear({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.LOTES, `A${sheetRow}:M${sheetRow}`),
      }),
    );

    // 2. Delete sub-rows
    await this._deleteSubRowsForLote(id);

    this._invalidateLoteCache(id);
  }

  // ── Standalone sub-table CRUD ─────────────────────────────────────────────

  async createAnimal(animal: AnimalLote): Promise<void> {
    await this._appendRow(HOJAS_SHEETS.ANIMALES, animalToRow(animal));
    cache.invalidate(`animales:${animal.idLote}`);
    cache.invalidatePattern(CACHE_KEYS.LOTES);
  }

  async createGasto(gasto: GastoLote): Promise<void> {
    await this._appendRow(HOJAS_SHEETS.GASTOS, gastoToRow(gasto));
    cache.invalidate(`gastos:${gasto.idLote}`);
    cache.invalidatePattern(CACHE_KEYS.LOTES);
  }

  async createDistribucion(dist: DistribucionDinero): Promise<void> {
    await this._appendRow(HOJAS_SHEETS.DISTRIBUCION, distToRow(dist));
    cache.invalidate(`distribucion:${dist.idLote}`);
    cache.invalidatePattern(CACHE_KEYS.LOTES);
  }

  async deleteGasto(idLote: string, gastoId: string): Promise<void> {
    await this._deleteSubRowById(HOJAS_SHEETS.GASTOS, gastoId);
    cache.invalidate(`gastos:${idLote}`);
    cache.invalidatePattern(CACHE_KEYS.LOTES);
  }

  async deleteDistribucion(idLote: string, distId: string): Promise<void> {
    await this._deleteSubRowById(HOJAS_SHEETS.DISTRIBUCION, distId);
    cache.invalidate(`distribucion:${idLote}`);
    cache.invalidatePattern(CACHE_KEYS.LOTES);
  }

  // ── KPIs ───────────────────────────────────────────────────────────────────

  async getKPIs(): Promise<KPIs> {
    const cached = cache.get<KPIs>(CACHE_KEYS.KPIS);
    if (cached) return cached;

    const lotes = await this.getLotes();

    const totalBrutoCOP = lotes.reduce((s, l) => s + (l.totalBrutoCOP ?? l.total_bruto ?? 0), 0);
    const totalGastosCOP = lotes.reduce((s, l) => s + (l.totalGastosCOP ?? l.total_gastos ?? 0), 0);
    const totalNetoCOP = totalBrutoCOP - totalGastosCOP;
    const totalCabezas = lotes.reduce((s, l) => s + (l.totalCabezas ?? 0), 0);
    const totalPesoKg = lotes.reduce((s, l) => s + (l.pesoTotalKg ?? 0), 0);

    // Ventas por mes
    const byMonth = new Map<string, { totalBruto: number; totalNeto: number; cabezas: number }>();
    for (const l of lotes) {
      const [year, month] = l.fecha.split('-');
      const key = `${year}-${month}`;
      const prev = byMonth.get(key) ?? { totalBruto: 0, totalNeto: 0, cabezas: 0 };
      byMonth.set(key, {
        totalBruto: prev.totalBruto + (l.totalBrutoCOP ?? l.total_bruto ?? 0),
        totalNeto: prev.totalNeto + (l.totalNetoCOP ?? l.total_neto ?? 0),
        cabezas: prev.cabezas + (l.totalCabezas ?? 0),
      });
    }

    const MESES_ES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    const ventasPorMes = Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => {
        const [yr, mo] = key.split('-');
        return {
          mes: MESES_ES[parseInt(mo, 10) - 1] ?? mo,
          año: parseInt(yr, 10),
          ...v,
        };
      });

    // Ventas por categoría (razonVenta)
    const byCategoria = new Map<string, { cabezas: number; totalCOP: number }>();
    for (const l of lotes) {
      const cat = l.razonVenta ?? l.razon_venta ?? 'Sin categoría';
      const prev = byCategoria.get(cat) ?? { cabezas: 0, totalCOP: 0 };
      byCategoria.set(cat, {
        cabezas: prev.cabezas + (l.totalCabezas ?? 0),
        totalCOP: prev.totalCOP + (l.totalBrutoCOP ?? l.total_bruto ?? 0),
      });
    }

    const ventasPorCategoria = Array.from(byCategoria.entries()).map(([categoria, v]) => ({
      categoria,
      ...v,
      porcentaje: totalBrutoCOP > 0 ? (v.totalCOP / totalBrutoCOP) * 100 : 0,
    }));

    const kpis: KPIs = {
      totalVentas: lotes.length,
      totalCabezas,
      totalPesoKg,
      totalBrutoCOP,
      totalGastosCOP,
      totalNetoCOP,
      promedioKg: totalCabezas > 0 ? totalPesoKg / totalCabezas : 0,
      precioPromedioKg: totalPesoKg > 0 ? totalBrutoCOP / totalPesoKg : 0,
      lotesRegistrados: lotes.length,
      ventasPorMes,
      ventasPorCategoria,
      distribucionGastos: [],
    };

    cache.set(CACHE_KEYS.KPIS, kpis, TTL_MS);
    return kpis;
  }

  // ── Read sub-tables ────────────────────────────────────────────────────────

  async getAnimalesByLote(idLote: string): Promise<AnimalLote[]> {
    const cacheKey = `animales:${idLote}`;
    const cached = cache.get<AnimalLote[]>(cacheKey);
    if (cached) return cached;

    const all = await this._getAllAnimales();
    const animales = all.filter(a => a.idLote === idLote);

    cache.set(cacheKey, animales, TTL_MS);
    return animales;
  }

  async getGastosByLote(idLote: string): Promise<GastoLote[]> {
    const cacheKey = `gastos:${idLote}`;
    const cached = cache.get<GastoLote[]>(cacheKey);
    if (cached) return cached;

    const all = await this._getAllGastos();
    const gastos = all.filter(g => g.idLote === idLote);

    cache.set(cacheKey, gastos, TTL_MS);
    return gastos;
  }

  async getDistribucionByLote(idLote: string): Promise<DistribucionDinero[]> {
    const cacheKey = `distribucion:${idLote}`;
    const cached = cache.get<DistribucionDinero[]>(cacheKey);
    if (cached) return cached;

    const all = await this._getAllDistribucion();
    const dist = all.filter(d => d.idLote === idLote);

    cache.set(cacheKey, dist, TTL_MS);
    return dist;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async _getRawLoteRows(): Promise<string[][]> {
    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.LOTES, `A2:M`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    return res.result.values ?? [];
  }

  private async _getAllAnimales(): Promise<AnimalLote[]> {
    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.ANIMALES, `A2:I`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    return (res.result.values ?? []).filter(r => r[0]).map(rowToAnimal);
  }

  private async _getAllGastos(): Promise<GastoLote[]> {
    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.GASTOS, `A2:E`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    return (res.result.values ?? []).filter(r => r[0]).map(rowToGasto);
  }

  private async _getAllDistribucion(): Promise<DistribucionDinero[]> {
    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(HOJAS_SHEETS.DISTRIBUCION, `A2:G`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    return (res.result.values ?? []).filter(r => r[0]).map(rowToDist);
  }

  /** Delete all sub-table rows for a given lote ID (animales, gastos, distribución). */
  private async _deleteSubRowsForLote(idLote: string): Promise<void> {
    const sheets = [
      { name: HOJAS_SHEETS.ANIMALES, cols: 'A:I' },
      { name: HOJAS_SHEETS.GASTOS, cols: 'A:E' },
      { name: HOJAS_SHEETS.DISTRIBUCION, cols: 'A:G' },
    ];

    for (const sheet of sheets) {
      const res = await withRetry(() =>
        gapi.client.sheets.spreadsheets.values.get({
          spreadsheetId: this.sid,
          range: rango(sheet.name, sheet.cols),
          valueRenderOption: 'UNFORMATTED_VALUE',
        }),
      );
      const rows = res.result.values ?? [];
      // Find rows where column B (index 1) matches idLote, starting from row 2 (index 1)
      for (let i = rows.length - 1; i >= 1; i--) {
        if (rows[i]?.[1] === idLote) {
          await withRetry(() =>
            gapi.client.sheets.spreadsheets.values.clear({
              spreadsheetId: this.sid,
              range: rango(sheet.name, `A${i + 1}:${sheet.cols.split(':')[1]}${i + 1}`),
            }),
          );
        }
      }
    }
  }

  /** Delete a single sub-table row by its ID (column A). */
  private async _deleteSubRowById(sheetName: string, rowId: string): Promise<void> {
    const colEnd = sheetName === HOJAS_SHEETS.ANIMALES ? 'I'
      : sheetName === HOJAS_SHEETS.GASTOS ? 'E' : 'G';

    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: rango(sheetName, `A:${colEnd}`),
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    const rows = res.result.values ?? [];
    for (let i = 1; i < rows.length; i++) {
      if (rows[i]?.[0] === rowId) {
        await withRetry(() =>
          gapi.client.sheets.spreadsheets.values.clear({
            spreadsheetId: this.sid,
            range: rango(sheetName, `A${i + 1}:${colEnd}${i + 1}`),
          }),
        );
        break;
      }
    }
  }

  /**
   * Append a single row to a sheet using the Sheets REST append endpoint.
   */
  private async _appendRow(sheetName: string, row: string[]): Promise<void> {
    const gapiAny = gapi as unknown as {
      client: {
        request: (opts: {
          path: string;
          method: string;
          params: Record<string, string>;
          body: unknown;
        }) => Promise<unknown>;
      };
    };

    await withRetry(() =>
      gapiAny.client.request({
        path: `https://sheets.googleapis.com/v4/spreadsheets/${this.sid}/values/${encodeURIComponent(rango(sheetName, 'A1'))}:append`,
        method: 'POST',
        params: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
        body: { values: [row] },
      }),
    );
  }

  /** Append multiple rows to a sheet in a single API call. */
  private async _appendRows(sheetName: string, rows: string[][]): Promise<void> {
    if (rows.length === 0) return;

    const gapiAny = gapi as unknown as {
      client: {
        request: (opts: {
          path: string;
          method: string;
          params: Record<string, string>;
          body: unknown;
        }) => Promise<unknown>;
      };
    };

    await withRetry(() =>
      gapiAny.client.request({
        path: `https://sheets.googleapis.com/v4/spreadsheets/${this.sid}/values/${encodeURIComponent(rango(sheetName, 'A1'))}:append`,
        method: 'POST',
        params: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
        body: { values: rows },
      }),
    );
  }

  private _invalidateLoteCache(id: string): void {
    cache.invalidatePattern(CACHE_KEYS.LOTES);
    cache.invalidate(CACHE_KEYS.LOTE(id));
    cache.invalidate(CACHE_KEYS.KPIS);
    cache.invalidate(`animales:${id}`);
    cache.invalidate(`gastos:${id}`);
    cache.invalidate(`distribucion:${id}`);
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

export const sheetsDB = new GoogleSheetsDB();
export { GoogleSheetsDB };
