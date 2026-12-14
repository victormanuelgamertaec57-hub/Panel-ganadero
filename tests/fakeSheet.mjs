/**
 * Hoja de cálculo falsa en memoria que imita las reglas estrictas de Google Sheets
 * (en especial: un nombre de hoja con espacios DEBE ir entre comillas simples en el rango A1).
 */
const colNum = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)

export class HojaFalsa {
  constructor(hojasIniciales = ['Lotes']) {
    this.hojas = new Map(hojasIniciales.map(t => [t, []]))
    this.escrituras = 0
  }

  parseRango(rango) {
    const m = /^(?:'((?:[^']|'')+)'|([A-Za-z0-9_]+))(?:!([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?)?$/.exec(rango)
    if (!m) throw Object.assign(new Error(`Unable to parse range: ${rango}`), { status: 400 })
    const titulo = (m[1] ?? m[2]).replace(/''/g, "'")
    if (!this.hojas.has(titulo)) throw Object.assign(new Error(`Unable to parse range: ${rango} (hoja inexistente)`), { status: 400 })
    const c1 = m[3] ? colNum(m[3]) : 1
    const f1 = m[4] ? Number(m[4]) : 1
    const c2 = m[5] ? colNum(m[5]) : (m[3] ? c1 : 9999)
    const f2 = m[6] ? Number(m[6]) : (m[5] || !m[4] ? 1e9 : f1)
    return { titulo, c1, f1, c2, f2 }
  }

  leer(rango) {
    const { titulo, c1, f1, c2, f2 } = this.parseRango(rango)
    const filas = this.hojas.get(titulo)
    const out = []
    for (let r = f1; r <= Math.min(f2, filas.length); r++) {
      const fila = (filas[r - 1] ?? []).slice(c1 - 1, c2)
      out.push(fila)
    }
    // Google recorta filas vacías al final
    while (out.length && out[out.length - 1].every(c => c === '' || c === undefined)) out.pop()
    return out.length ? out : undefined
  }

  escribir(rango, valores) {
    this.escrituras++
    const { titulo, c1, f1 } = this.parseRango(rango)
    const filas = this.hojas.get(titulo)
    valores.forEach((v, i) => {
      const idx = f1 - 1 + i
      while (filas.length <= idx) filas.push([])
      v.forEach((cel, j) => { filas[idx][c1 - 1 + j] = cel })
    })
  }

  limpiar(rango) {
    this.escrituras++
    const { titulo, c1, f1, c2, f2 } = this.parseRango(rango)
    const filas = this.hojas.get(titulo)
    for (let r = f1; r <= Math.min(f2, filas.length); r++) {
      for (let c = c1; c <= Math.min(c2, (filas[r - 1] ?? []).length); c++) filas[r - 1][c - 1] = ''
    }
  }

  agregar(rango, valores) {
    this.escrituras++
    const { titulo } = this.parseRango(rango)
    const filas = this.hojas.get(titulo)
    for (const v of valores) filas.push([...v])
  }

  crearHoja(titulo) {
    if (this.hojas.has(titulo)) throw Object.assign(new Error('ya existe'), { status: 400 })
    this.hojas.set(titulo, [])
  }

  /** Filas de datos (sin encabezado ni vacías) de una hoja, para comparar en pruebas. */
  datos(titulo) {
    return (this.hojas.get(titulo) ?? []).slice(1).filter(f => f[0])
  }
}

/** Instala un `gapi` falso (cliente del navegador) que usa la HojaFalsa. */
export function instalarGapiFalso(hoja) {
  const ok = (result) => Promise.resolve({ result })
  const falla = (e) => Promise.reject(e)
  const envolver = (fn) => { try { return fn() } catch (e) { return falla(e) } }
  const tokenGuardado = { v: null }
  const gapi = {
    load: (_n, cb) => cb.callback(),
    client: {
      init: async () => {},
      setToken: (t) => { tokenGuardado.v = t },
      request: ({ path, method, params, body }) => envolver(() => {
        if (!tokenGuardado.v) throw new Error('401: sin token')
        const m = /values\/([^:]+):append$/.exec(path)
        if (method !== 'POST' || !m || params.insertDataOption !== 'INSERT_ROWS') throw new Error(`request no soportado: ${path}`)
        hoja.agregar(decodeURIComponent(m[1]), body.values)
        return ok({})
      }),
      sheets: {
        spreadsheets: {
          get: () => ok({ sheets: [...hoja.hojas.keys()].map(title => ({ properties: { title } })) }),
          batchUpdate: ({ resource }) => envolver(() => { for (const r of resource.requests) hoja.crearHoja(r.addSheet.properties.title); return ok({}) }),
          values: {
            get: ({ range }) => envolver(() => ok({ values: hoja.leer(range) })),
            update: ({ range, resource }) => envolver(() => { hoja.escribir(range, resource.values); return ok({}) }),
            clear: ({ range }) => envolver(() => { hoja.limpiar(range); return ok({}) }),
            batchUpdate: ({ resource }) => envolver(() => { for (const d of resource.data) hoja.escribir(d.range, d.values); return ok({}) }),
          },
        },
      },
    },
  }
  return { gapi, tokenGuardado }
}

/** Instala un `fetch` falso que responde como Google (OAuth + Sheets REST) usando la HojaFalsa. */
export function instalarFetchFalso(hoja, spreadsheetId = 'SHEET1') {
  globalThis.fetch = async (url, init = {}) => {
    url = String(url)
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status })
    if (url.includes('oauth2.googleapis.com')) return json({ access_token: 'tok', expires_in: 3600 })
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`
    if (!url.startsWith(base)) return json({ error: { message: `URL inesperada ${url}` } }, 404)
    const rest = url.slice(base.length)
    const metodo = init.method ?? 'GET'
    const cuerpo = init.body ? JSON.parse(init.body) : {}
    try {
      if (rest.startsWith('?fields=sheets')) return json({ sheets: [...hoja.hojas.keys()].map(title => ({ properties: { title } })) })
      if (rest === ':batchUpdate') { for (const r of cuerpo.requests) hoja.crearHoja(r.addSheet.properties.title); return json({}) }
      if (rest === '/values:batchUpdate') { for (const d of cuerpo.data) hoja.escribir(d.range, d.values); return json({}) }
      const app = /^\/values\/([^?]+):append\?/.exec(rest)
      if (app && metodo === 'POST') { hoja.agregar(decodeURIComponent(app[1]), cuerpo.values); return json({}) }
      const clr = /^\/values\/([^?]+):clear$/.exec(rest)
      if (clr && metodo === 'POST') { hoja.limpiar(decodeURIComponent(clr[1])); return json({}) }
      const put = /^\/values\/([^?]+)\?valueInputOption=RAW$/.exec(rest)
      if (put && metodo === 'PUT') { hoja.escribir(decodeURIComponent(put[1]), cuerpo.values); return json({}) }
      const get = /^\/values\/(.+)$/.exec(rest)
      if (get && metodo === 'GET') return json({ values: hoja.leer(decodeURIComponent(get[1])) })
      return json({ error: { message: `Ruta no soportada: ${metodo} ${rest}` } }, 404)
    } catch (e) {
      return json({ error: { message: e.message } }, e.status ?? 500)
    }
  }
}
