/**
 * sheetsApi.ts — Cliente mínimo de Google Sheets con cuenta de servicio (sin dependencias).
 * Firma el JWT con node:crypto y llama directo a la API REST.
 */
import { createSign } from 'node:crypto'

interface CuentaServicio { client_email: string; private_key: string }

let tokenCache: { token: string; expira: number } | null = null

const b64url = (b: Buffer | string): string =>
  Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')

/** Acepta el JSON completo de la cuenta de servicio, o ese mismo JSON en base64. */
export function leerCuentaServicio(valor: string | undefined): CuentaServicio {
  if (!valor) throw new Error('Falta la variable GOOGLE_SERVICE_ACCOUNT_JSON')
  const texto = valor.trim().startsWith('{') ? valor : Buffer.from(valor, 'base64').toString('utf8')
  const c = JSON.parse(texto) as Partial<CuentaServicio>
  if (!c.client_email || !c.private_key) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON no tiene client_email / private_key')
  return { client_email: c.client_email, private_key: c.private_key.replace(/\\n/g, '\n') }
}

async function obtenerToken(cuenta: CuentaServicio): Promise<string> {
  if (tokenCache && tokenCache.expira > Date.now() + 60_000) return tokenCache.token
  const ahora = Math.floor(Date.now() / 1000)
  const cabecera = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const cuerpo = b64url(JSON.stringify({
    iss: cuenta.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600,
  }))
  const firma = createSign('RSA-SHA256').update(`${cabecera}.${cuerpo}`).sign(cuenta.private_key)
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${cabecera}.${cuerpo}.${b64url(firma)}`,
    }),
  })
  if (!res.ok) throw new Error(`Google rechazó la cuenta de servicio (${res.status})`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  tokenCache = { token: data.access_token, expira: Date.now() + data.expires_in * 1000 }
  return data.access_token
}

export class HojaGoogle {
  private cuenta: CuentaServicio
  private spreadsheetId: string

  constructor(cuenta: CuentaServicio, spreadsheetId: string) {
    this.cuenta = cuenta
    this.spreadsheetId = spreadsheetId
  }

  private async llamar<T>(ruta: string, init: RequestInit = {}): Promise<T> {
    const token = await obtenerToken(this.cuenta)
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}${ruta}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    })
    if (!res.ok) {
      const detalle = res.status === 403 || res.status === 404
        ? ' (¿compartiste la hoja con el correo de la cuenta de servicio como Editor?)'
        : ''
      let motivo = ''
      try { motivo = ` — ${((await res.json()) as { error?: { message?: string } }).error?.message ?? ''}` } catch { /* sin detalle */ }
      throw new Error(`Google Sheets respondió ${res.status}${detalle}${motivo}`)
    }
    return (await res.json()) as T
  }

  /** Nombres de las pestañas de la hoja de cálculo (también sirve para comprobar el acceso). */
  async titulos(): Promise<string[]> {
    const info = await this.llamar<{ sheets: { properties: { title: string } }[] }>('?fields=sheets.properties.title')
    return info.sheets.map(s => s.properties.title)
  }

  /**
   * Crea las hojas que falten con sus encabezados (igual que initSheets de la app) y escribe el
   * encabezado en las hojas que existen pero están vacías. Sin encabezado, la app (que lee desde
   * la fila 2) no vería la primera fila importada.
   */
  async asegurarHojas(encabezados: Record<string, string[]>): Promise<void> {
    const existentes = new Set(await this.titulos())
    const faltan = Object.keys(encabezados).filter(t => !existentes.has(t))
    if (faltan.length > 0) {
      await this.llamar(':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ requests: faltan.map(title => ({ addSheet: { properties: { title } } })) }),
      })
    }
    const sinEncabezado = [...faltan]
    for (const t of Object.keys(encabezados).filter(t => existentes.has(t))) {
      const a1 = await this.leer(t, 'A1:A1')
      if (a1.length === 0 || !a1[0]?.[0]) sinEncabezado.push(t)
    }
    if (sinEncabezado.length === 0) return
    await this.llamar('/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: sinEncabezado.map(t => ({ range: `'${t}'!A1`, values: [encabezados[t]] })),
      }),
    })
  }

  async leer(hoja: string, rango: string): Promise<string[][]> {
    const r = await this.llamar<{ values?: string[][] }>(`/values/${encodeURIComponent(`'${hoja}'!${rango}`)}`)
    return r.values ?? []
  }

  async agregarFilas(hoja: string, filas: string[][]): Promise<void> {
    if (filas.length === 0) return
    await this.llamar(
      `/values/${encodeURIComponent(`'${hoja}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { method: 'POST', body: JSON.stringify({ values: filas }) },
    )
  }

  /** Escribe valores (reemplaza el rango). */
  async escribir(hoja: string, celdaInicial: string, filas: string[][]): Promise<void> {
    if (filas.length === 0) return
    await this.llamar(
      `/values/${encodeURIComponent(`'${hoja}'!${celdaInicial}`)}?valueInputOption=RAW`,
      { method: 'PUT', body: JSON.stringify({ values: filas }) },
    )
  }

  /** Vacía los valores de un rango (no borra la pestaña). */
  async limpiar(hoja: string, rango: string): Promise<void> {
    await this.llamar(`/values/${encodeURIComponent(`'${hoja}'!${rango}`)}:clear`, { method: 'POST', body: '{}' })
  }

  /** Crea una pestaña si no existe. */
  async crearHojaSiFalta(titulo: string): Promise<void> {
    if ((await this.titulos()).includes(titulo)) return
    await this.llamar(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: titulo } } }] }),
    })
  }
}
