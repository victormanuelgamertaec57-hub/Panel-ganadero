import React from 'react';
import { DollarSign, Beef, Scale, Trophy, Wallet } from 'lucide-react';
import type { Lote } from '../../types';
import { KPICard } from './KPICard';
import { useApp } from '../../context';
import { formatCOP } from '../../utils/formatters';
import { filterByDateRange, filterLotesByDateRange, percentChange } from '../../utils/calculations';
import { getMonthKey } from '../../utils/formatters';

const getPreviousPeriod = (from: string, to: string) => {
  const fromDate = new Date(from + 'T12:00:00');
  const toDate   = new Date(to + 'T12:00:00');
  const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / 86400000) + 1;
  const prevTo   = new Date(fromDate); prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);   prevFrom.setDate(prevFrom.getDate() - diffDays + 1);
  return { from: prevFrom.toISOString().split('T')[0], to: prevTo.toISOString().split('T')[0] };
};

// Cabezas y kilos: usa el total del lote; si no lo trae (lotes guardados con el formato anterior), súmalos de sus animales
const cabezasDe = (l: Lote): number =>
  l.totalCabezas || (l.animales ?? []).reduce((s, a) => s + a.cantidadCabezas, 0) || (l.items ?? []).reduce((s, i) => s + i.cantidad, 0);

const sumaLotes = (ls: Lote[]) => ({
  bruto:  ls.reduce((s, l) => s + (l.totalBrutoCOP ?? l.total_bruto ?? 0), 0),
  neto:   ls.reduce((s, l) => s + (l.totalNetoCOP ?? l.total_neto ?? 0), 0),
  cabezas: ls.reduce((s, l) => s + cabezasDe(l), 0),
  kg:     ls.reduce((s, l) => s + (l.pesoTotalKg ?? 0), 0),
});

export const KPIRow: React.FC = () => {
  const { ventas, filteredVentas, lotes, filteredLotes, dateRange } = useApp();

  const prev       = getPreviousPeriod(dateRange.from, dateRange.to);
  const prevVentas = filterByDateRange(ventas, prev.from, prev.to);
  const prevLotes  = filterLotesByDateRange(lotes, prev.from, prev.to);

  // Total vendido = lotes (bruto) + ventas individuales
  const L = sumaLotes(filteredLotes);
  const totalActual   = L.bruto + filteredVentas.reduce((s, v) => s + v.valor_total, 0);
  const totalAnterior = sumaLotes(prevLotes).bruto + prevVentas.reduce((s, v) => s + v.valor_total, 0);
  const pctTotal      = percentChange(totalActual, totalAnterior);

  const countActual = L.cabezas + filteredVentas.length;
  const subAnimales = [
    filteredLotes.length > 0 ? `${filteredLotes.length} lote${filteredLotes.length !== 1 ? 's' : ''}` : '',
    filteredVentas.length > 0 ? `${filteredVentas.length} individual${filteredVentas.length !== 1 ? 'es' : ''}` : '',
  ].filter(Boolean).join(' · ') || 'Sin ventas en el período';

  // Precio por kilo: lotes con peso (promedio ponderado) + ventas individuales por kilo
  const porKilo = filteredVentas.filter(v => v.modalidad_venta === 'por_kilo' && v.precio_por_kg);
  const kgDe = (l: Lote): number =>
    l.pesoTotalKg || (l.animales ?? []).reduce((s, a) => s + a.pesoTotalKg, 0) || (l.items ?? []).reduce((s, i) => s + (i.peso_total_kg ?? 0), 0);
  const lotesConKg = filteredLotes.filter(l => kgDe(l) > 0);
  const kgLotes = lotesConKg.reduce((s, l) => s + kgDe(l), 0);
  const brutoLotesKg = lotesConKg.reduce((s, l) => s + (l.totalBrutoCOP ?? l.total_bruto ?? 0), 0);
  const avgKg = kgLotes > 0 ? brutoLotesKg / kgLotes
    : porKilo.length > 0 ? porKilo.reduce((s, v) => s + (v.precio_por_kg ?? 0), 0) / porKilo.length : 0;

  const netoPromLote = filteredLotes.length > 0 ? L.neto / filteredLotes.length : 0;
  const mejorLote = filteredLotes.reduce<Lote | null>(
    (top, l) => (!top || (l.totalNetoCOP ?? l.total_neto ?? 0) > (top.totalNetoCOP ?? top.total_neto ?? 0) ? l : top), null);

  // Sparkline: monthly totals last 6 months
  const monthlyTotals = React.useMemo(() => {
    const map: Record<string, number> = {};
    ventas.forEach(v => { const k = getMonthKey(v.fecha); map[k] = (map[k] ?? 0) + v.valor_total; });
    lotes.forEach(l => { const k = getMonthKey(l.fecha); map[k] = (map[k] ?? 0) + (l.totalBrutoCOP ?? l.total_bruto ?? 0); });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([, v]) => v);
  }, [ventas, lotes]);

  return (
    <div className="kpi-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 16 }}>
      <KPICard
        icon={<DollarSign size={20} />}
        bgIcon={<DollarSign size={20} />}
        label="Total vendido (bruto)"
        value={formatCOP(totalActual)}
        subtext={pctTotal !== null
          ? `${pctTotal >= 0 ? '+' : ''}${pctTotal.toFixed(1)}% vs período anterior`
          : 'Sin datos del período anterior'}
        trend={pctTotal === null ? 'neutral' : pctTotal >= 0 ? 'up' : 'down'}
        accent
        sparkline={monthlyTotals}
      />
      <KPICard
        icon={<Beef size={20} />}
        bgIcon={<Beef size={20} />}
        label="Animales vendidos"
        value={countActual.toLocaleString('es-CO')}
        subtext={subAnimales}
      />
      <KPICard
        icon={<Scale size={20} />}
        bgIcon={<Scale size={20} />}
        label="Precio prom. / kg"
        value={avgKg > 0 ? formatCOP(Math.round(avgKg)) : '—'}
        subtext={kgLotes > 0
          ? `Promedio de ${filteredLotes.length} lote${filteredLotes.length !== 1 ? 's' : ''} · ${Math.round(kgLotes).toLocaleString('es-CO')} kg`
          : `Basado en ${porKilo.length} venta${porKilo.length !== 1 ? 's' : ''} por kilo`}
      />
      <KPICard
        icon={<Wallet size={20} />}
        bgIcon={<Wallet size={20} />}
        label="Neto promedio por lote"
        value={filteredLotes.length > 0 ? formatCOP(Math.round(netoPromLote)) : '—'}
        subtext={filteredLotes.length > 0
          ? `Neto total ${formatCOP(L.neto)} (después de gastos)`
          : 'Sin lotes en el período'}
      />
      <KPICard
        icon={<Trophy size={20} />}
        bgIcon={<Trophy size={20} />}
        label="Mejor lote"
        value={mejorLote ? formatCOP(mejorLote.totalNetoCOP ?? mejorLote.total_neto ?? 0) : '—'}
        subtext={mejorLote
          ? `${mejorLote.nombreLote || mejorLote.nombre_lote} · ${mejorLote.fecha}`
          : 'Sin lotes en el período'}
      />
    </div>
  );
};
