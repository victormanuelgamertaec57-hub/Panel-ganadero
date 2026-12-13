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
| `IMPORT_API_KEY` | Una clave larga inventada por ti (mínimo 24 caracteres) |

4. Publicar el sitio otra vez (deploy). Para comprobar que quedó bien configurado, abre en el navegador o con terminal:
   `GANAPP_URL=https://TU-SITIO.netlify.app GANAPP_API_KEY=TU_CLAVE node scripts/importar-ia.mjs --salud`
   Debe responder `"ok": true` y `"hoja_accesible": true`. Si dice que no, el mensaje indica qué falta.

> La clave `IMPORT_API_KEY` es la llave de entrada: quien la tenga puede cargar lotes. No la publiques ni la pegues en chats públicos. Si se filtra, cámbiala en Netlify.

## 2. Cómo trabaja la IA (todo automático para el agente)

Una IA descubre sola cómo usar la ruta:

| Qué | Dónde | Clave |
|---|---|---|
| Instrucciones + esquema + ejemplo | `GET /api/importar` | no |
| Especificación OpenAPI 3.1 (ChatGPT Actions, n8n, etc.) | `GET /api/importar?formato=openapi` | no |
| Guía para agentes | `/llms.txt` | no |
| Estado del servidor y de la hoja | `GET /api/importar?salud=1` | sí |
| Validar o importar | `POST /api/importar` | sí (`x-api-key`) |

Flujo: `POST` con `"dryRun": true` (por defecto, no escribe) → revisar resumen → mismo JSON con `"dryRun": false`.

Reglas: todo o nada (si un lote falla no se guarda ninguno), los repetidos se omiten (reenviar es seguro), máximo 100 lotes por petición, los totales se calculan solos, la hoja se prepara sola (crea pestañas y encabezados que falten).

**Con terminal** (cualquier agente con Node): `node scripts/importar-ia.mjs lotes.json` valida; con `--aplicar` guarda. Divide solo en tandas de 100.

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

La app lee la hoja de Google cada ~50 segundos **mientras esté abierta y conectada** (Configuración → Conectar). Los lotes nuevos aparecen solos. La sesión de Google dura 1 hora: si vence, la app avisa y hay que pulsar "Conectar" otra vez. Los datos no se pierden: viven en la hoja.

## 5. Pruebas del proyecto

`npm test` corre 19 pruebas automáticas (la API, la capa de datos de la app y que lo que escribe la IA lo lea la app). Corre también `npm run lint` y `npm run build` antes de publicar.
