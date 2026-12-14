import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type { VentaAnimal, Lote, DateRange, DateRangePreset, Toast, SyncState } from './types';
import { SAMPLE_LOTES } from './data';
import { todayISO, startOfWeek, startOfMonth, startOfYear, subDays, generateId } from './utils/formatters';
import { filterByDateRange, filterLotesByDateRange } from './utils/calculations';
import { useGoogleSheets, type EstadoConexion } from './hooks/useGoogleSheets';
import { sheetsDB } from './services/googleSheetsDB';
import { cache } from './services/cache';
import { SesionGoogleVencida } from './services/gapiClient';
import { SYNC_INTERVALO_MS } from './constants';

// ─── LocalStorage cache keys (ONLY for offline fallback, NOT source of truth) ─

const CACHE_LOTES_KEY = 'ganapp_lotes_cache';
const CACHE_VENTAS_KEY = 'ganapp_ventas_cache';

const cacheToLocalStorage = (key: string, data: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* quota exceeded */ }
};

const loadFromLocalStorage = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch { return null; }
};

const msgError = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// ─── Context type ─────────────────────────────────────────────────────────────

interface AppContextValue {
  // Ventas (legacy individual sales)
  ventas: VentaAnimal[];
  addVenta: (v: Omit<VentaAnimal, 'id'>) => void;
  updateVenta: (v: VentaAnimal) => void;
  deleteVenta: (id: string) => void;
  filteredVentas: VentaAnimal[];

  // Lotes
  lotes: Lote[];
  addLote: (l: Omit<Lote, 'id'>) => void;
  /** Guarda muchos lotes de una vez (importaciones). Devuelve cuántos quedaron en Google Sheets. */
  addLotes: (ls: Omit<Lote, 'id'>[]) => Promise<{ guardados: number; error?: string }>;
  updateLote: (l: Lote) => void;
  deleteLote: (id: string) => void;
  filteredLotes: Lote[];
  refreshLotes: () => Promise<void>;

  // Date range
  dateRange: DateRange;
  setDateRangePreset: (preset: DateRangePreset) => void;
  setCustomDateRange: (from: string, to: string) => void;

  // Google Sheets connection
  sheetsConfig: ReturnType<typeof useGoogleSheets>['config'];
  sync: SyncState;
  connectSheets: (spreadsheetId: string) => Promise<void>;
  disconnectSheets: () => void;
  triggerSync: () => void;

  // Connection state
  estado: EstadoConexion;
  isOffline: boolean;
  isLoading: boolean;
  sheetsError: string | undefined;

  // Toasts
  toasts: Toast[];
  addToast: (type: Toast['type'], message: string, duration?: number) => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const buildDateRange = (preset: DateRangePreset, customFrom?: string, customTo?: string): DateRange => {
  const today = todayISO();
  switch (preset) {
    case 'today':  return { preset, from: today, to: today };
    case 'week':   return { preset, from: startOfWeek(), to: today };
    case 'month':  return { preset, from: startOfMonth(), to: today };
    case 'year':   return { preset, from: startOfYear(), to: today };
    case 'custom': return { preset, from: customFrom ?? subDays(today, 30), to: customTo ?? today };
    default:       return { preset: 'month', from: startOfMonth(), to: today };
  }
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ventas, setVentas] = useState<VentaAnimal[]>([]);
  const [lotes, setLotes]   = useState<Lote[]>([]);
  const [dateRange, setDateRange] = useState<DateRange>(buildDateRange('year'));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  const sheets = useGoogleSheets();
  const loadedRef = useRef(false);
  const avisoVencidaRef = useRef(false);

  // ─── Load data on mount ─────────────────────────────────────────────────────
  // Strategy:
  // 1. If connected to Sheets → load from sheetsDB (with cache)
  // 2. If offline or not connected → load from localStorage cache
  // 3. If no cached data → seed with SAMPLE_LOTES

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;

    const loadData = async () => {
      // Try loading from Sheets if configured
      if (sheetsDB.isConfigured() && sheets.estado === 'conectado') {
        try {
          const lotesFromSheets = await sheetsDB.getLotes();
          setLotes(lotesFromSheets);
          cacheToLocalStorage(CACHE_LOTES_KEY, lotesFromSheets);
          setDataLoaded(true);
          return;
        } catch (err) {
          console.warn('Error loading from Sheets, falling back to cache:', err);
        }
      }

      // Fallback: load from localStorage cache
      const cachedLotes = loadFromLocalStorage<Lote[]>(CACHE_LOTES_KEY);
      const cachedVentas = loadFromLocalStorage<VentaAnimal[]>(CACHE_VENTAS_KEY);

      // Los lotes de ejemplo de las primeras versiones ya no se muestran: confundían con datos reales
      const nombresEjemplo = new Set(SAMPLE_LOTES.map(l => l.nombre_lote));
      const reales = (cachedLotes ?? []).filter(l => !nombresEjemplo.has(l.nombre_lote));
      if (reales.length !== (cachedLotes ?? []).length) cacheToLocalStorage(CACHE_LOTES_KEY, reales);
      setLotes(reales);

      if (cachedVentas) {
        setVentas(cachedVentas);
      }

      setDataLoaded(true);
    };

    loadData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [ultimaLectura, setUltimaLectura] = useState<string | undefined>();

  // ─── Reload data when connection state changes to 'conectado' ───────────────

  useEffect(() => {
    if (!dataLoaded) return;
    if (sheets.estado !== 'conectado' || !sheetsDB.isConfigured()) return;

    const reloadFromSheets = async () => {
      try {
        cache.invalidateAll();
        const lotesFromSheets = await sheetsDB.getLotes();
        setLotes(lotesFromSheets);
        cacheToLocalStorage(CACHE_LOTES_KEY, lotesFromSheets);
        setUltimaLectura(new Date().toISOString());
      } catch (err) {
        console.warn('Error reloading from Sheets:', err);
      }
    };

    reloadFromSheets();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets.estado]);

  // ─── Toast helpers ────────────────────────────────────────────────────────────

  const addToast = useCallback((type: Toast['type'], message: string, duration = 4000) => {
    const id = generateId();
    setToasts(prev => [...prev, { id, type, message, duration }]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // ─── Refresh lotes from Sheets ──────────────────────────────────────────────

  const refreshLotes = useCallback(async () => {
    if (!sheetsDB.isConfigured()) return;
    try {
      cache.invalidateAll();
      const fresh = await sheetsDB.getLotes();
      setLotes(fresh);
      cacheToLocalStorage(CACHE_LOTES_KEY, fresh);
      setUltimaLectura(new Date().toISOString());
    } catch (err) {
      console.warn('Error refreshing lotes:', err);
      if (err instanceof SesionGoogleVencida && !avisoVencidaRef.current) {
        avisoVencidaRef.current = true;
        addToast('warning', err.message, 8000);
      }
    }
  }, [addToast]);

  // ─── Sincronización automática: lee la hoja cada ~50 s (cambios de otros dispositivos o de la IA) ───
  useEffect(() => {
    if (sheets.estado !== 'conectado' || !sheetsDB.isConfigured()) return;
    avisoVencidaRef.current = false;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') refreshLotes();
    }, SYNC_INTERVALO_MS);
    return () => clearInterval(id);
  }, [sheets.estado, refreshLotes]);

  // ─── Ventas CRUD (legacy — uses localStorage cache only) ────────────────────

  const addVenta = useCallback((v: Omit<VentaAnimal, 'id'>) => {
    const newVenta: VentaAnimal = { ...v, id: generateId() };
    setVentas(prev => {
      const updated = [newVenta, ...prev];
      cacheToLocalStorage(CACHE_VENTAS_KEY, updated);
      return updated;
    });
    addToast('success', 'Venta registrada correctamente');
  }, [addToast]);

  const updateVenta = useCallback((v: VentaAnimal) => {
    setVentas(prev => {
      const updated = prev.map(x => x.id === v.id ? v : x);
      cacheToLocalStorage(CACHE_VENTAS_KEY, updated);
      return updated;
    });
    addToast('success', 'Venta actualizada');
  }, [addToast]);

  const deleteVenta = useCallback((id: string) => {
    setVentas(prev => {
      const updated = prev.filter(x => x.id !== id);
      cacheToLocalStorage(CACHE_VENTAS_KEY, updated);
      return updated;
    });
    addToast('info', 'Venta eliminada');
  }, [addToast]);

  // ─── Lotes CRUD (writes to Google Sheets first, updates state after) ────────

  const addLote = useCallback(async (l: Omit<Lote, 'id'>) => {
    if (sheets.isOffline) {
      addToast('warning', 'Modo offline: no se puede crear un lote sin conexión');
      return;
    }

    try {
      if (sheetsDB.isConfigured() && sheets.estado === 'conectado') {
        // Write to Sheets first (source of truth)
        const created = await sheetsDB.createLote(l);
        setLotes(prev => {
          const updated = [created, ...prev];
          cacheToLocalStorage(CACHE_LOTES_KEY, updated);
          return updated;
        });
        addToast('success', 'Lote guardado en Google Sheets ✓');
      } else {
        // Fallback: save locally only
        const newLote: Lote = { ...l, id: generateId() } as Lote;
        setLotes(prev => {
          const updated = [newLote, ...prev];
          cacheToLocalStorage(CACHE_LOTES_KEY, updated);
          return updated;
        });
        addToast('warning', 'Lote guardado localmente (sin conexión a Sheets)');
      }
    } catch (err) {
      console.error('Error creating lote:', err);
      // Save locally as fallback
      const newLote: Lote = { ...l, id: generateId() } as Lote;
      setLotes(prev => {
        const updated = [newLote, ...prev];
        cacheToLocalStorage(CACHE_LOTES_KEY, updated);
        return updated;
      });
      addToast('error', `Error al guardar en Sheets: ${msgError(err)}. Guardado localmente.`);
    }
  }, [sheets.isOffline, sheets.estado, addToast]);

  const addLotes = useCallback(async (ls: Omit<Lote, 'id'>[]): Promise<{ guardados: number; error?: string }> => {
    if (ls.length === 0) return { guardados: 0 };
    if (sheets.isOffline) return { guardados: 0, error: 'Sin conexión a internet' };
    if (!(sheetsDB.isConfigured() && sheets.estado === 'conectado')) {
      return { guardados: 0, error: 'No hay sesión de Google activa. Ve a Configuración y pulsa "Renovar sesión de Google" (o "Conectar con Google").' };
    }
    try {
      const creados = await sheetsDB.createLotes(ls);
      setLotes(prev => {
        const updated = [...creados, ...prev];
        cacheToLocalStorage(CACHE_LOTES_KEY, updated);
        return updated;
      });
      return { guardados: creados.length };
    } catch (err) {
      console.error('Error creating lotes:', err);
      return { guardados: 0, error: err instanceof Error ? err.message : String(err) };
    }
  }, [sheets.isOffline, sheets.estado]);

  const updateLote = useCallback(async (l: Lote) => {
    if (sheets.isOffline) {
      addToast('warning', 'Modo offline: no se puede actualizar sin conexión');
      return;
    }

    try {
      if (sheetsDB.isConfigured() && sheets.estado === 'conectado') {
        await sheetsDB.updateLote(l);
        setLotes(prev => {
          const updated = prev.map(x => x.id === l.id ? l : x);
          cacheToLocalStorage(CACHE_LOTES_KEY, updated);
          return updated;
        });
        addToast('success', 'Lote actualizado en Google Sheets ✓');
      } else {
        setLotes(prev => {
          const updated = prev.map(x => x.id === l.id ? l : x);
          cacheToLocalStorage(CACHE_LOTES_KEY, updated);
          return updated;
        });
        addToast('warning', 'Lote actualizado localmente (sin conexión a Sheets)');
      }
    } catch (err) {
      console.error('Error updating lote:', err);
      setLotes(prev => {
        const updated = prev.map(x => x.id === l.id ? l : x);
        cacheToLocalStorage(CACHE_LOTES_KEY, updated);
        return updated;
      });
      addToast('error', `Error al actualizar en Sheets: ${msgError(err)}. Actualizado localmente.`);
    }
  }, [sheets.isOffline, sheets.estado, addToast]);

  const deleteLote = useCallback(async (id: string) => {
    if (sheets.isOffline) {
      addToast('warning', 'Modo offline: no se puede eliminar sin conexión');
      return;
    }

    try {
      if (sheetsDB.isConfigured() && sheets.estado === 'conectado') {
        await sheetsDB.deleteLote(id);
      }
      setLotes(prev => {
        const updated = prev.filter(x => x.id !== id);
        cacheToLocalStorage(CACHE_LOTES_KEY, updated);
        return updated;
      });
      addToast('info', 'Lote eliminado ✓');
    } catch (err) {
      console.error('Error deleting lote:', err);
      setLotes(prev => {
        const updated = prev.filter(x => x.id !== id);
        cacheToLocalStorage(CACHE_LOTES_KEY, updated);
        return updated;
      });
      addToast('error', `Error al eliminar en Sheets: ${msgError(err)}. Eliminado localmente.`);
    }
  }, [sheets.isOffline, sheets.estado, addToast]);

  // ─── Date range ───────────────────────────────────────────────────────────────

  const setDateRangePreset = useCallback((preset: DateRangePreset) => {
    setDateRange(buildDateRange(preset));
  }, []);

  const setCustomDateRange = useCallback((from: string, to: string) => {
    setDateRange({ preset: 'custom', from, to });
  }, []);

  // ─── Sheets wrapper ───────────────────────────────────────────────────────────

  const connectSheets = useCallback(async (spreadsheetId: string) => {
    const ok = await sheets.connect(spreadsheetId);
    if (!ok) { addToast('error', 'No se pudo conectar con Google Sheets'); return; }
    addToast('success', 'Conectado a Google Sheets');
    // Reload data from Sheets after connecting
    setTimeout(refreshLotes, 1000);
  }, [sheets, addToast, refreshLotes]);

  const disconnectSheets = useCallback(() => {
    sheets.disconnect();
    addToast('info', 'Desconectado de Google Sheets');
  }, [sheets, addToast]);

  const triggerSync = useCallback(() => {
    refreshLotes();
  }, [refreshLotes]);

  const filteredVentas = filterByDateRange(ventas, dateRange.from, dateRange.to);
  const filteredLotes  = filterLotesByDateRange(lotes, dateRange.from, dateRange.to);

  return (
    <AppContext.Provider value={{
      ventas, addVenta, updateVenta, deleteVenta, filteredVentas,
      lotes, addLote, addLotes, updateLote, deleteLote, filteredLotes, refreshLotes,
      dateRange, setDateRangePreset, setCustomDateRange,
      sheetsConfig: sheets.config,
      sync: { ...sheets.sync, lastSync: ultimaLectura ?? sheets.sync.lastSync },
      connectSheets, disconnectSheets, triggerSync,
      estado: sheets.estado,
      isOffline: sheets.isOffline,
      isLoading: sheets.isLoading,
      sheetsError: sheets.error,
      toasts, addToast, removeToast,
    }}>
      {children}
    </AppContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useApp = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be inside AppProvider');
  return ctx;
};
