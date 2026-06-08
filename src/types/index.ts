// ─── Tab & Date types ─────────────────────────────────────────────────────────
export type TabId = 'dashboard' | 'lotes' | 'registros' | 'reportes' | 'configuracion' | 'importar'
export type DateRangePreset = 'today' | 'week' | 'month' | 'year' | 'custom'

export interface DateRange {
  preset: DateRangePreset
  from: string
  to: string
}

// ─── Toast & Sync ─────────────────────────────────────────────────────────────
export interface Toast {
  id: string
  type: 'success' | 'error' | 'warning' | 'info'
  message: string
  duration?: number
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'pending' | 'error'
  lastSync?: string
  error?: string
  pendingItems?: number
}

// ─── VentaAnimal (individual sales — snake_case legacy model) ─────────────────
export interface VentaAnimal {
  id: string
  fecha: string
  nombre_o_identificador: string
  tipo_animal: string
  peso_kg: number
  modalidad_venta: 'por_kilo' | 'por_cabeza'
  precio_por_kg?: number
  precio_por_cabeza?: number
  valor_total: number
  razon_venta: string
  razon_detalle?: string
  destino_dinero: string
  destino_detalle?: string
  notas?: string
}

// ─── Lote sub-types (new camelCase model) ─────────────────────────────────────
export interface ItemLote {
  id: string
  codigo: string
  descripcion: string
  tipo_animal: string
  cantidad: number
  modalidad: 'por_kilo' | 'por_cabeza'
  peso_total_kg?: number
  precio_por_kg?: number
  precio_por_cabeza?: number
  valor_total: number
}

export interface GastoOperativo {
  id: string
  descripcion: string
  monto: number
}

export interface PagoDestino {
  id: string
  beneficiario: string
  concepto: string
  monto: number
}

export type RazonVenta = string
export type TipoAnimal = string

// ─── Lote (batch sale — camelCase new model) ──────────────────────────────────
export interface Lote {
  id: string
  fecha: string
  nombreLote: string
  comprador?: string
  totalCabezas?: number
  pesoTotalKg?: number
  totalBrutoCOP?: number
  totalGastosCOP?: number
  totalNetoCOP?: number
  saldoSinDistribuirCOP?: number
  razonVenta: string
  observaciones?: string
  fechaRegistro?: string
  registradoPor?: string
  animales?: AnimalLote[]
  gastos?: GastoLote[]
  distribucion?: DistribucionDinero[]
  // Legacy component fields (mapped to camelCase equivalents)
  nombre_lote: string
  razon_venta: string
  descripcion?: string
  notas?: string
  items: ItemLote[]
  gastos_operativos: GastoOperativo[]
  pagos_destino: PagoDestino[]
  total_bruto: number
  total_gastos: number
  total_neto: number
}

// ─── AnimalLote ───────────────────────────────────────────────────────────────
export interface AnimalLote {
  id: string
  idLote: string
  categoriaAnimal: string
  cantidadCabezas: number
  pesoTotalKg: number
  modalidadPrecio: 'por_kg' | 'por_cabeza'
  precioPorKg?: number
  precioPorCabeza?: number
  subtotalCOP: number
}

export interface GastoLote {
  id: string
  idLote: string
  concepto: string
  valorCOP: number
  observaciones?: string
}

export interface DistribucionDinero {
  id: string
  idLote: string
  beneficiario: string
  concepto: string
  valorCOP: number
  fechaPago: string
  observaciones?: string
}

// ─── KPIs & Analytics ─────────────────────────────────────────────────────────
export interface KPIs {
  totalVentas: number
  totalCabezas: number
  totalPesoKg: number
  totalBrutoCOP: number
  totalGastosCOP: number
  totalNetoCOP: number
  promedioKg: number
  precioPromedioKg: number
  lotesRegistrados: number
  ventasPorMes: VentaMensual[]
  ventasPorCategoria: VentaCategoria[]
  distribucionGastos: DistribucionGasto[]
}

export interface VentaMensual {
  mes: string
  año: number
  totalBruto: number
  totalNeto: number
  cabezas: number
}

export interface VentaCategoria {
  categoria: string
  cabezas: number
  totalCOP: number
  porcentaje: number
}

export interface DistribucionGasto {
  concepto: string
  totalCOP: number
  porcentaje: number
}

export interface FiltroLotes {
  año?: number
  mes?: number
  categoriaAnimal?: string
  comprador?: string
  busqueda?: string
}

export interface ResultadoImportacion {
  exitosos: number
  errores: number
  detalleErrores: string[]
}

export interface ValidationResult {
  valido: boolean
  errores: string[]
}

export interface ResumenFinanciero {
  totalBruto: number
  totalGastos: number
  totalNeto: number
  totalDistribuido: number
  saldoPendiente: number
}

// ─── Google Sheets ────────────────────────────────────────────────────────────
export interface GoogleSheetsConfig {
  spreadsheetId: string
  connected: boolean
  sheetName?: string
  spreadsheetName?: string
  lastSync?: string
  accessToken?: string
  tokenExpiry?: number
}

// ─── VentaTable types ─────────────────────────────────────────────────────────
export type SortField = keyof VentaAnimal
export type SortDirection = 'asc' | 'desc'

export interface TableFilters {
  search: string
  tipo_animal: string
  razon_venta: string
  destino_dinero: string
}

export type DestinoDinero = string

// ─── Excel Import types ───────────────────────────────────────────────────────
export interface RawAnimal {
  categoriaAnimal: string
  cantidadCabezas: number | 'PENDIENTE'
  pesoTotalKg: number | 'PENDIENTE'
  modalidadPrecio: 'por_kg' | 'por_cabeza'
  precioPorKg?: number | 'PENDIENTE'
  precioPorCabeza?: number | 'PENDIENTE'
  subtotalCOP: number | 'PENDIENTE'
  _filaExcel?: number
}

export interface RawGasto {
  concepto: string
  valorCOP: number | 'PENDIENTE'
  observaciones?: string
  _filaExcel?: number
}

export interface RawDistribucion {
  beneficiario: string
  concepto: string
  valorCOP: number | 'PENDIENTE'
  fechaPago: string
  observaciones?: string
  _filaExcel?: number
}

export interface RawLote {
  fecha: string
  nombreLote: string
  comprador?: string
  razonVenta: string
  observaciones?: string
  animales: RawAnimal[]
  gastos: RawGasto[]
  distribucion: RawDistribucion[]
  _filaExcel?: number
  _advertencias?: string[]
}

export interface DatosImportacion {
  lotes: RawLote[]
  hojaVentas: string
  hojaGastos: string
  hojaDistribucion: string
  totalFilas: number
  advertencias: string[]
}

export interface ErrorImportacion {
  fila: number
  campo: string
  mensaje: string
  valorOriginal: string
}

export interface ValidationResult {
  valido: boolean
  errores: string[]
  advertencias: string[]
  erroresDetallados: ErrorImportacion[]
}
