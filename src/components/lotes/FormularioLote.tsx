import React, { useState, useCallback, useMemo } from 'react';
import type { Lote, AnimalLote, GastoLote, DistribucionDinero } from '../../types';
import { CATEGORIAS_ANIMALES, RAZONES_VENTA, DESTINOS_DINERO } from '../../constants';
import { sheetsDB } from '../../services/googleSheetsDB';
import { useApp } from '../../context';
import { generateId, todayISO } from '../../utils/formatters';
import { formatearCOP } from '../../utils/calculations';
import { Plus, Trash2, X } from 'lucide-react';

interface FormularioLoteProps {
  editingLote?: Lote | null;
  onClose: () => void;
}

interface AnimalForm {
  id: string;
  categoriaAnimal: string;
  cantidadCabezas: number;
  pesoTotalKg: number;
  modalidadPrecio: 'por_kg' | 'por_cabeza';
  precioPorKg: number;
  precioPorCabeza: number;
}

interface GastoForm {
  id: string;
  concepto: string;
  valorCOP: number;
}

interface DistribucionForm {
  id: string;
  beneficiario: string;
  concepto: string;
  valorCOP: number;
  fechaPago: string;
}

const calcSubtotal = (a: AnimalForm): number =>
  a.modalidadPrecio === 'por_kg'
    ? Math.round(a.pesoTotalKg * a.precioPorKg)
    : Math.round(a.cantidadCabezas * a.precioPorCabeza);

const emptyAnimal = (): AnimalForm => ({
  id: generateId(),
  categoriaAnimal: CATEGORIAS_ANIMALES[0],
  cantidadCabezas: 0,
  pesoTotalKg: 0,
  modalidadPrecio: 'por_kg',
  precioPorKg: 0,
  precioPorCabeza: 0,
});

const emptyGasto = (): GastoForm => ({ id: generateId(), concepto: '', valorCOP: 0 });

const emptyDistribucion = (): DistribucionForm => ({
  id: generateId(),
  beneficiario: '',
  concepto: DESTINOS_DINERO[0],
  valorCOP: 0,
  fechaPago: todayISO(),
});

const initAnimales = (lote?: Lote | null): AnimalForm[] => {
  if (!lote) return [emptyAnimal()];
  if (lote.animales?.length) {
    return lote.animales.map(a => ({
      id: a.id,
      categoriaAnimal: a.categoriaAnimal,
      cantidadCabezas: a.cantidadCabezas,
      pesoTotalKg: a.pesoTotalKg,
      modalidadPrecio: a.modalidadPrecio,
      precioPorKg: a.precioPorKg ?? 0,
      precioPorCabeza: a.precioPorCabeza ?? 0,
    }));
  }
  return lote.items.map(i => ({
    id: i.id,
    categoriaAnimal: i.tipo_animal,
    cantidadCabezas: i.cantidad,
    pesoTotalKg: i.peso_total_kg ?? 0,
    modalidadPrecio: (i.modalidad === 'por_kilo' ? 'por_kg' : 'por_cabeza') as 'por_kg' | 'por_cabeza',
    precioPorKg: i.precio_por_kg ?? 0,
    precioPorCabeza: i.precio_por_cabeza ?? 0,
  }));
};

const initGastos = (lote?: Lote | null): GastoForm[] => {
  if (!lote) return [];
  if (lote.gastos?.length) {
    return lote.gastos.map(g => ({ id: g.id, concepto: g.concepto, valorCOP: g.valorCOP }));
  }
  return lote.gastos_operativos.map(g => ({ id: g.id, concepto: g.descripcion, valorCOP: g.monto }));
};

const initDistribucion = (lote?: Lote | null): DistribucionForm[] => {
  if (!lote) return [];
  if (lote.distribucion?.length) {
    return lote.distribucion.map(d => ({
      id: d.id,
      beneficiario: d.beneficiario,
      concepto: d.concepto,
      valorCOP: d.valorCOP,
      fechaPago: d.fechaPago,
    }));
  }
  return lote.pagos_destino.map(p => ({
    id: p.id,
    beneficiario: p.beneficiario,
    concepto: p.concepto,
    valorCOP: p.monto,
    fechaPago: todayISO(),
  }));
};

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

const secTitle: React.CSSProperties = {
  fontSize: '0.73rem', fontWeight: 700, textTransform: 'uppercase',
  letterSpacing: '0.08em', color: 'var(--color-accent)',
  marginBottom: 12, paddingBottom: 6,
  borderBottom: '1px solid rgba(201,169,110,0.2)',
};

export const FormularioLote: React.FC<FormularioLoteProps> = ({ editingLote, onClose }) => {
  const { addLote, updateLote, addToast } = useApp();

  const [nombreLote, setNombreLote] = useState(
    editingLote?.nombreLote ?? editingLote?.nombre_lote ?? '',
  );
  const [comprador, setComprador] = useState(editingLote?.comprador ?? '');
  const [fecha, setFecha] = useState(editingLote?.fecha ?? todayISO());
  const [razonVenta, setRazonVenta] = useState(
    editingLote?.razonVenta ?? editingLote?.razon_venta ?? RAZONES_VENTA[0],
  );
  const [observaciones, setObservaciones] = useState(
    editingLote?.observaciones ?? editingLote?.notas ?? '',
  );

  const [animales, setAnimales] = useState<AnimalForm[]>(() => initAnimales(editingLote));
  const [gastos, setGastos] = useState<GastoForm[]>(() => initGastos(editingLote));
  const [distribucion, setDistribucion] = useState<DistribucionForm[]>(() => initDistribucion(editingLote));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const totales = useMemo(() => {
    const totalBruto = animales.reduce((s, a) => s + calcSubtotal(a), 0);
    const totalGastos = gastos.reduce((s, g) => s + g.valorCOP, 0);
    const totalNeto = totalBruto - totalGastos;
    const totalDistribuido = distribucion.reduce((s, d) => s + d.valorCOP, 0);
    return { totalBruto, totalGastos, totalNeto, totalDistribuido, saldoPendiente: totalNeto - totalDistribuido };
  }, [animales, gastos, distribucion]);

  const updateAnimal = useCallback((id: string, patch: Partial<AnimalForm>) => {
    setAnimales(prev => prev.map(a => a.id === id ? { ...a, ...patch } : a));
  }, []);

  const removeAnimal = useCallback((id: string) => {
    setAnimales(prev => prev.filter(a => a.id !== id));
  }, []);

  const updateGasto = useCallback((id: string, patch: Partial<GastoForm>) => {
    setGastos(prev => prev.map(g => g.id === id ? { ...g, ...patch } : g));
  }, []);

  const removeGasto = useCallback((id: string) => {
    setGastos(prev => prev.filter(g => g.id !== id));
  }, []);

  const updateDist = useCallback((id: string, patch: Partial<DistribucionForm>) => {
    setDistribucion(prev => prev.map(d => d.id === id ? { ...d, ...patch } : d));
  }, []);

  const removeDist = useCallback((id: string) => {
    setDistribucion(prev => prev.filter(d => d.id !== id));
  }, []);

  const buildLote = useCallback((): Omit<Lote, 'id'> => {
    const totalBrutoCOP = animales.reduce((s, a) => s + calcSubtotal(a), 0);
    const totalGastosCOP = gastos.reduce((s, g) => s + g.valorCOP, 0);
    const totalNetoCOP = totalBrutoCOP - totalGastosCOP;
    const totalCabezas = animales.reduce((s, a) => s + a.cantidadCabezas, 0);
    const pesoTotalKg = animales.reduce((s, a) => s + a.pesoTotalKg, 0);
    const totalDistribuido = distribucion.reduce((s, d) => s + d.valorCOP, 0);
    return {
      fecha,
      nombreLote,
      comprador: comprador.trim() || undefined,
      totalCabezas,
      pesoTotalKg,
      totalBrutoCOP,
      totalGastosCOP,
      totalNetoCOP,
      saldoSinDistribuirCOP: totalNetoCOP - totalDistribuido,
      razonVenta,
      observaciones: observaciones.trim() || undefined,
      fechaRegistro: todayISO(),
      animales: animales.map((a): AnimalLote => ({
        id: a.id, idLote: '',
        categoriaAnimal: a.categoriaAnimal,
        cantidadCabezas: a.cantidadCabezas,
        pesoTotalKg: a.pesoTotalKg,
        modalidadPrecio: a.modalidadPrecio,
        precioPorKg: a.precioPorKg,
        precioPorCabeza: a.precioPorCabeza,
        subtotalCOP: calcSubtotal(a),
      })),
      gastos: gastos.map((g): GastoLote => ({
        id: g.id, idLote: '', concepto: g.concepto, valorCOP: g.valorCOP,
      })),
      distribucion: distribucion.map((d): DistribucionDinero => ({
        id: d.id, idLote: '', beneficiario: d.beneficiario,
        concepto: d.concepto, valorCOP: d.valorCOP, fechaPago: d.fechaPago,
      })),
      nombre_lote: nombreLote,
      razon_venta: razonVenta,
      items: animales.map(a => ({
        id: a.id, codigo: '', descripcion: a.categoriaAnimal,
        tipo_animal: a.categoriaAnimal, cantidad: a.cantidadCabezas,
        modalidad: (a.modalidadPrecio === 'por_kg' ? 'por_kilo' : 'por_cabeza') as 'por_kilo' | 'por_cabeza',
        peso_total_kg: a.pesoTotalKg, precio_por_kg: a.precioPorKg,
        precio_por_cabeza: a.precioPorCabeza, valor_total: calcSubtotal(a),
      })),
      gastos_operativos: gastos.map(g => ({ id: g.id, descripcion: g.concepto, monto: g.valorCOP })),
      pagos_destino: distribucion.map(d => ({
        id: d.id, beneficiario: d.beneficiario, concepto: d.concepto, monto: d.valorCOP,
      })),
      total_bruto: totalBrutoCOP,
      total_gastos: totalGastosCOP,
      total_neto: totalNetoCOP,
    };
  }, [animales, gastos, distribucion, fecha, nombreLote, comprador, razonVenta, observaciones]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreLote.trim()) { setError('El nombre del lote es requerido'); return; }
    if (animales.length === 0) { setError('Agrega al menos un animal al lote'); return; }
    setGuardando(true);
    setError('');
    try {
      const data = buildLote();
      if (editingLote) {
        const updated: Lote = { ...data, id: editingLote.id };
        try { await sheetsDB.updateLote(updated); } catch { /* non-fatal: context always updates */ }
        updateLote(updated);
        addToast('success', 'Lote actualizado exitosamente');
      } else {
        try { await sheetsDB.createLote(data); } catch { /* non-fatal: context always updates */ }
        addLote(data);
        addToast('success', 'Lote registrado exitosamente');
      }
      onClose();
    } finally {
      setGuardando(false);
    }
  }, [buildLote, editingLote, updateLote, addLote, addToast, onClose, nombreLote, animales]);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '32px 16px', overflowY: 'auto',
    }}>
      <div className="card-glass" style={{ width: '100%', maxWidth: 800, marginBottom: 32 }}>
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '18px 24px', borderBottom: '1px solid var(--color-border)',
        }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            {editingLote ? 'Editar Lote' : 'Registrar Nuevo Lote'}
          </h2>
          <button
            type="button" onClick={onClose}
            className="btn btn-ghost"
            style={{ padding: '6px', borderRadius: 8, color: 'var(--color-text-muted)' }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 26 }}>

          {/* ─── Datos básicos ─────────────────────────────────────────── */}
          <section>
            <p style={secTitle}>Datos básicos</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={lbl}>Nombre del lote *</label>
                <input
                  type="text" required style={inp}
                  value={nombreLote}
                  onChange={e => setNombreLote(e.target.value)}
                  placeholder="Ej. Lote Hacienda El Paraíso"
                />
              </div>
              <div>
                <label style={lbl}>Comprador</label>
                <input
                  type="text" style={inp}
                  value={comprador}
                  onChange={e => setComprador(e.target.value)}
                  placeholder="Nombre del comprador"
                />
              </div>
              <div>
                <label style={lbl}>Fecha de venta</label>
                <input
                  type="date" required style={inp}
                  value={fecha}
                  onChange={e => setFecha(e.target.value)}
                />
              </div>
              <div>
                <label style={lbl}>Razón de venta</label>
                <select
                  style={inp} value={razonVenta}
                  onChange={e => setRazonVenta(e.target.value)}
                >
                  {RAZONES_VENTA.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <label style={lbl}>Observaciones</label>
              <textarea
                style={{ ...inp, resize: 'vertical', minHeight: 58 }}
                value={observaciones}
                onChange={e => setObservaciones(e.target.value)}
                placeholder="Notas adicionales..."
              />
            </div>
          </section>

          {/* ─── Animales ──────────────────────────────────────────────── */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <p style={{ ...secTitle, marginBottom: 0 }}>Animales del lote</p>
              <button
                type="button" className="btn btn-ghost"
                style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', padding: '6px 12px' }}
                onClick={() => setAnimales(prev => [...prev, emptyAnimal()])}
              >
                <Plus size={13} /> Agregar animal
              </button>
            </div>

            {animales.length === 0 && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem', textAlign: 'center', padding: '14px 0' }}>
                Agrega al menos un tipo de animal al lote.
              </p>
            )}

            {animales.map((animal, idx) => (
              <div key={animal.id} style={{
                padding: '12px 14px', borderRadius: 10, marginBottom: 10,
                background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                    Animal {idx + 1}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-accent)' }}>
                      {formatearCOP(calcSubtotal(animal))}
                    </span>
                    <button
                      type="button" className="btn btn-ghost"
                      style={{ padding: '3px 5px', borderRadius: 6, color: 'var(--color-danger-light)' }}
                      onClick={() => removeAnimal(animal.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, marginBottom: 10 }}>
                  <div>
                    <label style={lbl}>Categoría</label>
                    <select
                      style={inp} value={animal.categoriaAnimal}
                      onChange={e => updateAnimal(animal.id, { categoriaAnimal: e.target.value })}
                    >
                      {CATEGORIAS_ANIMALES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={lbl}>Cabezas</label>
                    <input
                      type="number" min="1" step="1" style={inp}
                      value={animal.cantidadCabezas || ''}
                      onChange={e => updateAnimal(animal.id, { cantidadCabezas: Number(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label style={lbl}>Peso total (kg)</label>
                    <input
                      type="number" min="0" step="any" style={inp}
                      value={animal.pesoTotalKg || ''}
                      onChange={e => updateAnimal(animal.id, { pesoTotalKg: Number(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={lbl}>Modalidad</label>
                    <select
                      style={inp} value={animal.modalidadPrecio}
                      onChange={e => updateAnimal(animal.id, { modalidadPrecio: e.target.value as 'por_kg' | 'por_cabeza' })}
                    >
                      <option value="por_kg">Por kg</option>
                      <option value="por_cabeza">Por cabeza</option>
                    </select>
                  </div>
                  {animal.modalidadPrecio === 'por_kg' ? (
                    <div>
                      <label style={lbl}>Precio/kg (COP)</label>
                      <input
                        type="number" min="0" step="any" style={inp}
                        value={animal.precioPorKg || ''}
                        onChange={e => updateAnimal(animal.id, { precioPorKg: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                  ) : (
                    <div>
                      <label style={lbl}>Precio/cabeza (COP)</label>
                      <input
                        type="number" min="0" step="any" style={inp}
                        value={animal.precioPorCabeza || ''}
                        onChange={e => updateAnimal(animal.id, { precioPorCabeza: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <div style={{
                      padding: '7px 10px', borderRadius: 8, width: '100%',
                      background: 'rgba(201,169,110,0.08)', border: '1px solid rgba(201,169,110,0.2)',
                      fontSize: '0.82rem', fontWeight: 700, color: 'var(--color-accent)',
                    }}>
                      {formatearCOP(calcSubtotal(animal))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </section>

          {/* ─── Gastos operativos ─────────────────────────────────────── */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <p style={{ ...secTitle, marginBottom: 0 }}>Gastos operativos</p>
              <button
                type="button" className="btn btn-ghost"
                style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', padding: '6px 12px' }}
                onClick={() => setGastos(prev => [...prev, emptyGasto()])}
              >
                <Plus size={13} /> Agregar gasto
              </button>
            </div>

            {gastos.length === 0 && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.78rem' }}>Sin gastos registrados.</p>
            )}

            {gastos.map(gasto => (
              <div key={gasto.id} style={{
                display: 'grid', gridTemplateColumns: '1fr auto auto',
                gap: 10, marginBottom: 8, alignItems: 'flex-end',
              }}>
                <div>
                  <label style={lbl}>Concepto</label>
                  <input
                    type="text" style={inp}
                    value={gasto.concepto}
                    onChange={e => updateGasto(gasto.id, { concepto: e.target.value })}
                    placeholder="Ej. Transporte, Veterinario..."
                    list={`gastos-datalist-${gasto.id}`}
                  />
                  <datalist id={`gastos-datalist-${gasto.id}`}>
                    {DESTINOS_DINERO.map(d => <option key={d} value={d} />)}
                  </datalist>
                </div>
                <div>
                  <label style={lbl}>Valor (COP)</label>
                  <input
                    type="number" min="0" step="any"
                    style={{ ...inp, width: 140 }}
                    value={gasto.valorCOP || ''}
                    onChange={e => updateGasto(gasto.id, { valorCOP: Number(e.target.value) })}
                    placeholder="0"
                  />
                </div>
                <button
                  type="button" className="btn btn-ghost"
                  style={{ padding: '7px 8px', borderRadius: 8, color: 'var(--color-danger-light)' }}
                  onClick={() => removeGasto(gasto.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </section>

          {/* ─── Distribución de dinero ────────────────────────────────── */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <p style={{ ...secTitle, marginBottom: 0 }}>Distribución de dinero</p>
              <button
                type="button" className="btn btn-ghost"
                style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', padding: '6px 12px' }}
                onClick={() => setDistribucion(prev => [...prev, emptyDistribucion()])}
              >
                <Plus size={13} /> Agregar distribución
              </button>
            </div>

            {distribucion.length === 0 && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.78rem' }}>Sin distribución registrada.</p>
            )}

            {distribucion.map(dist => (
              <div key={dist.id} style={{
                padding: '12px 14px', borderRadius: 10, marginBottom: 8,
                background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
              }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 }}>
                  <div>
                    <label style={lbl}>Beneficiario</label>
                    <input
                      type="text" style={inp}
                      value={dist.beneficiario}
                      onChange={e => updateDist(dist.id, { beneficiario: e.target.value })}
                      placeholder="Nombre del beneficiario"
                    />
                  </div>
                  <div>
                    <label style={lbl}>Concepto</label>
                    <select
                      style={inp} value={dist.concepto}
                      onChange={e => updateDist(dist.id, { concepto: e.target.value })}
                    >
                      {DESTINOS_DINERO.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={lbl}>Valor (COP)</label>
                    <input
                      type="number" min="0" step="any" style={inp}
                      value={dist.valorCOP || ''}
                      onChange={e => updateDist(dist.id, { valorCOP: Number(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label style={lbl}>Fecha de pago</label>
                    <input
                      type="date" style={inp}
                      value={dist.fechaPago}
                      onChange={e => updateDist(dist.id, { fechaPago: e.target.value })}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button" className="btn btn-ghost"
                    style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', color: 'var(--color-danger-light)', padding: '4px 8px' }}
                    onClick={() => removeDist(dist.id)}
                  >
                    <Trash2 size={12} /> Eliminar
                  </button>
                </div>
              </div>
            ))}
          </section>

          {/* ─── Resumen financiero ────────────────────────────────────── */}
          <div style={{
            padding: '14px 16px', borderRadius: 10,
            background: 'rgba(201,169,110,0.06)', border: '1px solid rgba(201,169,110,0.15)',
          }}>
            <p style={{ ...secTitle, marginBottom: 12 }}>Resumen financiero</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 14 }}>
              {(
                [
                  { label: 'Total Bruto', value: totales.totalBruto, accent: true },
                  { label: 'Total Gastos', value: totales.totalGastos, danger: true },
                  { label: 'Total Neto', value: totales.totalNeto, accent: true },
                  { label: 'Distribuido', value: totales.totalDistribuido, accent: false },
                  { label: 'Saldo Pendiente', value: totales.saldoPendiente, warn: totales.saldoPendiente < 0 },
                ] as { label: string; value: number; accent?: boolean; danger?: boolean; warn?: boolean }[]
              ).map(item => (
                <div key={item.label}>
                  <p style={{ ...lbl, marginBottom: 2 }}>{item.label}</p>
                  <p className="tabular" style={{
                    fontSize: '0.92rem', fontWeight: 700, margin: 0,
                    color: item.warn ? 'var(--color-danger-light)'
                      : item.danger ? '#f87171'
                      : item.accent ? 'var(--color-accent)'
                      : 'var(--color-text-primary)',
                  }}>
                    {formatearCOP(item.value)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* ─── Error ─────────────────────────────────────────────────── */}
          {error && (
            <p style={{
              padding: '8px 12px', borderRadius: 8, margin: 0,
              background: 'rgba(212,97,74,0.12)', border: '1px solid rgba(212,97,74,0.3)',
              color: 'var(--color-danger-light)', fontSize: '0.82rem',
            }}>
              {error}
            </p>
          )}

          {/* ─── Acciones ──────────────────────────────────────────────── */}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 4 }}>
            <button
              type="button" onClick={onClose}
              className="btn btn-ghost"
              style={{ padding: '9px 18px' }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={guardando}
              style={{ padding: '9px 22px', opacity: guardando ? 0.7 : 1 }}
            >
              {guardando ? 'Guardando...' : editingLote ? 'Actualizar lote' : 'Registrar lote'}
            </button>
          </div>

        </form>
      </div>
    </div>
  );
};
