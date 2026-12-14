import type {
  VentaAnimal, ItemLote, GastoOperativo, PagoDestino, Lote,
  ResumenFinanciero, KPIs, FiltroLotes,
  VentaMensual, VentaCategoria, DistribucionGasto,
} from '../types';

// ─── Legacy helpers (used by existing components) ─────────────────────────────

export const calcValorItem = (item: Omit<ItemLote, 'id' | 'valor_total'>): number => {
  if (item.modalidad === 'por_kilo') {
    return Math.round((item.peso_total_kg ?? 0) * (item.precio_por_kg ?? 0));
  }
  return Math.round((item.precio_por_cabeza ?? 0) * item.cantidad);
};

export const calcValorTotal = (
  modalidad: 'por_kilo' | 'por_cabeza',
  peso_kg: number,
  precio_por_kg?: number,
  precio_por_cabeza?: number,
): number => {
  if (modalidad === 'por_kilo' && precio_por_kg) return Math.round(peso_kg * precio_por_kg);
  if (modalidad === 'por_cabeza' && precio_por_cabeza) return precio_por_cabeza;
  return 0;
};

export const calcLoteTotals = (
  items: ItemLote[],
  gastos: GastoOperativo[],
): { total_bruto: number; total_gastos: number; total_neto: number } => {
  const total_bruto = items.reduce((s, i) => s + i.valor_total, 0);
  const total_gastos = gastos.reduce((s, g) => s + g.monto, 0);
  return { total_bruto, total_gastos, total_neto: total_bruto - total_gastos };
};

export const calcTotalDistribuido = (pagos: PagoDestino[]): number =>
  pagos.reduce((s, p) => s + p.monto, 0);

export const calcSaldoLibre = (lote: Lote): number =>
  lote.total_neto - calcTotalDistribuido(lote.pagos_destino);

export const calcTotalCabezas = (lote: Lote): number =>
  (lote.items ?? []).reduce((s, i) => s + i.cantidad, 0) || lote.totalCabezas || 0;

export const filterByDateRange = (
  items: VentaAnimal[],
  from: string,
  to: string,
): VentaAnimal[] => items.filter(v => v.fecha >= from && v.fecha <= to);

export const filterLotesByDateRange = (
  lotes: Lote[],
  from: string,
  to: string,
): Lote[] => lotes.filter(l => l.fecha >= from && l.fecha <= to);

export const percentChange = (current: number, previous: number): number | null => {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
};

export const exportToCSV = (ventas: VentaAnimal[], filename = 'ventas_ganado.csv'): void => {
  const headers = [
    'ID', 'Fecha', 'Animal', 'Tipo', 'Peso (kg)', 'Modalidad',
    'Precio/kg', 'Precio/cabeza', 'Valor Total', 'Razón Venta',
    'Detalle Razón', 'Destino Dinero', 'Detalle Destino', 'Notas',
  ];
  const rows = ventas.map(v => [
    v.id, v.fecha, v.nombre_o_identificador, v.tipo_animal,
    v.peso_kg, v.modalidad_venta,
    v.precio_por_kg ?? '', v.precio_por_cabeza ?? '',
    v.valor_total, v.razon_venta,
    v.razon_detalle ?? '', v.destino_dinero,
    v.destino_detalle ?? '', v.notas ?? '',
  ]);
  const csv = [headers, ...rows]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

// ─── Formatting ───────────────────────────────────────────────────────────────

export const formatearCOP = (valor: number): string =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(valor);

export const formatearKg = (valor: number): string =>
  `${new Intl.NumberFormat('es-CO').format(valor)} kg`;

// ─── Analytics ────────────────────────────────────────────────────────────────

export const calcularVariacionPorcentual = (actual: number, anterior: number): number => {
  if (anterior === 0) return 0;
  return ((actual - anterior) / anterior) * 100;
};

export const calcularResumenLote = (lote: Lote): ResumenFinanciero => {
  const totalBruto = lote.totalBrutoCOP ?? lote.total_bruto ?? 0;
  const totalGastos = lote.totalGastosCOP ?? lote.total_gastos ?? 0;
  const totalNeto = lote.totalNetoCOP ?? lote.total_neto ?? 0;
  const totalDistribuido = lote.distribucion
    ? lote.distribucion.reduce((s, d) => s + d.valorCOP, 0)
    : calcTotalDistribuido(lote.pagos_destino);
  return {
    totalBruto,
    totalGastos,
    totalNeto,
    totalDistribuido,
    saldoPendiente: totalNeto - totalDistribuido,
  };
};

export const filtrarLotes = (lotes: Lote[], filtros: FiltroLotes): Lote[] =>
  lotes.filter(lote => {
    if (filtros.año !== undefined) {
      const año = parseInt(lote.fecha.split('-')[0] ?? '0', 10);
      if (año !== filtros.año) return false;
    }
    if (filtros.mes !== undefined) {
      const mes = parseInt(lote.fecha.split('-')[1] ?? '0', 10);
      if (mes !== filtros.mes) return false;
    }
    if (filtros.categoriaAnimal) {
      const enAnimales = lote.animales?.some(a => a.categoriaAnimal === filtros.categoriaAnimal);
      const enItems = lote.items.some(i => i.tipo_animal === filtros.categoriaAnimal);
      if (!enAnimales && !enItems) return false;
    }
    if (filtros.comprador) {
      if (!lote.comprador?.toLowerCase().includes(filtros.comprador.toLowerCase())) return false;
    }
    if (filtros.busqueda) {
      const q = filtros.busqueda.toLowerCase();
      const nombre = (lote.nombreLote ?? lote.nombre_lote ?? '').toLowerCase();
      if (!nombre.includes(q)) return false;
    }
    return true;
  });

const MESES_CORTOS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

export const calcularKPIs = (lotes: Lote[], filtros?: FiltroLotes): KPIs => {
  const filtrados = filtros ? filtrarLotes(lotes, filtros) : lotes;

  const totalBrutoCOP = filtrados.reduce((s, l) => s + (l.totalBrutoCOP ?? l.total_bruto ?? 0), 0);
  const totalGastosCOP = filtrados.reduce((s, l) => s + (l.totalGastosCOP ?? l.total_gastos ?? 0), 0);
  const totalNetoCOP = totalBrutoCOP - totalGastosCOP;
  const totalCabezas = filtrados.reduce(
    (s, l) => s + (l.totalCabezas ?? l.items.reduce((a, i) => a + i.cantidad, 0)), 0,
  );
  const totalPesoKg = filtrados.reduce((s, l) => s + (l.pesoTotalKg ?? 0), 0);

  const byMonth = new Map<string, { totalBruto: number; totalNeto: number; cabezas: number }>();
  for (const l of filtrados) {
    const parts = l.fecha.split('-');
    const key = `${parts[0]}-${parts[1]}`;
    const prev = byMonth.get(key) ?? { totalBruto: 0, totalNeto: 0, cabezas: 0 };
    byMonth.set(key, {
      totalBruto: prev.totalBruto + (l.totalBrutoCOP ?? l.total_bruto ?? 0),
      totalNeto: prev.totalNeto + (l.totalNetoCOP ?? l.total_neto ?? 0),
      cabezas: prev.cabezas + (l.totalCabezas ?? l.items.reduce((a, i) => a + i.cantidad, 0)),
    });
  }

  const ventasPorMes: VentaMensual[] = Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => {
      const parts = key.split('-');
      const moNum = parseInt(parts[1] ?? '1', 10);
      return {
        mes: MESES_CORTOS[moNum - 1] ?? parts[1] ?? '',
        año: parseInt(parts[0] ?? '2024', 10),
        totalBruto: v.totalBruto,
        totalNeto: v.totalNeto,
        cabezas: v.cabezas,
      };
    });

  const byCategoria = new Map<string, { cabezas: number; totalCOP: number }>();
  for (const l of filtrados) {
    const cat = l.razonVenta ?? l.razon_venta ?? 'Sin categoría';
    const prev = byCategoria.get(cat) ?? { cabezas: 0, totalCOP: 0 };
    byCategoria.set(cat, {
      cabezas: prev.cabezas + (l.totalCabezas ?? 0),
      totalCOP: prev.totalCOP + (l.totalBrutoCOP ?? l.total_bruto ?? 0),
    });
  }

  const ventasPorCategoria: VentaCategoria[] = Array.from(byCategoria.entries())
    .map(([categoria, v]) => ({
      categoria,
      cabezas: v.cabezas,
      totalCOP: v.totalCOP,
      porcentaje: totalBrutoCOP > 0 ? (v.totalCOP / totalBrutoCOP) * 100 : 0,
    }));

  const byGasto = new Map<string, number>();
  for (const l of filtrados) {
    const gastoItems: { concepto: string; valorCOP: number }[] = l.gastos
      ? l.gastos.map(g => ({ concepto: g.concepto, valorCOP: g.valorCOP }))
      : l.gastos_operativos.map(g => ({ concepto: g.descripcion, valorCOP: g.monto }));
    for (const g of gastoItems) {
      byGasto.set(g.concepto, (byGasto.get(g.concepto) ?? 0) + g.valorCOP);
    }
  }

  const distribucionGastos: DistribucionGasto[] = Array.from(byGasto.entries())
    .map(([concepto, totalCOP]) => ({
      concepto,
      totalCOP,
      porcentaje: totalGastosCOP > 0 ? (totalCOP / totalGastosCOP) * 100 : 0,
    }));

  return {
    totalVentas: filtrados.length,
    totalCabezas,
    totalPesoKg,
    totalBrutoCOP,
    totalGastosCOP,
    totalNetoCOP,
    promedioKg: totalCabezas > 0 ? totalPesoKg / totalCabezas : 0,
    precioPromedioKg: totalPesoKg > 0 ? totalBrutoCOP / totalPesoKg : 0,
    lotesRegistrados: filtrados.length,
    ventasPorMes,
    ventasPorCategoria,
    distribucionGastos,
  };
};
