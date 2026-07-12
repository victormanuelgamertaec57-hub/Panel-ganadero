import React, { useState, useCallback } from 'react';
import type { Lote, DistribucionDinero } from '../../types';
import { useApp } from '../../context';
import { sheetsDB } from '../../services/googleSheetsDB';
import { DESTINOS_DINERO } from '../../constants';
import { generateId, todayISO } from '../../utils/formatters';
import { formatearCOP } from '../../utils/calculations';
import { X, Plus, Trash2 } from 'lucide-react';

interface FormularioDistribucionProps {
  lote: Lote;
  onClose: () => void;
  onSaved: () => void;
}

interface DistForm {
  id: string;
  beneficiario: string;
  concepto: string;
  valorCOP: number;
  fechaPago: string;
  observaciones: string;
}

const emptyDist = (): DistForm => ({
  id: generateId(),
  beneficiario: '',
  concepto: DESTINOS_DINERO[0],
  valorCOP: 0,
  fechaPago: todayISO(),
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

export const FormularioDistribucion: React.FC<FormularioDistribucionProps> = ({ lote, onClose, onSaved }) => {
  const { addToast, isOffline } = useApp();
  const [items, setItems] = useState<DistForm[]>([emptyDist()]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const totalDistribucion = items.reduce((s, d) => s + d.valorCOP, 0);
  const netoLote = lote.totalNetoCOP ?? lote.total_neto ?? 0;

  const updateItem = useCallback((id: string, patch: Partial<DistForm>) => {
    setItems(prev => prev.map(d => d.id === id ? { ...d, ...patch } : d));
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems(prev => prev.filter(d => d.id !== id));
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    const valid = items.filter(d => d.beneficiario.trim() && d.valorCOP > 0);
    if (valid.length === 0) {
      setError('Agrega al menos una distribución con beneficiario y valor');
      return;
    }

    if (isOffline) {
      setError('No se pueden agregar distribuciones en modo offline');
      return;
    }

    setGuardando(true);
    setError('');

    try {
      for (const d of valid) {
        const dist: DistribucionDinero = {
          id: d.id,
          idLote: lote.id,
          beneficiario: d.beneficiario.trim(),
          concepto: d.concepto,
          valorCOP: d.valorCOP,
          fechaPago: d.fechaPago,
          observaciones: d.observaciones.trim() || undefined,
        };
        await sheetsDB.createDistribucion(dist);
      }
      addToast('success', `${valid.length} distribución(es) registrada(s) en Sheets ✓`);
      onSaved();
      onClose();
    } catch (err) {
      setError(`Error al guardar: ${String(err)}`);
    } finally {
      setGuardando(false);
    }
  }, [items, lote.id, isOffline, addToast, onSaved, onClose]);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '60px 16px', overflowY: 'auto',
    }}>
      <div className="card-glass" style={{ width: '100%', maxWidth: 600 }}>
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '18px 24px', borderBottom: '1px solid var(--color-border)',
        }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              Distribución de Dinero
            </h2>
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
              Lote: <strong style={{ color: 'var(--color-accent)' }}>{lote.nombreLote ?? lote.nombre_lote}</strong>
              {' · '}Neto: <strong style={{ color: 'var(--color-accent)' }}>{formatearCOP(netoLote)}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost" style={{ padding: '6px', borderRadius: 8 }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {items.map((dist, idx) => (
            <div key={dist.id} style={{
              padding: '12px 14px', borderRadius: 10,
              background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                  Pago {idx + 1}
                </span>
                <button
                  type="button" className="btn btn-ghost"
                  style={{ padding: '3px 5px', color: 'var(--color-danger-light)' }}
                  onClick={() => removeItem(dist.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 }}>
                <div>
                  <label style={lbl}>Beneficiario *</label>
                  <input
                    type="text" style={inp}
                    value={dist.beneficiario}
                    onChange={e => updateItem(dist.id, { beneficiario: e.target.value })}
                    placeholder="Nombre del beneficiario"
                  />
                </div>
                <div>
                  <label style={lbl}>Concepto</label>
                  <select
                    style={inp} value={dist.concepto}
                    onChange={e => updateItem(dist.id, { concepto: e.target.value })}
                  >
                    {DESTINOS_DINERO.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Valor (COP) *</label>
                  <input
                    type="number" min="0" step="any" style={inp}
                    value={dist.valorCOP || ''}
                    onChange={e => updateItem(dist.id, { valorCOP: Number(e.target.value) })}
                    placeholder="0"
                  />
                </div>
                <div>
                  <label style={lbl}>Fecha de pago</label>
                  <input
                    type="date" style={inp}
                    value={dist.fechaPago}
                    onChange={e => updateItem(dist.id, { fechaPago: e.target.value })}
                  />
                </div>
              </div>
            </div>
          ))}

          <button
            type="button" className="btn btn-ghost"
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', padding: '8px 14px', alignSelf: 'flex-start' }}
            onClick={() => setItems(prev => [...prev, emptyDist()])}
          >
            <Plus size={13} /> Agregar otro pago
          </button>

          {/* Total */}
          <div style={{
            padding: '10px 14px', borderRadius: 8,
            background: 'rgba(201,169,110,0.08)', border: '1px solid rgba(201,169,110,0.2)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Total distribuido</span>
            <span style={{
              fontSize: '0.95rem', fontWeight: 700,
              color: totalDistribucion > netoLote ? '#D4614A' : 'var(--color-accent)',
            }}>
              {formatearCOP(totalDistribucion)}
              {totalDistribucion > netoLote && (
                <span style={{ fontSize: '0.72rem', marginLeft: 6 }}>⚠ Excede el neto</span>
              )}
            </span>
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
              {guardando ? 'Guardando...' : 'Registrar distribución'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
