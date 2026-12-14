import React, { useState } from 'react';
import { AppProvider } from './context';
import { Header } from './components/layout/Header';
import { KPIRow } from './components/dashboard/KPIRow';
import { ChartsRow } from './components/charts/ChartsRow';
import { FinancialSummary } from './components/charts/FinancialSummary';
import { LoteTable } from './components/lotes/LoteTable';
import { LoteForm } from './components/lotes/LoteForm';
import { VentaTable } from './components/ventas/VentaTable';
import { VentaForm } from './components/ventas/VentaForm';
import { Reportes } from './components/layout/Reportes';
import { Configuracion } from './components/layout/Configuracion';
import { ImportadorExcel } from './components/ImportadorExcel';
import { ToastContainer } from './components/ui/Toast';
import type { TabId, VentaAnimal, Lote } from './types';
import { useApp } from './context';
import { WifiOff, AlertTriangle, Loader2, Cloud, RefreshCw } from 'lucide-react';

// ─── Connection Status Banner ─────────────────────────────────────────────────

const ConnectionBanner: React.FC = () => {
  const { estado, sheetsError, sheetsConfig, triggerSync, connectSheets } = useApp();

  // Sesión de Google vencida (ya estuvo conectado en este dispositivo): avisar y dejar reconectar con un toque
  if (estado === 'idle' && sheetsConfig.connected && sheetsConfig.spreadsheetId) {
    return (
      <div style={{
        padding: '10px 16px', background: 'rgba(234,179,8,0.08)', borderBottom: '1px solid rgba(234,179,8,0.3)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap',
        color: '#eab308', fontSize: '0.82rem', fontWeight: 500, textAlign: 'center',
      }}>
        <span>🔒 La sesión de Google venció. Reconecta para ver tus datos reales.</span>
        <button onClick={() => connectSheets(sheetsConfig.spreadsheetId)} className="btn btn-ghost"
          style={{ padding: '6px 14px', fontSize: '0.8rem', color: '#eab308', border: '1px solid rgba(234,179,8,0.4)', minHeight: 36 }}>
          <RefreshCw size={12} style={{ marginRight: 4 }} /> Reconectar
        </button>
      </div>
    );
  }

  // Only show banner in certain states
  if (estado === 'conectado' || estado === 'idle') return null;

  const bannerStyles: Record<string, { bg: string; border: string; text: string; icon: React.ReactNode }> = {
    offline: {
      bg: 'rgba(234, 179, 8, 0.08)',
      border: 'rgba(234, 179, 8, 0.3)',
      text: '#eab308',
      icon: <WifiOff size={16} />,
    },
    error: {
      bg: 'rgba(212, 97, 74, 0.08)',
      border: 'rgba(212, 97, 74, 0.3)',
      text: '#D4614A',
      icon: <AlertTriangle size={16} />,
    },
    conectando: {
      bg: 'rgba(96, 165, 250, 0.08)',
      border: 'rgba(96, 165, 250, 0.3)',
      text: '#60a5fa',
      icon: <Loader2 size={16} className="spin" />,
    },
  };

  const style = bannerStyles[estado] ?? bannerStyles.error;

  const messages: Record<string, string> = {
    offline: '🔌 Sin conexión — Los datos se muestran desde la caché local. Las escrituras están deshabilitadas.',
    error: `⚠️ Error de conexión: ${sheetsError ?? 'No se pudo conectar a Google Sheets'}`,
    conectando: '🔄 Conectando con Google Sheets...',
  };

  return (
    <div style={{
      padding: '10px 24px',
      background: style.bg,
      borderBottom: `1px solid ${style.border}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      color: style.text,
      fontSize: '0.82rem',
      fontWeight: 500,
    }}>
      {style.icon}
      <span>{messages[estado] ?? 'Estado desconocido'}</span>
      {estado === 'error' && sheetsConfig.spreadsheetId && (
        <button
          onClick={triggerSync}
          className="btn btn-ghost"
          style={{ padding: '3px 10px', fontSize: '0.75rem', color: style.text, marginLeft: 8 }}
        >
          <RefreshCw size={12} style={{ marginRight: 4 }} /> Reintentar
        </button>
      )}
    </div>
  );
};

// ─── Connection Status Indicator (small, in footer) ───────────────────────────

const ConnectionIndicator: React.FC = () => {
  const { estado, sheetsConfig } = useApp();

  const statusMap: Record<string, { color: string; label: string }> = {
    conectado:   { color: '#34d399', label: `Conectado a ${sheetsConfig.spreadsheetName ?? 'Google Sheets'}` },
    conectando:  { color: '#60a5fa', label: 'Conectando...' },
    error:       { color: '#D4614A', label: 'Error de conexión' },
    offline:     { color: '#eab308', label: 'Modo offline' },
    idle:        { color: '#6b7280', label: 'Sin conexión a Sheets' },
  };

  const status = statusMap[estado] ?? statusMap.idle;

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span style={{
        width: 7, height: 7, borderRadius: '50%',
        backgroundColor: status.color,
        display: 'inline-block',
        boxShadow: estado === 'conectado' ? `0 0 6px ${status.color}` : 'none',
      }} />
      <Cloud size={12} style={{ color: 'var(--color-text-muted)' }} />
      {status.label}
    </span>
  );
};

// ─── Dashboard ────────────────────────────────────────────────────────────────

const Dashboard: React.FC = () => {
  const { toasts, removeToast } = useApp();

  const [activeTab, setActiveTab]   = useState<TabId>('dashboard');
  const [showVentaForm, setShowVentaForm] = useState(false);
  const [editingVenta, setEditingVenta]   = useState<VentaAnimal | null>(null);
  const [showLoteForm, setShowLoteForm]   = useState(false);
  const [editingLote, setEditingLote]     = useState<Lote | null>(null);

  const handleNewVenta = () => { setEditingVenta(null); setShowVentaForm(true); };
  const handleNewLote  = () => { setEditingLote(null);  setShowLoteForm(true); };
  const handleEditVenta = (v: VentaAnimal) => { setEditingVenta(v); setShowVentaForm(true); };
  const handleEditLote  = (l: Lote) => { setEditingLote(l); setShowLoteForm(true); };

  const closeVentaForm = () => { setShowVentaForm(false); setEditingVenta(null); };
  const closeLoteForm  = () => { setShowLoteForm(false);  setEditingLote(null); };

  const mainPadding: React.CSSProperties = {
    maxWidth: 1400, margin: '0 auto', padding: '28px 24px',
    display: 'flex', flexDirection: 'column', gap: 28,
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--color-bg)' }}>
      {/* Connection status banner */}
      <ConnectionBanner />

      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onNewVenta={handleNewVenta}
        onNewLote={handleNewLote}
      />

      <main className="main-content" style={mainPadding}>
        {/* ── DASHBOARD ── */}
        {activeTab === 'dashboard' && (
          <>
            <section className="animate-fade-in">
              <KPIRow />
            </section>
            <section className="animate-fade-in" style={{ animationDelay: '0.05s' }}>
              <ChartsRow />
            </section>
            <section className="animate-fade-in" style={{ animationDelay: '0.1s' }}>
              <FinancialSummary />
            </section>
          </>
        )}

        {/* ── LOTES ── */}
        {activeTab === 'lotes' && (
          <section className="animate-fade-in">
            <div style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>Lotes de venta</h2>
              <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
                Registra y analiza lotes completos con múltiples categorías de animales, gastos y distribución de pagos.
              </p>
            </div>
            <LoteTable onEdit={handleEditLote} />
          </section>
        )}

        {/* ── REGISTROS ── */}
        {activeTab === 'registros' && (
          <section className="animate-fade-in">
            <div style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>Ventas individuales</h2>
              <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', marginTop: 4 }}>
                Historial de ventas de animales individuales con filtros y exportación CSV.
              </p>
            </div>
            <VentaTable onEdit={handleEditVenta} />
          </section>
        )}

        {/* ── REPORTES ── */}
        {activeTab === 'reportes' && (
          <section className="animate-fade-in">
            <Reportes />
          </section>
        )}

        {/* ── IMPORTAR ── */}
        {activeTab === 'importar' && (
          <section className="animate-fade-in">
            <ImportadorExcel />
          </section>
        )}

        {/* ── CONFIGURACIÓN ── */}
        {activeTab === 'configuracion' && (
          <section className="animate-fade-in">
            <Configuracion />
          </section>
        )}

        <footer style={{ paddingTop: 16, borderTop: '1px solid var(--color-border)', textAlign: 'center' }}>
          <p style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <span>GenApp · Control Ganadero Inteligente</span>
            <span style={{ color: 'var(--color-border)' }}>·</span>
            <ConnectionIndicator />
          </p>
        </footer>
      </main>

      {/* Modales */}
      {showVentaForm && (
        <VentaForm editingVenta={editingVenta} onClose={closeVentaForm} />
      )}
      {showLoteForm && (
        <LoteForm editingLote={editingLote} onClose={closeLoteForm} />
      )}

      {/* Toasts */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </div>
  );
};

const App: React.FC = () => (
  <AppProvider>
    <Dashboard />
  </AppProvider>
);

export default App;
