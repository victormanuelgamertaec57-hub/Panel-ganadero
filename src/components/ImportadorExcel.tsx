/**
 * ImportadorExcel.tsx — Importador masivo de Excel para GenApp
 * Drag-and-drop, preview, validación, importación en lotes de 10, reporte de errores.
 */

import React, { useState, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '../context';
import {
  parsearExcelGanapp,
  validarDatosImportacion,
  generarReporteErrores,
} from '../utils/excelParser';
import { generateId } from '../utils/formatters';
import type {
  DatosImportacion,
  ValidationResult,
  RawLote,
  Lote,
} from '../types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function rawLoteToLote(raw: RawLote): Omit<Lote, 'id'> {
  const totalBruto = raw.animales.reduce((acc, a) => {
    const v = a.subtotalCOP;
    return acc + (v === 'PENDIENTE' ? 0 : v);
  }, 0);

  const totalGastos = raw.gastos.reduce((acc, g) => {
    const v = g.valorCOP;
    return acc + (v === 'PENDIENTE' ? 0 : v);
  }, 0);

  const totalNeto = totalBruto - totalGastos;

  const totalCabezas = raw.animales.reduce((acc, a) => {
    const v = a.cantidadCabezas;
    return acc + (v === 'PENDIENTE' ? 0 : v);
  }, 0);

  const pesoTotalKg = raw.animales.reduce((acc, a) => {
    const v = a.pesoTotalKg;
    return acc + (v === 'PENDIENTE' ? 0 : v);
  }, 0);

  return {
    fecha: raw.fecha,
    nombreLote: raw.nombreLote,
    nombre_lote: raw.nombreLote,
    comprador: raw.comprador,
    razonVenta: raw.razonVenta,
    razon_venta: raw.razonVenta,
    observaciones: raw.observaciones,
    notas: raw.observaciones,
    totalCabezas,
    pesoTotalKg,
    totalBrutoCOP: totalBruto,
    totalGastosCOP: totalGastos,
    totalNetoCOP: totalNeto,
    saldoSinDistribuirCOP: totalNeto,
    total_bruto: totalBruto,
    total_gastos: totalGastos,
    total_neto: totalNeto,
    fechaRegistro: new Date().toISOString(),
    items: raw.animales.map(a => ({
      id: generateId(),
      codigo: '',
      descripcion: a.categoriaAnimal,
      tipo_animal: a.categoriaAnimal,
      cantidad: a.cantidadCabezas === 'PENDIENTE' ? 0 : a.cantidadCabezas,
      modalidad: a.modalidadPrecio === 'por_cabeza' ? 'por_cabeza' : 'por_kilo',
      peso_total_kg: a.pesoTotalKg === 'PENDIENTE' ? undefined : a.pesoTotalKg,
      precio_por_kg: a.precioPorKg === 'PENDIENTE' ? undefined : a.precioPorKg,
      precio_por_cabeza: a.precioPorCabeza === 'PENDIENTE' ? undefined : a.precioPorCabeza,
      valor_total: a.subtotalCOP === 'PENDIENTE' ? 0 : a.subtotalCOP,
    })),
    gastos_operativos: raw.gastos.map(g => ({
      id: generateId(),
      descripcion: g.concepto,
      monto: g.valorCOP === 'PENDIENTE' ? 0 : g.valorCOP,
    })),
    pagos_destino: raw.distribucion.map(d => ({
      id: generateId(),
      beneficiario: d.beneficiario,
      concepto: d.concepto,
      monto: d.valorCOP === 'PENDIENTE' ? 0 : d.valorCOP,
    })),
  };
}

// ─── Preview table ────────────────────────────────────────────────────────────

interface PreviewSheetProps {
  nombre: string;
  ws: XLSX.WorkSheet;
}

const PreviewSheet: React.FC<PreviewSheetProps> = ({ nombre, ws }) => {
  const data = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(ws, {
    header: 1,
    defval: '',
    raw: false,
  }) as (string | number | undefined)[][];

  const headers = (data[0] ?? []).map(h => String(h ?? ''));
  const rows = data.slice(1, 6); // primeras 5 filas de datos

  if (headers.length === 0) return null;

  return (
    <div style={{ marginBottom: 20 }}>
      <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-accent)', marginBottom: 8 }}>
        📋 {nombre}
      </p>
      <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem' }}>
          <thead>
            <tr style={{ background: 'rgba(255,255,255,0.04)' }}>
              {headers.map((h, i) => (
                <th key={i} style={{
                  padding: '6px 10px', textAlign: 'left', whiteSpace: 'nowrap',
                  color: 'var(--color-text-muted)', fontWeight: 600,
                  borderBottom: '1px solid rgba(255,255,255,0.08)',
                }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                {headers.map((_, ci) => (
                  <td key={ci} style={{
                    padding: '5px 10px', color: 'var(--color-text-primary)',
                    whiteSpace: 'nowrap', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {String(row[ci] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
        Mostrando primeras {rows.length} filas de {data.length - 1} totales
      </p>
    </div>
  );
};

// ─── Barra de progreso ────────────────────────────────────────────────────────

const ProgressBar: React.FC<{ value: number; label: string }> = ({ value, label }) => (
  <div style={{ marginBottom: 16 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
      <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>{label}</span>
      <span style={{ fontSize: '0.78rem', color: 'var(--color-accent)', fontWeight: 600 }}>
        {Math.round(value)}%
      </span>
    </div>
    <div style={{
      height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.08)',
      overflow: 'hidden',
    }}>
      <div style={{
        height: '100%', borderRadius: 4,
        background: 'linear-gradient(90deg, #C9A96E, #8B6A4E)',
        width: `${value}%`,
        transition: 'width 0.3s ease',
      }} />
    </div>
  </div>
);

// ─── Estado de la importación ─────────────────────────────────────────────────

type EstadoImport = 'idle' | 'parseando' | 'preview' | 'importando' | 'finalizado' | 'error';

interface ResumenImport {
  exitosos: number;
  fallidos: number;
  total: number;
  erroresFila: string[];
}

// ─── Componente principal ─────────────────────────────────────────────────────

export const ImportadorExcel: React.FC = () => {
  const { addLotes, addToast } = useApp();

  const [estado, setEstado] = useState<EstadoImport>('idle');
  const [archivoNombre, setArchivoNombre] = useState('');
  const [dragging, setDragging] = useState(false);
  const [datos, setDatos] = useState<DatosImportacion | null>(null);
  const [validacion, setValidacion] = useState<ValidationResult | null>(null);
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [progreso, setProgreso] = useState(0);
  const [progresoLabel, setProgresoLabel] = useState('');
  const [resumen, setResumen] = useState<ResumenImport | null>(null);
  const [errorGlobal, setErrorGlobal] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);

  // ── Procesamiento del archivo ──────────────────────────────────────────────

  const procesarArchivo = useCallback(async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setErrorGlobal('Formato no soportado. Use .xlsx, .xls o .csv');
      setEstado('error');
      return;
    }

    setArchivoNombre(file.name);
    setEstado('parseando');
    setErrorGlobal('');

    try {
      // Cargar workbook para preview
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
      setWorkbook(wb);

      // Parsear datos
      const parsed = await parsearExcelGanapp(file);
      const val = validarDatosImportacion(parsed);

      setDatos(parsed);
      setValidacion(val);
      setEstado('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al leer el archivo';
      setErrorGlobal(msg);
      setEstado('error');
    }
  }, []);

  // ── Drag & Drop ────────────────────────────────────────────────────────────

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) procesarArchivo(file);
  }, [procesarArchivo]);

  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragging(true); };
  const onDragLeave = () => setDragging(false);

  const onFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) procesarArchivo(file);
    e.target.value = '';
  };

  // ── Importación por tandas (una sola escritura por hoja en cada tanda) ──────

  const confirmarImportacion = useCallback(async () => {
    if (!datos) return;

    setEstado('importando');
    setProgreso(0);

    const lotes = datos.lotes;
    const total = lotes.length;
    const TANDA = 50; // 4 escrituras por tanda: 200 lotes = 16 llamadas, muy por debajo de la cuota de Google
    const totalTandas = Math.max(1, Math.ceil(total / TANDA));
    let exitosos = 0;
    const erroresFila: string[] = [];

    for (let i = 0; i < total; i += TANDA) {
      const tanda = lotes.slice(i, i + TANDA);
      setProgresoLabel(`Guardando tanda ${Math.floor(i / TANDA) + 1} de ${totalTandas} en Google Sheets…`);

      const convertidos: Omit<Lote, 'id'>[] = [];
      for (const rawLote of tanda) {
        try {
          convertidos.push(rawLoteToLote(rawLote));
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error desconocido';
          erroresFila.push(`Fila ${rawLote._filaExcel ?? '?'} (${rawLote.nombreLote}): ${msg}`);
        }
      }

      const r = await addLotes(convertidos);
      exitosos += r.guardados;
      if (r.error) {
        erroresFila.push(`Tanda ${Math.floor(i / TANDA) + 1} (${convertidos.length} lotes) no se guardó: ${r.error}`);
        // Si falla la conexión no tiene sentido seguir: el resto tampoco se guardaría
        setProgreso(100);
        break;
      }

      setProgreso(Math.min(((i + tanda.length) / total) * 100, 100));
    }

    setResumen({ exitosos, fallidos: total - exitosos, total, erroresFila });
    setEstado('finalizado');

    if (exitosos > 0) {
      addToast('success', `✅ ${exitosos} lote${exitosos !== 1 ? 's' : ''} guardado${exitosos !== 1 ? 's' : ''} en Google Sheets`);
    }
    if (exitosos < total) {
      addToast('warning', `⚠️ ${total - exitosos} lote${total - exitosos !== 1 ? 's' : ''} sin guardar`);
    }
  }, [datos, addLotes, addToast]);

  // ── Descargar reporte de errores ───────────────────────────────────────────

  const descargarReporte = useCallback(() => {
    if (!validacion) return;
    const blob = generarReporteErrores(validacion.erroresDetallados, validacion.advertencias);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-errores-ganapp-${new Date().toISOString().split('T')[0]}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }, [validacion]);

  // ── Reset ──────────────────────────────────────────────────────────────────

  const resetear = () => {
    setEstado('idle');
    setDatos(null);
    setValidacion(null);
    setWorkbook(null);
    setProgreso(0);
    setResumen(null);
    setErrorGlobal('');
    setArchivoNombre('');
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  const cardStyle: React.CSSProperties = {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 14,
    padding: '24px 28px',
    marginBottom: 20,
  };

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: 4 }}>
          Importador Excel masivo
        </h2>
        <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
          Importa lotes, gastos y distribución desde archivos .xlsx, .xls o .csv con detección automática de columnas.
        </p>
      </div>

      {/* ── ZONA DRAG & DROP ── */}
      {(estado === 'idle' || estado === 'error') && (
        <div
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onClick={() => inputRef.current?.click()}
          style={{
            border: `2px dashed ${dragging ? 'var(--color-accent)' : 'rgba(255,255,255,0.15)'}`,
            borderRadius: 16,
            padding: '52px 32px',
            textAlign: 'center',
            cursor: 'pointer',
            background: dragging ? 'rgba(201,169,110,0.06)' : 'rgba(255,255,255,0.02)',
            transition: 'all 0.2s ease',
            marginBottom: 20,
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={onFileInput}
          />
          <div style={{ fontSize: 40, marginBottom: 12 }}>📂</div>
          <p style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 6 }}>
            {dragging ? 'Suelta el archivo aquí' : 'Arrastra tu archivo Excel aquí'}
          </p>
          <p style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginBottom: 16 }}>
            o haz clic para seleccionar · Formatos: .xlsx · .xls · .csv
          </p>
          <button className="btn btn-amber" style={{ pointerEvents: 'none', fontSize: '0.82rem' }}>
            Seleccionar archivo
          </button>
        </div>
      )}

      {/* Error global */}
      {estado === 'error' && errorGlobal && (
        <div style={{
          background: 'rgba(212,97,74,0.12)', border: '1px solid rgba(212,97,74,0.3)',
          borderRadius: 10, padding: '12px 16px', marginBottom: 16,
          color: '#f87171', fontSize: '0.82rem',
        }}>
          ❌ {errorGlobal}
        </div>
      )}

      {/* ── PARSEANDO ── */}
      {estado === 'parseando' && (
        <div style={{ ...cardStyle, textAlign: 'center', padding: '48px 28px' }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>⏳</div>
          <p style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>Analizando archivo…</p>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.78rem', marginTop: 4 }}>{archivoNombre}</p>
        </div>
      )}

      {/* ── PREVIEW ── */}
      {estado === 'preview' && datos && validacion && workbook && (
        <>
          {/* Info archivo */}
          <div style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px' }}>
            <span style={{ fontSize: 28 }}>📊</span>
            <div style={{ flex: 1 }}>
              <p style={{ fontWeight: 600, color: 'var(--color-text-primary)', fontSize: '0.9rem' }}>{archivoNombre}</p>
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem', marginTop: 2 }}>
                {datos.totalFilas} lote{datos.totalFilas !== 1 ? 's' : ''} detectado{datos.totalFilas !== 1 ? 's' : ''} ·
                Hoja ventas: <strong style={{ color: 'var(--color-accent)' }}>{datos.hojaVentas || '—'}</strong> ·
                Gastos: <strong style={{ color: 'var(--color-accent)' }}>{datos.hojaGastos || '—'}</strong> ·
                Distribución: <strong style={{ color: 'var(--color-accent)' }}>{datos.hojaDistribucion || '—'}</strong>
              </p>
            </div>
            <button className="btn btn-secondary" onClick={resetear} style={{ fontSize: '0.78rem', padding: '6px 12px' }}>
              Cambiar archivo
            </button>
          </div>

          {/* Errores de validación */}
          {validacion.errores.length > 0 && (
            <div style={{
              background: 'rgba(212,97,74,0.1)', border: '1px solid rgba(212,97,74,0.25)',
              borderRadius: 12, padding: '16px 20px', marginBottom: 16,
            }}>
              <p style={{ fontWeight: 700, color: '#f87171', fontSize: '0.85rem', marginBottom: 8 }}>
                ❌ Errores que impiden la importación ({validacion.errores.length})
              </p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {validacion.errores.map((e, i) => (
                  <li key={i} style={{ color: '#fca5a5', fontSize: '0.78rem', marginBottom: 3 }}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Advertencias */}
          {validacion.advertencias.length > 0 && (
            <div style={{
              background: 'rgba(201,169,110,0.08)', border: '1px solid rgba(201,169,110,0.2)',
              borderRadius: 12, padding: '16px 20px', marginBottom: 16,
            }}>
              <p style={{ fontWeight: 700, color: 'var(--color-accent)', fontSize: '0.85rem', marginBottom: 8 }}>
                ⚠️ Advertencias ({validacion.advertencias.length})
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 120, overflowY: 'auto' }}>
                {validacion.advertencias.map((a, i) => (
                  <li key={i} style={{ color: '#d4b47a', fontSize: '0.75rem', marginBottom: 2 }}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Preview de hojas */}
          <div style={cardStyle}>
            <p style={{ fontWeight: 700, color: 'var(--color-text-primary)', fontSize: '0.88rem', marginBottom: 16 }}>
              Vista previa (primeras 5 filas por hoja)
            </p>
            {workbook.SheetNames.map(nombre => (
              <PreviewSheet key={nombre} nombre={nombre} ws={workbook.Sheets[nombre]} />
            ))}
          </div>

          {/* Acciones */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="btn btn-amber"
              onClick={confirmarImportacion}
              disabled={!validacion.valido}
              style={{
                fontSize: '0.88rem', padding: '10px 22px',
                opacity: validacion.valido ? 1 : 0.45,
                cursor: validacion.valido ? 'pointer' : 'not-allowed',
              }}
            >
              ✅ Confirmar importación ({datos.totalFilas} lotes)
            </button>

            {(validacion.erroresDetallados.length > 0 || validacion.advertencias.length > 0) && (
              <button
                className="btn btn-secondary"
                onClick={descargarReporte}
                style={{ fontSize: '0.82rem', padding: '10px 18px' }}
              >
                📥 Descargar reporte errores
              </button>
            )}

            <button className="btn btn-secondary" onClick={resetear} style={{ fontSize: '0.82rem', padding: '10px 14px' }}>
              Cancelar
            </button>
          </div>
        </>
      )}

      {/* ── IMPORTANDO ── */}
      {estado === 'importando' && (
        <div style={{ ...cardStyle, padding: '36px 28px' }}>
          <p style={{ fontWeight: 700, color: 'var(--color-text-primary)', fontSize: '0.95rem', marginBottom: 20 }}>
            Importando datos…
          </p>
          <ProgressBar value={progreso} label={progresoLabel || 'Procesando…'} />
          <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 8 }}>
            No cierres esta ventana durante la importación.
          </p>
        </div>
      )}

      {/* ── FINALIZADO ── */}
      {estado === 'finalizado' && resumen && (
        <div style={cardStyle}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <div style={{ fontSize: 48, marginBottom: 8 }}>
              {resumen.fallidos === 0 ? '🎉' : '⚠️'}
            </div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: 4 }}>
              Importación completada
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
              {archivoNombre}
            </p>
          </div>

          {/* Resumen */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 24 }}>
            {[
              { label: 'Total procesados', value: resumen.total, color: 'var(--color-text-primary)' },
              { label: 'Importados OK', value: resumen.exitosos, color: '#4ade80' },
              { label: 'Con errores', value: resumen.fallidos, color: resumen.fallidos > 0 ? '#f87171' : 'var(--color-text-muted)' },
            ].map(({ label, value, color }) => (
              <div key={label} style={{
                background: 'rgba(255,255,255,0.03)', borderRadius: 10,
                padding: '16px', textAlign: 'center',
                border: '1px solid rgba(255,255,255,0.06)',
              }}>
                <p style={{ fontSize: '1.6rem', fontWeight: 700, color, lineHeight: 1 }}>{value}</p>
                <p style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginTop: 4 }}>{label}</p>
              </div>
            ))}
          </div>

          {/* Errores de fila */}
          {resumen.erroresFila.length > 0 && (
            <div style={{
              background: 'rgba(212,97,74,0.08)', border: '1px solid rgba(212,97,74,0.2)',
              borderRadius: 10, padding: '14px 18px', marginBottom: 20,
            }}>
              <p style={{ fontWeight: 600, color: '#f87171', fontSize: '0.82rem', marginBottom: 8 }}>
                Errores durante la importación:
              </p>
              <ul style={{ margin: 0, paddingLeft: 16, maxHeight: 140, overflowY: 'auto' }}>
                {resumen.erroresFila.map((e, i) => (
                  <li key={i} style={{ color: '#fca5a5', fontSize: '0.75rem', marginBottom: 3 }}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Acciones finales */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-amber" onClick={resetear} style={{ fontSize: '0.85rem', padding: '10px 20px' }}>
              Importar otro archivo
            </button>
            {validacion && (validacion.erroresDetallados.length > 0 || validacion.advertencias.length > 0) && (
              <button
                className="btn btn-secondary"
                onClick={descargarReporte}
                style={{ fontSize: '0.82rem', padding: '10px 18px' }}
              >
                📥 Descargar reporte errores
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
