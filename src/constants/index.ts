export const CATEGORIAS_ANIMALES = ['Novillo Pesado','Novillo Caído','Novillo Levante','Hembra Buena','Hembra Regular','Hembra de Descarte','Macho Cebú','Hembra Brahman','Toro Reproductor'] as const

export const DESTINOS_DINERO = ['Pago de Deudas','Veterinario e Insumos','Pago a Mayordomos y Administradores de Finca','Reinversión en Ganado','Mantenimiento de Finca','Distribución entre Socios'] as const

export const RAZONES_VENTA = ['Venta comercial','Descarte por edad','Descarte por enfermedad','Necesidad de liquidez','Fin de ciclo productivo'] as const

export const HOJAS_SHEETS = {
  LOTES: 'Lotes',
  ANIMALES: 'Animales por Lote',
  GASTOS: 'Gastos por Lote',
  DISTRIBUCION: 'Distribución Dinero',
  CATEGORIAS: 'Categorías Animales',
  DESTINOS: 'Destinos Dinero'
} as const

export const AÑOS_DISPONIBLES = [2023, 2024, 2025, 2026] as const

export const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'] as const

export const CACHE_TTL_MINUTOS = 10
export const MAX_REINTENTOS_API = 3
export const SYNC_INTERVALO_MS = 50_000
export const REGISTROS_POR_PAGINA = 20
export const LOTE_IMPORTACION_SIZE = 10

// ─── UI Color maps ────────────────────────────────────────────────────────────
export const RAZON_COLORS: Record<string, { bg: string; text: string }> = {
  'Venta comercial':        { bg: '#2a2210', text: '#C9A96E' },
  'Descarte por edad':      { bg: '#0f1e35', text: '#60a5fa' },
  'Descarte por enfermedad':{ bg: '#2d1010', text: '#D4614A' },
  'Necesidad de liquidez':  { bg: '#2a1e08', text: '#E8A838' },
  'Fin de ciclo productivo':{ bg: '#1e1030', text: '#c084fc' },
  'Planificada':            { bg: '#2a2210', text: '#C9A96E' },
  'Enfermedad':             { bg: '#2d1010', text: '#D4614A' },
  'Remate':                 { bg: '#2a1e08', text: '#E8A838' },
  'Urgencia':               { bg: '#2d1010', text: '#f87171' },
}

export const TIPO_ANIMAL_COLORS: Record<string, { bg: string; text: string }> = {
  'Novillo':        { bg: '#0f2a1e', text: '#34d399' },
  'Novillo Pesado': { bg: '#0f2a1e', text: '#34d399' },
  'Vaca':           { bg: '#1e0f2a', text: '#c084fc' },
  'Toro':           { bg: '#2a1010', text: '#f87171' },
  'Ternero':        { bg: '#0f1e2a', text: '#60a5fa' },
  'Ternera':        { bg: '#0f1e2a', text: '#93c5fd' },
}

export const DESTINO_COLORS: Record<string, { bg: string; text: string }> = {
  'Reinversión ganado': { bg: '#0f2a1e', text: '#34d399' },
  'Gastos finca':       { bg: '#2a1e08', text: '#E8A838' },
  'Ahorro':             { bg: '#2a2210', text: '#C9A96E' },
  'Pago de Deudas':     { bg: '#2d1010', text: '#D4614A' },
}

export const CHART_COLORS = [
  '#C9A96E', '#E8A838', '#60a5fa', '#c084fc',
  '#34d399', '#f87171', '#fb923c', '#a78bfa',
]

export const TIPOS_ANIMAL = [
  'Novillo', 'Novillo Pesado', 'Novillo Caído', 'Novillo Levante',
  'Hembra Buena', 'Hembra Regular', 'Hembra de Descarte',
  'Macho Cebú', 'Hembra Brahman', 'Toro Reproductor',
  'Vaca', 'Toro', 'Ternero', 'Ternera',
] as const

// ─── Storage & Sheet keys ─────────────────────────────────────────────────────
export const STORAGE_KEYS = {
  VENTAS: 'ganapp_ventas',
  LOTES: 'ganapp_lotes',
  SHEETS_CONFIG: 'ganapp_sheets_config',
} as const

export const SHEET_NAMES = {
  VENTAS: 'Ventas',
  LOTES: 'Lotes',
  ANIMALES: 'Animales por Lote',
  ITEMS_LOTE: 'Items por Lote',
  GASTOS: 'Gastos por Lote',
  PAGOS: 'Pagos Destino',
  DISTRIBUCION: 'Distribución Dinero',
} as const
