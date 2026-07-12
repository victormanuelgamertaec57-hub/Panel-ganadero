import React, { useState, useCallback } from 'react';
import type { Lote, GastoLote } from '../../types';
import { useApp } from '../../context';
import { sheetsDB } from '../../services/googleSheetsDB';
import { generateId } from '../../utils/formatters';
import { formatearCOP } from '../../utils/calculations';
import { X, Plus, Trash2 } from 'lucide-react';

interface FormularioGastoProps {
  lote: Lote;
  onClose: () => void;
  onSaved: () => void;
}

interface GastoForm {
  id: string;
  concepto: string;
  valorCOP: number;
  observaciones: string;
}

const emptyGasto = (): GastoForm => ({
  id: generateId(),
  concepto: '',
  valorCOP: 0,
  observaciones: '',
});

const inp: React.CSSProperties = {
  padding: '7px 10px', fontSize: '0.82rem', borderRadius: 8,
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-surface-2)', color: 'var(--color-text-primary)',
  fontFamily: 'inherit', width: '100%',
};

const lbl: React.CSSProperties = {
  fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase',
  letterSpacing: '0.06em', color: 'var(--color-text-muted)',
  display: 'block', marginBottom: 3,
};

export const FormularioGasto: React.FC<FormularioGastoProps> = ({ lote, onClose, onSaved }) => {
  const { addToast, isOffline } = useApp();
  const [gastos, setGastos] = useState<GastoForm[]>([emptyGasto()]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const totalGastos = gastos.reduce((s, g) => s + g.valorCOP, 0);

  const updateGasto = useCallback((id: string, patch: Partial<GastoForm>) => {
    setGastos(prev => prev.map(g => g.id === id ? { ...g, ...patch } : g));
  }, []);

  const removeGasto = useCallback((id: string) => {
    setGastos(prev => prev.filter(g => g.id !== id));
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    const validGastos = gastos.filter(g => g.concepto.trim() && g.valorCOP > 0);
    if (validGastos.length === 0) {
      setError('Agrega al menos un gasto con concepto y valor');
      return;
    }

    if (isOffline) {
      setError('No se pueden agregar gastos en modo offline');
      return;
    }

    setGuardando(true);
    setError('');

    try {
      for (const g of validGastos) {
        const gasto: GastoLote = {
          id: g.id,
          idLote: lote.id,
          concepto: g.concepto.trim(),
          valorCOP: g.valorCOP,
          observaciones: g.observaciones.trim() || undefined,
        };
        await sheetsDB.createGasto(gasto);
      }
      addToast('success', `${validGastos.length} gasto(s) registrado(s) en Sheets ✓`);
      onSaved();
      onClose();
    } catch (err) {
      setError(`Error al guardar: ${String(err)}`);
    } finally {
      setGuardando(false);
    }
  }, [gastos, lote.id, isOffline, addToast, onSaved, onClose]);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '60px 16px', overflowY: 'auto',
    }}>
      <div className="card-glass" style={{ width: '100%', maxWidth: 560 }}>
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '18px 24px', borderBottom: '1px solid var(--color-border)',
        }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              Agregar Gastos
            </h2>
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
              Lote: <strong style={{ color: 'var(--color-accent)' }}>{lote.nombreLote ?? lote.nombre_lote}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost" style={{ padding: '6px', borderRadius: 8 }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {gastos.map((gasto, idx) => (
            <div key={gasto.id} style={{
              padding: '12px 14px', borderRadius: 10,
              background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                  Gasto {idx + 1}
                </span>
                <button
                  type="button" className="btn btn-ghost"
                  style={{ padding: '3px 5px', color: 'var(--color-danger-light)' }}
                  onClick={() => removeGasto(gasto.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, marginBottom: 8 }}>
                <div>
                  <label style={lbl}>Concepto *</label>
                  <input
                    type="text" style={inp}
                    value={gasto.concepto}
                    onChange={e => updateGasto(gasto.id, { concepto: e.target.value })}
                    placeholder="Ej. Transporte, Veterinario..."
                  />
                </div>
                <div>
                  <label style={lbl}>Valor (COP) *</label>
                  <input
                    type="number" min="0" step="any"
                    style={{ ...inp, width: 140 }}
                    value={gasto.valorCOP || ''}
                    onChange={e => updateGasto(gasto.id, { valorCOP: Number(e.target.value) })}
                    placeholder="0"
                  />
                </div>
              </div>

              <div>
                <label style={lbl}>Observaciones</label>
                <input
                  type="text" style={inp}
                  value={gasto.observaciones}
                  onChange={e => updateGasto(gasto.id, { observaciones: e.target.value })}
                  placeholder="Opcional..."
                />
              </div>
            </div>
          ))}

          <button
            type="button" className="btn btn-ghost"
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', padding: '8px 14px', alignSelf: 'flex-start' }}
            onClick={() => setGastos(prev => [...prev, emptyGasto()])}
          >
            <Plus size={13} /> Agregar otro gasto
          </button>

          {/* Total */}
          <div style={{
            padding: '10px 14px', borderRadius: 8,
            background: 'rgba(212,97,74,0.08)', border: '1px solid rgba(212,97,74,0.2)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Total gastos</span>
            <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#D4614A' }}>{formatearCOP(totalGastos)}</span>
          </div>

          {error && (
            <p style={{
              padding: '8px 12px', borderRadius: 8, margin: 0,
              background: 'rgba(212,97,74,0.12)', border: '1px solid rgba(212,97,74,0.3)',
              color: 'var(--color-danger-light)', fontSize: '0.82rem',
            }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 4 }}>
            <button type="button" onClick={onClose} className="btn btn-ghost" style={{ padding: '9px 18px' }}>
              Cancelar
            </button>
            <button
              type="submit" className="btn btn-primary"
              disabled={guardando}
              style={{ padding: '9px 22px', opacity: guardando ? 0.7 : 1 }}
            >
              {guardando ? 'Guardando...' : 'Registrar gastos'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
