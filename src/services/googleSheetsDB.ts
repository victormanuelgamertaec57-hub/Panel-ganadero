import { HOJAS_SHEETS, CACHE_TTL_MINUTOS, MAX_REINTENTOS_API } from '../constants';
import type { Lote, KPIs, AnimalLote, GastoLote, DistribucionDinero } from '../types';
import { cache } from './cache';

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
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delay = Math.pow(2, attempt) * 500; // 500ms, 1s, 2s
        await new Promise(res => setTimeout(res, delay));
      }
    }
  }
  throw lastError;
}

/** Generate a unique ID: timestamp + 4-char random hex. */
const newId = (): string =>
  `${Date.now()}-${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0')}`;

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

const rowToLote = (row: string[]): Lote => {
  const [
    id, fecha, nombreLote, comprador, razonVenta,
    totalCabezas, pesoTotalKg, totalBrutoCOP, totalGastosCOP,
    totalNetoCOP, observaciones, fechaRegistro, registradoPor,
  ] = row;

  return {
    id,
    fecha,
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

// ─── GoogleSheetsDB ───────────────────────────────────────────────────────────

class GoogleSheetsDB {
  private spreadsheetId: string | null = null;

  // ── Configuration ──────────────────────────────────────────────────────────

  setSpreadsheetId(id: string): void {
    this.spreadsheetId = id;
    cache.invalidateAll(); // new sheet → stale cache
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

      // Write headers
      await withRetry(() =>
        gapi.client.sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: this.sid,
          resource: {
            valueInputOption: 'RAW',
            data: toCreate.map((title) => ({
              range: `${title}!A1`,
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
        range: `${HOJAS_SHEETS.LOTES}!A2:M`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );

    const rows: string[][] = res.result.values ?? [];
    const lotes = rows.filter((r) => r[0]).map(rowToLote);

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

  async createLote(data: Omit<Lote, 'id'>): Promise<Lote> {
    const lote: Lote = { ...data, id: newId() } as Lote;

    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.LOTES}!A1`,
        valueInputOption: 'USER_ENTERED',
        resource: { values: [] }, // append via batchUpdate below
      }),
    );

    // Append row
    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: this.sid,
        resource: {
          valueInputOption: 'RAW',
          data: [
            {
              range: `${HOJAS_SHEETS.LOTES}!A${Date.now()}`, // placeholder; real append below
              values: [loteToRow(lote)],
            },
          ],
        },
      }),
    );

    // Use append endpoint via raw fetch (gapi doesn't expose append directly)
    await this._appendRow(HOJAS_SHEETS.LOTES, loteToRow(lote));

    cache.invalidatePattern(CACHE_KEYS.LOTES);
    return lote;
  }

  async updateLote(lote: Lote): Promise<void> {
    const lotes = await this.getLotes();
    const rowIndex = lotes.findIndex((l) => l.id === lote.id);
    if (rowIndex === -1) throw new Error(`Lote ${lote.id} no encontrado en Sheets`);

    const sheetRow = rowIndex + 2; // +1 header, +1 1-based
    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.LOTES}!A${sheetRow}:M${sheetRow}`,
        valueInputOption: 'RAW',
        resource: { values: [loteToRow(lote)] },
      }),
    );

    cache.invalidatePattern(CACHE_KEYS.LOTES);
    cache.invalidate(CACHE_KEYS.LOTE(lote.id));
  }

  async deleteLote(id: string): Promise<void> {
    const lotes = await this.getLotes();
    const rowIndex = lotes.findIndex((l) => l.id === id);
    if (rowIndex === -1) return; // already gone

    const sheetRow = rowIndex + 2;
    await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.clear({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.LOTES}!A${sheetRow}:M${sheetRow}`,
      }),
    );

    cache.invalidatePattern(CACHE_KEYS.LOTES);
    cache.invalidate(CACHE_KEYS.LOTE(id));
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

  // ── Animales por Lote ──────────────────────────────────────────────────────

  async getAnimalesByLote(idLote: string): Promise<AnimalLote[]> {
    const cacheKey = `animales:${idLote}`;
    const cached = cache.get<AnimalLote[]>(cacheKey);
    if (cached) return cached;

    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.ANIMALES}!A2:I`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );

    const rows: string[][] = res.result.values ?? [];
    const animales: AnimalLote[] = rows
      .filter((r) => r[1] === idLote)
      .map((r) => ({
        id: r[0],
        idLote: r[1],
        categoriaAnimal: r[2],
        cantidadCabezas: num(r[3]),
        pesoTotalKg: num(r[4]),
        modalidadPrecio: (r[5] as 'por_kg' | 'por_cabeza') ?? 'por_kg',
        precioPorKg: num(r[6]) || undefined,
        precioPorCabeza: num(r[7]) || undefined,
        subtotalCOP: num(r[8]),
      }));

    cache.set(cacheKey, animales, TTL_MS);
    return animales;
  }

  async getGastosByLote(idLote: string): Promise<GastoLote[]> {
    const cacheKey = `gastos:${idLote}`;
    const cached = cache.get<GastoLote[]>(cacheKey);
    if (cached) return cached;

    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.GASTOS}!A2:E`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );

    const rows: string[][] = res.result.values ?? [];
    const gastos: GastoLote[] = rows
      .filter((r) => r[1] === idLote)
      .map((r) => ({
        id: r[0],
        idLote: r[1],
        concepto: r[2],
        valorCOP: num(r[3]),
        observaciones: r[4],
      }));

    cache.set(cacheKey, gastos, TTL_MS);
    return gastos;
  }

  async getDistribucionByLote(idLote: string): Promise<DistribucionDinero[]> {
    const cacheKey = `distribucion:${idLote}`;
    const cached = cache.get<DistribucionDinero[]>(cacheKey);
    if (cached) return cached;

    const res = await withRetry(() =>
      gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: this.sid,
        range: `${HOJAS_SHEETS.DISTRIBUCION}!A2:G`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );

    const rows: string[][] = res.result.values ?? [];
    const dist: DistribucionDinero[] = rows
      .filter((r) => r[1] === idLote)
      .map((r) => ({
        id: r[0],
        idLote: r[1],
        beneficiario: r[2],
        concepto: r[3],
        valorCOP: num(r[4]),
        fechaPago: r[5],
        observaciones: r[6],
      }));

    cache.set(cacheKey, dist, TTL_MS);
    return dist;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  /**
   * Append a single row to a sheet using the Sheets REST append endpoint.
   * gapi.client.sheets doesn't expose append directly, so we call it via
   * gapi.client.request or a raw fetch with the stored access token.
   */
  private async _appendRow(sheetName: string, row: string[]): Promise<void> {
    // gapi.client exposes a generic request method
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
        path: `https://sheets.googleapis.com/v4/spreadsheets/${this.sid}/values/${encodeURIComponent(sheetName)}:append`,
        method: 'POST',
        params: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
        body: { values: [row] },
      }),
    );
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

export const sheetsDB = new GoogleSheetsDB();
export { GoogleSheetsDB };
