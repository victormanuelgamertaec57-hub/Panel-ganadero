export interface Lote {
  id: string
  fecha: string
  nombreLote: string
  comprador: string
  totalCabezas: number
  pesoTotalKg: number
  totalBrutoCOP: number
  totalGastosCOP: number
  totalNetoCOP: number
  saldoSinDistribuirCOP: number
  razonVenta: string
  observaciones?: string
  fechaRegistro: string
  registradoPor: string
  animales: AnimalLote[]
  gastos: GastoLote[]
  distribucion: DistribucionDinero[]
}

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
