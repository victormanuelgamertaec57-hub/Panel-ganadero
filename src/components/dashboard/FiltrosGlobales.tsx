import React from 'react';
import type { FiltroLotes } from '../../types';
import { AÑOS_DISPONIBLES, MESES, CATEGORIAS_ANIMALES } from '../../constants';

interface FiltrosGlobalesProps {
  filtros: FiltroLotes;
  onChange: (f: FiltroLotes) => void;
}

const selectStyle: React.CSSProperties = {
  padding: '7px 28px 7px 10px',
  fontSize: '0.82rem',
  borderRadius: 8,
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-surface-2)',
  color: 'var(--color-text-primary)',
  fontFamily: 'inherit',
  cursor: 'pointer',
  appearance: 'none',
  WebkitAppearance: 'none',
  backgroundImage: "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%238B92B8' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e\")",
  backgroundPosition: 'right 8px center',
  backgroundRepeat: 'no-repeat',
  backgroundSize: '14px',
};

export const FiltrosGlobales: React.FC<FiltrosGlobalesProps> = ({ filtros, onChange }) => {
  const hayFiltros =
    filtros.año !== undefined || filtros.mes !== undefined || !!filtros.categoriaAnimal;

  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      {/* Año */}
      <select
        value={filtros.año ?? ''}
        onChange={e => onChange({ ...filtros, año: e.target.value ? Number(e.target.value) : undefined })}
        style={{ ...selectStyle, minWidth: 100 }}
      >
        <option value="">Todos los años</option>
        {AÑOS_DISPONIBLES.map(a => (
          <option key={a} value={a}>{a}</option>
        ))}
      </select>

      {/* Mes */}
      <select
        value={filtros.mes ?? ''}
        onChange={e => onChange({ ...filtros, mes: e.target.value ? Number(e.target.value) : undefined })}
        style={{ ...selectStyle, minWidth: 130 }}
      >
        <option value="">Todos los meses</option>
        {MESES.map((m, i) => (
          <option key={m} value={i + 1}>{m}</option>
        ))}
      </select>

      {/* Categoría */}
      <select
        value={filtros.categoriaAnimal ?? ''}
        onChange={e => onChange({ ...filtros, categoriaAnimal: e.target.value || undefined })}
        style={{ ...selectStyle, minWidth: 170 }}
      >
        <option value="">Todas las categorías</option>
        {CATEGORIAS_ANIMALES.map(c => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>

      {/* Limpiar */}
      {hayFiltros && (
        <button
          onClick={() => onChange({})}
          className="btn btn-ghost"
          style={{ fontSize: '0.78rem', padding: '7px 12px', color: 'var(--color-danger-light)' }}
        >
          Limpiar filtros
        </button>
      )}
    </div>
  );
};
