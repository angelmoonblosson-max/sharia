# Privacidad de SharIA

SharIA se ejecuta en tu equipo. No hay servidores de SharIA, ni cuenta, ni
registro, ni telemetría. Esta página explica, sin letra pequeña, qué sale de tu
PC y qué no.

## Lo que se queda en tu equipo

- **Conversaciones**: se guardan en memoria mientras el servidor está encendido
  (o en el archivo de sesiones si activas la persistencia). Nunca se envían a
  SharIA.
- **Memoria persistente** (`memory.json`): los datos que le pides recordar.
- **Tareas programadas** (`jobs.json`): prompts, fechas e historial.
- **Archivos, capturas, imágenes, vídeos y música** creados por el agente:
  quedan en `~/IA` (o en la carpeta que configures).
- **Registro de uso** (`usage.json`): solo tokens y coste estimado. No guarda el
  texto de los mensajes.
- **Claves** (`.env`): se leen en local y nunca se envían a SharIA.

## Lo que sale de tu equipo (y solo si lo pides)

| Destino | Qué se envía | Cuándo |
|---|---|---|
| Proveedor de IA (Google Gemini, OpenAI, Groq, Ollama u otro compatible) | El texto de la conversación, los archivos que adjuntas y las definiciones de herramientas | En cada mensaje que envías al chat o al agente |
| Internet | URLs que abres, búsquedas y descargas que pides | Cuando usas `web_search`, `fetch_url`, `http_request` o `download_file` |
| GitHub | Una petición con la versión actual | Al comprobar actualizaciones (puedes desactivarlo con `UPDATE_ENABLED=false`) |

Con **Ollama local** nada de la conversación sale de tu red: el modelo se
ejecuta en tu propio PC.

## Lo que SharIA nunca hace

- No crea cuentas ni pide correo.
- No vende ni comparte datos.
- No incluye analítica, publicidad ni rastreadores.
- No envía tus archivos a SharIA: no existe tal servidor.
- No accede a tu pantalla, teclado ni archivos salvo que se lo pidas y, según el
  nivel de riesgo, lo autorices.

## Permisos y control

Cada acción del agente tiene un nivel de riesgo. Las peligrosas piden
autorización; las muy peligrosas exigen escribir `CONFIRMO`; las catastróficas
se bloquean siempre. Las tareas programadas se ejecutan sin nadie delante y por
eso **no pueden** hacer nada que requiera permiso.

Puedes borrar todo lo local en cualquier momento:

```bat
:: Windows
rmdir /s /q "%LOCALAPPDATA%\SharIA"
```

En Linux: `rm -rf ~/.local/share/SharIA`.

## Contacto

Las dudas o los fallos se reportan en
<https://github.com/angelmoonblosson-max/sharia/issues>. No incluyas claves ni
datos personales en el reporte.
