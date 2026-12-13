# Importar ventas con IA (`/api/importar`)

Cualquier IA (Claude, ChatGPT, Gemini, un script) puede cargar lotes de venta directo a GanApp sin que nadie los digite a mano.

## 1. Configuración (una sola vez)

1. **Cuenta de servicio de Google** — en https://console.cloud.google.com → proyecto de GanApp → *APIs y servicios* → habilitar **Google Sheets API** → *Credenciales* → *Crear credenciales → Cuenta de servicio* → entrar a ella → *Claves → Agregar clave → JSON* (se descarga un archivo).
2. **Compartir la hoja** — abre la hoja de Google de GanApp → *Compartir* → pega el correo de la cuenta de servicio (`...@...iam.gserviceaccount.com`) como **Editor**.
3. **Variables en Netlify** (*Site configuration → Environment variables*):

| Variable | Valor |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Todo el contenido del archivo JSON descargado |
| `GOOGLE_SHEET_ID` | El ID de la hoja (el que ya usa la app) |
| `IMPORT_API_KEY` | Una clave larga inventada por ti (mínimo 32 caracteres) |

4. Publicar el sitio otra vez (deploy). La ruta queda en `https://TU-SITIO.netlify.app/api/importar`.

> La clave `IMPORT_API_KEY` es la llave de entrada: quien la tenga puede cargar lotes. No la publiques ni la pegues en chats públicos. Si se filtra, cámbiala en Netlify.

## 2. Cómo trabaja la IA

- `GET /api/importar` → devuelve las instrucciones y el esquema (sin clave, sin datos).
- `POST /api/importar` con header `x-api-key: TU_CLAVE`:
  1. Primero con `"dryRun": true` (por defecto): valida y calcula, **no escribe nada**.
  2. Si todo está bien, el mismo JSON con `"dryRun": false` para guardar.

Reglas importantes: todo o nada (si un lote falla no se guarda ninguno), no se duplican lotes si se reenvía, máximo 100 lotes por petición, los totales se calculan solos.

## 3. Texto para pegarle a la IA

```
Vas a cargar ventas de ganado a GanApp.
Lee primero las instrucciones en: https://TU-SITIO.netlify.app/api/importar
Mi clave (header x-api-key): PEGA_AQUI_LA_CLAVE

Toma la información que te adjunto (Excel, fotos, PDF o texto), conviértela al JSON
del esquema y envíala primero con "dryRun": true. Muéstrame el resumen (lotes, cabezas,
total bruto y neto) y los datos dudosos. Solo cuando yo confirme, reenvía con "dryRun": false.
Si falta un dato (peso, precio, comprador), no lo inventes: pregúntame.
```

## 4. Después de importar

La app sincroniza con la hoja cada ~50 segundos; los lotes nuevos aparecen solos (o con el botón de sincronizar).
