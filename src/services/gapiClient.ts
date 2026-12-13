/**
 * gapiClient.ts — Carga y autentica el cliente `gapi` de Google (api.js).
 *
 * googleSheetsDB.ts usa `gapi.client.sheets...`, pero index.html solo cargaba Google Identity
 * Services (login). Sin este módulo `gapi` no existía y todas las escrituras caían al
 * almacenamiento local del navegador. Este módulo:
 *   1. descarga https://apis.google.com/js/api.js una sola vez,
 *   2. inicializa gapi.client con el documento de descubrimiento de Sheets v4,
 *   3. le entrega el token OAuth vigente (el mismo que obtiene Google Identity Services).
 */

const GAPI_SCRIPT = 'https://apis.google.com/js/api.js';
const SHEETS_DISCOVERY = 'https://sheets.googleapis.com/$discovery/rest?version=v4';

interface GapiGlobal {
  load: (api: string, cb: { callback: () => void; onerror: () => void; timeout?: number; ontimeout?: () => void }) => void;
  client: {
    init: (cfg: { discoveryDocs: string[] }) => Promise<void>;
    setToken: (t: { access_token: string } | null) => void;
  };
}

const getGapi = (): GapiGlobal | undefined =>
  (window as unknown as { gapi?: GapiGlobal }).gapi;

let cargaPromise: Promise<void> | null = null;

const cargarScript = (): Promise<void> =>
  new Promise((resolve, reject) => {
    if (getGapi()) { resolve(); return; }
    const existente = document.querySelector<HTMLScriptElement>(`script[src="${GAPI_SCRIPT}"]`);
    const s = existente ?? document.createElement('script');
    s.addEventListener('load', () => resolve(), { once: true });
    s.addEventListener('error', () => reject(new Error('No se pudo cargar la librería de Google (api.js). Revisa tu conexión.')), { once: true });
    if (!existente) {
      s.src = GAPI_SCRIPT;
      s.async = true;
      document.head.appendChild(s);
    }
  });

/** Descarga e inicializa gapi.client (idempotente). */
export const inicializarGapi = (): Promise<void> => {
  if (!cargaPromise) {
    cargaPromise = (async () => {
      await cargarScript();
      const gapi = getGapi();
      if (!gapi) throw new Error('La librería de Google no quedó disponible.');
      await new Promise<void>((resolve, reject) => {
        gapi.load('client', {
          callback: resolve,
          onerror: () => reject(new Error('Falló la carga del cliente de Google.')),
          timeout: 10000,
          ontimeout: () => reject(new Error('Tiempo agotado cargando el cliente de Google.')),
        });
      });
      await gapi.client.init({ discoveryDocs: [SHEETS_DISCOVERY] });
    })().catch(err => {
      cargaPromise = null; // permitir reintento
      throw err;
    });
  }
  return cargaPromise;
};

/** Entrega el token vigente a gapi.client. Llamar cada vez que Google emita uno nuevo. */
export const fijarTokenGapi = async (token: string): Promise<void> => {
  await inicializarGapi();
  getGapi()?.client.setToken({ access_token: token });
};

/**
 * Garantiza que gapi esté cargado y con token vigente antes de cada llamada a Sheets.
 * Lanza un error claro (en español) si la sesión de Google venció.
 */
export const asegurarGapi = async (): Promise<void> => {
  const token = sessionStorage.getItem('ganapp_token');
  const expiry = Number(sessionStorage.getItem('ganapp_token_expiry') ?? 0);
  if (!token || expiry <= Date.now()) {
    throw new SesionGoogleVencida();
  }
  await fijarTokenGapi(token);
};

export class SesionGoogleVencida extends Error {
  constructor() {
    super('La sesión de Google venció. Ve a Configuración y pulsa "Renovar sesión de Google".');
    this.name = 'SesionGoogleVencida';
  }
}
