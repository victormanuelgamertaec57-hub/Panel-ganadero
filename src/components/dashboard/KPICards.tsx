import React from 'react';
import type { KPIs } from '../../types';
import { formatearCOP, formatearKg } from '../../utils/calculations';
import { DollarSign, TrendingUp, Beef, Scale, BarChart2, Package } from 'lucide-react';

interface KPICardsProps {
  kpis: KPIs;
  loading: boolean;
}

interface CardData {
  icon: React.ReactNode;
  label: string;
  value: string;
  accent?: boolean;
}

const KPICard: React.FC<CardData & { loading: boolean }> = ({ icon, label, value, accent, loading }) => (
  <div className="card-glass" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{
        width: 36, height: 36, borderRadius: 9, flexShrink: 0,
        background: accent ? 'rgba(201,169,110,0.15)' : 'var(--color-surface-2)',
        border: '1px solid',
        borderColor: accent ? 'rgba(201,169,110,0.3)' : 'var(--color-border)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: accent ? 'var(--color-accent)' : 'var(--color-text-secondary)',
      }}>
        {icon}
      </div>
    </div>
    <p style={{
      fontSize: '0.65rem', fontWeight: 700,
      textTransform: 'uppercase', letterSpacing: '0.07em',
      color: 'var(--color-text-muted)',
    }}>
      {label}
    </p>
    {loading ? (
      <div style={{
        height: 30, borderRadius: 6,
        background: 'rgba(255,255,255,0.06)',
      }} />
    ) : (
      <p className="tabular" style={{
        fontSize: '1.45rem', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1,
        color: accent ? 'var(--color-accent)' : 'var(--color-text-primary)',
      }}>
        {value}
      </p>
    )}
  </div>
);

export const KPICards: React.FC<KPICardsProps> = ({ kpis, loading }) => {
  const cards: CardData[] = [
    {
      icon: <DollarSign size={18} />,
      label: 'Total Bruto COP',
      value: formatearCOP(kpis.totalBrutoCOP),
      accent: true,
    },
    {
      icon: <TrendingUp size={18} />,
      label: 'Total Neto COP',
      value: formatearCOP(kpis.totalNetoCOP),
      accent: true,
    },
    {
      icon: <Beef size={18} />,
      label: 'Total Cabezas',
      value: kpis.totalCabezas.toLocaleString('es-CO'),
    },
    {
      icon: <Scale size={18} />,
      label: 'Total Kg',
      value: formatearKg(kpis.totalPesoKg),
    },
    {
      icon: <BarChart2 size={18} />,
      label: 'Precio Promedio/Kg',
      value: kpis.precioPromedioKg > 0 ? formatearCOP(Math.round(kpis.precioPromedioKg)) : '—',
    },
    {
      icon: <Package size={18} />,
      label: 'Número de Lotes',
      value: kpis.lotesRegistrados.toLocaleString('es-CO'),
    },
  ];

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
      gap: 14,
    }}>
      {cards.map(card => (
        <KPICard key={card.label} loading={loading} {...card} />
      ))}
    </div>
  );
};
