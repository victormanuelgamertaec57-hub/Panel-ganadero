import { useState, useCallback, useEffect, useRef } from 'react';
import type { GoogleSheetsConfig, SyncState } from '../types';
import { STORAGE_KEYS } from '../constants';
import {
  initGoogleAuth,
  requestToken,
  revokeToken,
  getSpreadsheetInfo,
  syncAllData,
} from '../services/googleSheets';
import { sheetsDB } from '../services/googleSheetsDB';
import { cache } from '../services/cache';
import { fijarTokenGapi } from '../services/gapiClient';

// ─── Connection state machine ─────────────────────────────────────────────────

export type EstadoConexion = 'idle' | 'conectando' | 'conectado' | 'error' | 'offline';

// ─── Defaults ─────────────────────────────────────────────────────────────────

const EMPTY_CONFIG: GoogleSheetsConfig = { spreadsheetId: '', connected: false };
const EMPTY_SYNC: SyncState = { status: 'idle', pendingItems: 0 };

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useGoogleSheets = () => {
  // ── Persisted config ────────────────────────────────────────────────────────
  const [config, setConfig] = useState<GoogleSheetsConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SHEETS_CONFIG);
      const guardada = raw ? (JSON.parse(raw) as GoogleSheetsConfig) : EMPTY_CONFIG;
      // Recuperar el token de esta pestaña (sessionStorage) si todavía está vigente
      const token = sessionStorage.getItem('ganapp_token');
      const expiry = Number(sessionStorage.getItem('ganapp_token_expiry') ?? 0);
      return token && expiry > Date.now()
        ? { ...guardada, accessToken: token, tokenExpiry: expiry }
        : guardada;
    } catch {
      return EMPTY_CONFIG;
    }
  });

  const [sync, setSync] = useState<SyncState>(EMPTY_SYNC);

  // ── New: connection state + derived flags ───────────────────────────────────
  const [estado, setEstado] = useState<EstadoConexion>('idle');
  const [error, setError] = useState<string | undefined>();
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);

  const isLoading = estado === 'conectando';

  // ── Auth readiness ──────────────────────────────────────────────────────────
  const [isAuthReady, setIsAuthReady] = useState(false);
  const authInitRef = useRef(false);

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  // ── Persist config helper ───────────────────────────────────────────────────
  const persistConfig = useCallback((cfg: GoogleSheetsConfig) => {
    const safe = { ...cfg, accessToken: undefined };
    localStorage.setItem(STORAGE_KEYS.SHEETS_CONFIG, JSON.stringify(safe));
    if (cfg.accessToken) {
      sessionStorage.setItem('ganapp_token', cfg.accessToken);
      sessionStorage.setItem('ganapp_token_expiry', String(cfg.tokenExpiry ?? 0));
    }
    setConfig(cfg);
  }, []);

  // ── Al abrir la app: reconectar con la hoja si ya había sesión ──────────────
  // Antes la app marcaba "conectado" pero sheetsDB nunca recibía el ID de la hoja ni el token,
  // así que tras recargar la página todo se guardaba solo en el navegador.
  useEffect(() => {
    if (!config.connected || !config.spreadsheetId || isOffline) return;
    const token = config.accessToken;
    const vigente = !!token && (config.tokenExpiry ?? 0) > Date.now();
    if (!vigente || !token) return; // sin sesión de Google vigente: el usuario debe pulsar "Conectar"

    let cancelado = false;
    sheetsDB.setSpreadsheetId(config.spreadsheetId);
    fijarTokenGapi(token)
      .then(() => { if (!cancelado) setEstado('conectado'); })
      .catch(err => {
        if (cancelado) return;
        setError(String(err));
        setEstado('error');
      });
    return () => { cancelado = true; };
  // Solo al montar: no debe volver a ejecutarse cuando cambia el estado de conexión.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Online / offline detection ──────────────────────────────────────────────
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      // If we were connected before going offline, restore state
      setEstado(prev => (prev === 'offline' ? (config.connected ? 'conectado' : 'idle') : prev));
    };
    const handleOffline = () => {
      setIsOffline(true);
      setEstado('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [config.connected]);

  // ── Init Google Identity Services ───────────────────────────────────────────
  useEffect(() => {
    if (!clientId || isAuthReady || authInitRef.current) return;
    authInitRef.current = true;

    const tryInit = () => {
      if (typeof window.google !== 'undefined') {
        initGoogleAuth(
          clientId,
          (token, expiry) => {
            sessionStorage.setItem('ganapp_token', token);
            sessionStorage.setItem('ganapp_token_expiry', String(expiry));
            setConfig(prev => ({ ...prev, accessToken: token, tokenExpiry: expiry }));
            fijarTokenGapi(token).catch(e => setError(String(e)));
          },
          (err) => {
            setError(err);
            setEstado('error');
            setSync(s => ({ ...s, status: 'error', error: err }));
          },
        );
        setIsAuthReady(true);
      } else {
        setTimeout(tryInit, 500);
      }
    };
    tryInit();
  }, [clientId, isAuthReady]);

  // ── conectar ────────────────────────────────────────────────────────────────
  const conectar = useCallback(async (spreadsheetId?: string) => {
    const sid = spreadsheetId ?? config.spreadsheetId;
    if (!sid) {
      const msg = 'Se requiere un spreadsheetId para conectar';
      setError(msg);
      setEstado('error');
      return;
    }
    if (!clientId) {
      const msg = 'VITE_GOOGLE_CLIENT_ID no configurado. Ver README.';
      setError(msg);
      setEstado('error');
      setSync(s => ({ ...s, status: 'error', error: msg }));
      return;
    }
    if (isOffline) {
      setEstado('offline');
      return;
    }

    setEstado('conectando');
    setError(undefined);
    setSync(s => ({ ...s, status: 'syncing', error: undefined }));

    requestToken('consent');

    const waitForToken = (): Promise<string> =>
      new Promise((resolve, reject) => {
        let attempts = 0;
        const check = setInterval(() => {
          const token = sessionStorage.getItem('ganapp_token');
          const expiry = Number(sessionStorage.getItem('ganapp_token_expiry') ?? 0);
          if (token && expiry > Date.now()) {
            clearInterval(check);
            resolve(token);
          }
          if (++attempts > 60) {
            clearInterval(check);
            reject(new Error('Timeout de autenticación'));
          }
        }, 500);
      });

    try {
      const token = await waitForToken();
      const name = await getSpreadsheetInfo(sid, token);
      const newConfig: GoogleSheetsConfig = {
        spreadsheetId: sid,
        spreadsheetName: name,
        connected: true,
        accessToken: token,
        tokenExpiry: Number(sessionStorage.getItem('ganapp_token_expiry') ?? 0),
      };
      persistConfig(newConfig);

      // Wire sheetsDB singleton with the new spreadsheet
      sheetsDB.setSpreadsheetId(sid);
      try { await sheetsDB.initSheets(); } catch { /* non-fatal */ }

      setEstado('conectado');
      setSync({ status: 'idle', pendingItems: 0, lastSync: undefined });
    } catch (err) {
      const msg = String(err);
      setError(msg);
      setEstado('error');
      setSync(s => ({ ...s, status: 'error', error: msg }));
    }
  }, [clientId, config.spreadsheetId, isOffline, persistConfig]);

  // ── connect (alias for context.tsx compatibility) ───────────────────────────
  const connect = useCallback(async (spreadsheetId: string) => {
    await conectar(spreadsheetId);
  }, [conectar]);

  // ── desconectar ─────────────────────────────────────────────────────────────
  const desconectar = useCallback(() => {
    if (config.accessToken) revokeToken(config.accessToken);
    sessionStorage.removeItem('ganapp_token');
    sessionStorage.removeItem('ganapp_token_expiry');
    persistConfig(EMPTY_CONFIG);
    setSync(EMPTY_SYNC);
    setEstado('idle');
    setError(undefined);
    cache.invalidateAll();
  }, [config.accessToken, persistConfig]);

  // disconnect alias
  const disconnect = desconectar;

  // ── triggerSync ─────────────────────────────────────────────────────────────
  const triggerSync = useCallback(async (
    ventas: import('../types').VentaAnimal[],
    lotes: import('../types').Lote[],
  ) => {
    if (!config.connected) return;

    const token = config.accessToken ?? sessionStorage.getItem('ganapp_token') ?? '';
    const expiry = config.tokenExpiry ?? Number(sessionStorage.getItem('ganapp_token_expiry') ?? 0);
    if (!token || expiry < Date.now()) {
      requestToken('');
      setSync(s => ({ ...s, status: 'pending', pendingItems: ventas.length + lotes.length }));
      return;
    }

    setSync(s => ({ ...s, status: 'syncing', error: undefined }));
    try {
      await syncAllData({ ...config, accessToken: token }, ventas, lotes);
      const now = new Date().toISOString();
      setSync({ status: 'idle', lastSync: now, pendingItems: 0 });
      setConfig(prev => ({ ...prev, lastSync: now }));
      // Invalidate cache so next read fetches fresh data
      cache.invalidateAll();
    } catch (err) {
      const msg = String(err);
      setSync(s => ({ ...s, status: 'error', error: msg, pendingItems: ventas.length + lotes.length }));
    }
  }, [config]);

  return {
    // ── Legacy API (context.tsx compatibility) ──────────────────────────────
    config,
    sync,
    connect,
    disconnect,
    triggerSync,

    // ── New API ─────────────────────────────────────────────────────────────
    estado,
    isLoading,
    error,
    isOffline,
    conectar,
    desconectar,
  };
};
