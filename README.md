# SharIA

Asistente de inteligencia artificial propio, construido **desde cero** sobre Node.js (sin frameworks ni dependencias externas) y conectado a **Google Gemini** o a cualquier API compatible con OpenAI (incluido **Ollama** local). Incluye servidor HTTP, autenticación, límites, memoria de conversación, streaming en tiempo real, compatibilidad con el SDK de OpenAI, una interfaz web de chat, un **Centro de control** del PC y un **agente local** que puede leer, escribir, ejecutar y organizar archivos. Se ejecuta con **`SharIA.exe`** en Windows y con **`sharia`** en Linux, sin consola.

## Descargar

**[⬇ Descargar SharIA-Setup.exe](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA-Setup.exe)** · **[Linux x86_64 (.tar.gz)](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA-Linux-x86_64.tar.gz)** · **[Linux ARM64 (.tar.gz)](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA-Linux-aarch64.tar.gz)** · **[ZIP portátil](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA.zip)** · **[Huellas SHA-256](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SHA256SUMS.txt)** · **[Privacidad](docs/PRIVACIDAD.md)** · **[Página web](https://angelmoonblosson-max.github.io/sharia/)**

El instalador de Windows es un único `.exe` e incluye la app, Node.js y ffmpeg. No hace falta instalar nada más:

1. Ejecuta **`SharIA-Setup.exe`**.
2. Sigue el asistente (no pide administrador).
3. Al terminar, se abre una ventana para pegar tu clave de [Google AI Studio](https://aistudio.google.com/apikey). La clave local de acceso ya no hay que escribirla: en el PC se conecta sola.

En **Linux** hay un paquete `.tar.gz` que también incluye Node.js y ffmpeg:

```bash
tar -xzf SharIA-Linux-x86_64.tar.gz
cd SharIA-Linux
./install.sh
```

El instalador de Linux no pide administrador: deja la app en `~/.local/share/SharIA`, crea el comando `sharia` y una entrada en el menú. La primera vez pide la clave de Gemini.

> SharIA se ejecuta en tu PC. GitHub solo aloja la descarga. El paquete público no contiene claves.

```
sharia/
├── SharIA.exe             # Ejecutable: arranca la app y abre el Centro de control
├── SharIA-Setup.exe       # Instalador único para Windows (recomendado)
├── SharIA.zip             # Paquete portátil (app + Node + ffmpeg)
├── SharIA-Linux-x86_64.tar.gz # Paquete para Linux (app + Node + ffmpeg)
├── crear-instalador.bat   # Crea/actualiza "SharIA-Setup.exe" con doble clic
├── crear-paquete.bat      # Crea/actualiza "SharIA.zip" con doble clic
├── src/
│   ├── server.mjs        # Servidor HTTP, rutas, auth, límites, SSE
│   ├── gemini.mjs        # Cliente de Gemini + fallback entre modelos
│   ├── agent.mjs         # Bucle del agente, herramientas y autorizaciones
│   ├── intent.mjs        # Distingue pregunta, orden y continuación
│   ├── safety.mjs        # Riesgo de cada acción: normal, peligroso, crítico o bloqueado
│   ├── tools.mjs         # Archivos, terminal, búsqueda y web
│   ├── pc.mjs            # Datos reales del PC para el Centro de control
│   ├── sessions.mjs      # Memoria de conversación con caducidad
│   ├── usage.mjs         # Contador de tokens y coste estimado por día
│   ├── update.mjs        # Comprobación, firma SHA-256/Ed25519 e instalación
│   ├── apply-update.mjs  # Instalador aparte con rollback automático
│   ├── openapi.mjs       # Especificación OpenAPI de la API
│   └── config.mjs        # Lectura de .env y configuración
├── public/
│   ├── index.html        # Interfaz web de chat
│   └── panel.html        # Centro de control del PC
├── assets/
│   └── ia.ico            # Icono de la app (generado)
├── scripts/
│   ├── launcher.cs       # Código del ejecutable
│   ├── launcher.manifest # Manifiesto (DPI, sin administrador)
│   ├── build-exe.ps1     # Compila "SharIA.exe"
│   ├── build-package.ps1 # Crea el ZIP portátil con todo incluido
│   ├── build-installer.ps1 # Crea el instalador "SharIA-Setup.exe"
│   ├── build-linux.ps1   # Crea "SharIA-Linux-x86_64.tar.gz"
│   ├── linux/            # Lanzador, instalador y desinstalador de Linux
│   ├── installer.iss     # Configuración de Inno Setup
│   ├── installer-readme.txt # Texto del asistente de instalación
│   ├── make-wizard.ps1   # Genera las imágenes del instalador
│   ├── publish-release.ps1 # Publica instalador y ZIP en GitHub
│   ├── build-app-update.mjs # Crea y firma la actualización pequeña
│   ├── make-update-key.mjs # Genera el par de claves Ed25519
│   ├── check-models.mjs  # Diagnóstico: qué modelos funcionan con tu clave
│   ├── stop-server.ps1   # Cierre real del proceso
│   ├── make-icon.ps1     # Genera el icono .ico
│   ├── install.ps1       # Crea los accesos directos al .exe
│   └── uninstall.ps1     # Los elimina
├── .env                  # Secretos (NO compartir, NO subir a git)
├── test.mjs              # Pruebas de extremo a extremo (API, agente, seguridad)
├── test-providers.mjs    # Pruebas del adaptador OpenAI-compatible y del enrutador
├── test-autonomy.mjs     # Pruebas de memoria persistente y tareas programadas
├── test-endpoints.mjs    # Integración de /v1/memory y /v1/tasks con servidor real
├── instalar.bat          # Instala SharIA como programa (doble clic)
├── desinstalar.bat       # Quita los accesos directos
└── start.bat             # Arranque con consola visible (modo desarrollo)
```

---

## 0. El ejecutable (recomendado)

**`SharIA.exe`** es un programa nativo de Windows (sin ventana negra). Al hacer doble clic:

1. Comprueba si el motor ya está encendido.
2. Si no lo está, lo arranca en segundo plano (Node.js).
3. Espera a que responda y abre el **Centro de control** en una ventana propia de Chrome/Edge (`--app`, sin pestañas ni barra de direcciones).

No hay que abrir una terminal ni escribir comandos.

**Instalarlo en el escritorio y en Inicio:** doble clic en `instalar.bat`. Crea:

| En el escritorio | Qué hace |
|---|---|
| **SharIA** | Abre `SharIA.exe`: arranca el motor si hace falta y muestra el Centro de control |
| **Detener SharIA** | Ejecuta `SharIA.exe --stop`: apaga el servidor y avisa con un mensaje que se cierra solo |

También queda en el menú Inicio (pulsa `Windows`, escribe `SharIA`) y activa el arranque con Windows: SharIA se inicia en segundo plano y la clave se conecta sola, sin ventanas.

**Opciones del ejecutable**

```bat
"SharIA.exe"            :: Centro de control (lo normal)
"SharIA.exe" --chat     :: Abre directamente el chat
"SharIA.exe" --key      :: Muestra la clave local de acceso (API_ACCESS_KEY)
"SharIA.exe" --startup  :: Arranque silencioso: motor listo y clave conectada (lo que se ejecuta al iniciar sesión)
"SharIA.exe" --welcome  :: Muestra la clave y deja el motor listo (manual)
"SharIA.exe" --mobile   :: Abre SharIA en el celular por Wi-Fi (QR) y recuerda el modo
"SharIA.exe" --local    :: Vuelve a modo solo PC y desactiva el modo móvil guardado
"SharIA.exe" --stop     :: Detiene el servidor
"SharIA.exe" --no-open  :: Arranca el motor sin abrir el navegador (diagnóstico)
```

- Se puede abrir varias veces: si ya está en marcha, solo trae la ventana, no duplica el servidor.
- La primera vez te pedirá tu nombre (pantalla *Personaliza tu experiencia*). La clave `API_ACCESS_KEY` se rellena sola en este PC: verás **Conectado automáticamente** en lugar del campo de clave.
- **Al iniciar sesión en Windows** SharIA arranca sola en segundo plano y la clave se conecta automáticamente: no aparece ninguna ventana ni hay que escribir nada. Si quieres verla o copiarla, usa **Inicio → SharIA → Ver mi clave**.
- El icono es el mismo logo `///` de la interfaz, generado por `scripts/make-icon.ps1`.
- Para que se abra sola al encender el equipo: `scripts\autostart-on.bat` (y `scripts\autostart-off.bat` para deshacerlo). El instalador lo activa por defecto.
- Para quitarla del escritorio y del menú Inicio: `desinstalar.bat`. Tus archivos y conversaciones no se tocan.

**Recompilar el ejecutable** (si cambias el lanzador o el icono):

```bat
powershell -ExecutionPolicy Bypass -File scripts\build-exe.ps1
```

Usa el compilador de C# que ya trae Windows (.NET Framework 4.x); no descarga nada. Si algo no arranca, el programa lo dice con un aviso y el motivo real está en `server-live.err`.

---

## 0.1 Instalador .exe (lo más fácil)

**`SharIA-Setup.exe`** es un único archivo de unos 78 MB que instala SharIA sin pedir administrador. Dentro van la app, Node.js y ffmpeg.

1. Doble clic en **`SharIA-Setup.exe`**.
2. Sigue el asistente. Por defecto deja activado **Iniciar SharIA con Windows** (conexión automática, sin ventanas); puedes desmarcarlo. SharIA queda lista en segundo plano y se conecta sola.
3. Al terminar, SharIA se abre y te pide tu clave de Gemini.

Crea los accesos **SharIA**, **Ver mi clave**, **Usar en el móvil**, **Modo solo PC**, **Acceso remoto**, **Detener SharIA**, **Configurar clave** y **Desinstalar SharIA**, y se instala en `%LOCALAPPDATA%\Programs\SharIA`. El desinstalador conserva tu `.env` por si vuelves a instalarla.

**Crear o actualizar el instalador** después de cambiar la app:

```bat
crear-instalador.bat
```

o `npm run build:setup`. Genera `dist\SharIA-Setup.exe` y lo copia a la raíz y al Escritorio. Necesita Inno Setup 6 (`winget install --id JRSoftware.InnoSetup -e --scope user`).

Para publicar el instalador y el ZIP en la Release de GitHub:

```bat
npm run publish:release
```

Sube los dos archivos y actualiza las notas con sus SHA-256.

### Quitar el aviso de SmartScreen (firma digital)

Windows muestra **“Windows protegió tu PC”** cuando el `.exe` no tiene una firma digital reconocida. Eso **no se puede desactivar desde el código**: se resuelve firmando `SharIA.exe` y `SharIA-Setup.exe` con un certificado de firma de código.

El proyecto ya está preparado para firmar automáticamente. Solo hay que darle un certificado:

```powershell
# Opción A: archivo .pfx
$env:SHARIA_SIGN_PFX = 'C:\ruta\sharia.pfx'
$env:SHARIA_SIGN_PFX_PASSWORD = 'tu-contraseña'

# Opción B: certificado instalado en el almacén del usuario
$env:SHARIA_SIGN_THUMBPRINT = 'ABCDEF012345...'
```

Después, cualquier `npm run build:setup` firma los ejecutables y comprueba la firma. Si no hay certificado, el build sigue funcionando y solo omite la firma.

Opciones para conseguir el certificado:

- **SignPath Foundation** (gratis para proyectos open source): hay que solicitarlo y conectar el repositorio. La integración ya está preparada en [`docs/SIGNPATH.md`](docs/SIGNPATH.md).
- **Certum Open Source Code Signing** (muy económico, también para open source).
- **Azure Trusted Signing** (unos 10 USD/mes; pide antigüedad de empresa y no está disponible para todos).
- **Certificado OV/EV normal** (unos 200–400 USD/año).

Aun firmado, SmartScreen puede tardar en ganar reputación con las primeras descargas; lo que desaparece es el “editor desconocido”. Se puede comprobar con:

```powershell
Get-AuthenticodeSignature dist\SharIA-Setup.exe
```

Guía paso a paso, requisitos y texto listo para la solicitud de **SignPath Foundation** (gratis): [`docs/FIRMA-DIGITAL.md`](docs/FIRMA-DIGITAL.md).

---

## 0.2 Descargarla en un ZIP (para otro PC o para guardarla)

En el **Centro de control** pulsa **Descargar app** (arriba a la derecha o al pie del menú). También puedes abrir `http://127.0.0.1:8787/descargar` o usar el archivo `SharIA.zip` de la carpeta del proyecto. Al crear el paquete también se copia al Escritorio.

El ZIP incluye **todo**: la app, `node.exe`, `ffmpeg`, `ffprobe`, tu configuración y las claves. **No hay que instalar Node.js ni ffmpeg.**

1. Descomprime el ZIP (clic derecho → *Extraer todo*) donde quieras.
2. Entra en la carpeta y abre **`SharIA.exe`**.
3. Opcional: doble clic en `instalar.bat` para crear los accesos directos y activar el arranque con Windows (la clave se conecta sola).

> **Importante:** el ZIP contiene tu `GEMINI_API_KEY`. No lo compartas tal cual. Si quieres pasárselo a otra persona, borra esa línea del archivo `.env` y que esa persona ponga su propia clave.

**Crear o actualizar el ZIP** después de cambiar la app:

```bat
crear-paquete.bat
```

o `npm run build:zip`. Genera `SharIA.zip` (unos 120 MB) y lo copia al Escritorio.

---

## 0.3 Linux (instalador .tar.gz)

**`SharIA-Linux-x86_64.tar.gz`** incluye la app, Node.js y ffmpeg. No hace falta instalar nada más, y tampoco pide administrador.

Requisitos: Linux **x86_64** con glibc 2.28 o superior (Ubuntu 20.04+, Debian 10+, Fedora 32+…) y un navegador. Para los avisos con ventana y el generador de imágenes local conviene tener `zenity` y Chrome/Chromium, pero no son obligatorios.

```bash
tar -xzf SharIA-Linux-x86_64.tar.gz
cd SharIA-Linux
./install.sh
```

El instalador:

1. Copia la app a `~/.local/share/SharIA` (conserva tu `.env` si reinstalas).
2. Genera tu clave local `API_ACCESS_KEY` si es la primera vez.
3. Te pide la clave de Gemini (o la deja para después con `sharia --config`).
4. Crea el comando `sharia` en `~/.local/bin` y una entrada en el menú de aplicaciones.
5. Deja un acceso directo en el escritorio si existe esa carpeta.

Comandos:

```bash
sharia              # Centro de control
sharia --chat       # Chat
sharia --mobile     # Modo móvil por Wi-Fi (QR); se recuerda tras reiniciar
sharia --local      # Vuelve a modo solo PC
sharia --remote     # Acceso privado desde cualquier sitio (Tailscale)
sharia --remote-off # Desactiva el acceso remoto
sharia --key        # Ver la clave local
sharia --config     # Cambiar la clave de Gemini
sharia --stop       # Detener el servidor
```

- En Linux el Centro de control del PC y algunas acciones concretas (captura de pantalla, procesos, portapapeles, brillo) siguen siendo funciones de Windows. El chat, el agente, la terminal, los archivos, el vídeo, la música, la voz, el móvil y la API funcionan en Linux.
- Si el firewall está activo, permite el puerto para el celular: `sudo ufw allow 8787/tcp` o `sudo firewall-cmd --add-port=8787/tcp`.
- Desinstalar: `~/.local/share/SharIA/uninstall.sh`. La carpeta `~/IA` y tus archivos no se borran.

**Crear o actualizar el paquete de Linux** (en Windows, con Python 3 instalado):

```bat
npm run build:linux
```

Genera `dist\SharIA-Linux-x86_64.tar.gz`. Descarga Node.js y ffmpeg de Linux una sola vez y los guarda en `dist\linux-cache`. Para ARM64 (Raspberry Pi, servidores Ampere, etc.) usa `npm run build:linux -- -Arch arm64` y se crea `dist\SharIA-Linux-aarch64.tar.gz`. El empaquetado es reproducible: el mismo contenido produce el mismo SHA-256 (fechas y propietarios fijos).

---

## 0.4 Usar SharIA en el celular (iPhone / Android)

SharIA se abre desde el celular por la Wi-Fi de casa, sin App Store y sin instalar nada en el teléfono.

1. En el PC, abre **Inicio → SharIA → Usar en el móvil** (o ejecuta `SharIA.exe --mobile`).
2. Windows puede pedir permiso para abrir el puerto 8787 la primera vez. Acepta.
3. Se abre una página con un **código QR** que apunta a la IP del PC (y, como respaldo, el nombre automático **http://sharia.TU_IP.sslip.io:8787/movil**). Escanea el QR con la cámara del celular: te lleva a la página de instalación.
4. En **iPhone/iPad**: Safari → **Compartir** → **Añadir a pantalla de inicio**. En **Android**: Chrome → menú **⋮** → **Instalar app** o **Añadir a pantalla de inicio**.
5. Si escaneaste el QR, el celular queda conectado solo: no hay que escribir ninguna clave. Si abres la dirección a mano, sí te pedirá la clave local (en el PC: **Inicio → SharIA → Ver mi clave**).

El enlace del QR se usa **una sola vez**: la app guarda el PC y, a partir de ahí, abre directamente el chat. Si el enlace caduca, no pasa nada mientras la clave ya esté guardada.

### App Android (APK)

En Android también puedes instalar SharIA como una **app normal** (no una pestaña del navegador):

1. Descarga el APK desde **[angelmoonblosson-max.github.io/sharia/apk/SharIA-Android.apk](https://angelmoonblosson-max.github.io/sharia/apk/SharIA-Android.apk)** (o desde la [última versión](https://github.com/angelmoonblosson-max/sharia/releases/latest)).
2. Abre el archivo en el celular y acepta «Instalar de origen desconocido» (Android lo pide porque la app no viene de Play Store).
3. La primera vez escribe o pega la dirección que muestra SharIA en el PC (por ejemplo `http://192.168.1.5:8787`, o el enlace del QR). La app guarda el PC y las siguientes veces abre sola el chat, sin volver a pedir nada.
4. Para cambiar la dirección o borrar la clave: botón **Atrás** cuando ya estás en la pantalla principal.

- La app recuerda dirección y clave, abre el chat a pantalla completa y permite subir archivos, usar el micrófono y descargar lo que genere.
- Si el PC no responde o la Wi-Fi cambia, muestra una pantalla con **Reintentar** y **Cambiar dirección** en lugar de quedarse en negro.
- Funciona con la IP de casa, con el dominio `sslip.io` o con la dirección de **Tailscale**; acepta cualquier dirección.
- La IA sigue corriendo en el PC: el móvil es la ventana. El PC tiene que estar encendido.
- Está firmada con una clave propia de SharIA, no con la de depuración: las versiones nuevas se instalan encima sin desinstalar.
- En iPhone/iPad no hay APK; usa la PWA del paso 4.

- El dominio se genera con la IP actual del PC (`sharia.TU_IP.sslip.io`) y siempre apunta a ella. Si el celular no lo abre (por ejemplo, sin internet), debajo del QR aparece la IP como respaldo.
- Los dos tienen que estar en la **misma Wi-Fi** y el PC encendido con SharIA abierta.
- `--mobile` reinicia el motor escuchando en la red local (`0.0.0.0`), abre el puerto 8787 en el firewall y **recuerda el modo**: al reiniciar el PC, SharIA vuelve a arrancar en modo móvil y el celular sigue entrando. Para volver a solo PC usa `SharIA.exe --local`.
- El puerto solo queda abierto mientras usas el modo móvil. No la actives en una **Wi-Fi pública** (cafetería, aeropuerto): en casa o en una red de confianza.

### Actualizaciones automáticas

- **Android (APK)**: la app consulta `https://angelmoonblosson-max.github.io/sharia/apk/latest.json` cada 6 horas (y al abrir). Si hay una versión nueva, la descarga sola, comprueba su **SHA-256** y abre el instalador de Android. El único toque que queda es **Instalar**, porque Android no permite saltárselo.
- La primera vez Android pedirá permitir **«Instalar apps desconocidas»** para SharIA. Si no lo permites, la app muestra un aviso con un botón a los Ajustes y continúa después sola.
- La actualización va firmada con la misma clave que la instalada: Android rechaza cualquier APK que no sea auténtico.
- **iPhone/iPad y PWA**: la app web se actualiza sola al abrir, porque el service worker pide primero la versión al PC y solo usa la caché si no hay conexión.
- Para publicar un APK nuevo: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\publish-apk.ps1`. Copia el APK a `apk\`, escribe el manifiesto con su hash y lo sube.

---

## 0.5 Usarla desde cualquier sitio (Tailscale)

La Wi-Fi de casa solo llega hasta la puerta. Para entrar desde el móvil en cualquier red (datos, trabajo, viaje) sin abrir puertos en el router, SharIA usa **Tailscale**: una red privada entre tus dispositivos.

1. Instala Tailscale (gratis) en el PC: <https://tailscale.com/download/windows>
2. Crea la cuenta e inicia sesión.
3. Instala Tailscale en el iPhone/Android y entra con la **misma cuenta**.
4. En el PC: **Inicio → SharIA → Acceso remoto** (o `SharIA.exe --remote`).
5. SharIA te dará una dirección HTTPS parecida a `https://tu-pc.tu-red.ts.net`. Ábrela en el móvil (con Tailscale activo) y añádela a la pantalla de inicio.

- La dirección es **privada**: solo los dispositivos conectados a tu cuenta de Tailscale pueden entrar. No se abre ningún puerto del router y el tráfico va cifrado.
- Si Tailscale avisa de que **HTTPS no está activado**, actívalo en su panel web (**DNS → HTTPS**) y vuelve a pulsar **Acceso remoto**.
- El PC tiene que estar encendido y SharIA arrancando con Windows (el modo móvil o local da igual: Tailscale llega al puerto local).
- Para desactivarlo: `SharIA.exe --remote-off`.
- En Linux: `sharia --remote` y `sharia --remote-off`.

---

## 0.6 Actualizaciones automáticas

A partir de la **1.4.0**, SharIA mira si hay una versión nueva al arrancar y cada 6 horas. Si la hay, aparece un aviso en el **Centro de control → Inicio** con el botón **Actualizar ahora**.

### Actualización pequeña firmada (1.5.0)

Cuando la versión nueva publica un manifiesto firmado, SharIA **no descarga el instalador completo** (unos 78 MB): baja solo la app (`SharIA-app-<versión>.tar.gz`, ~0,4 MB).

1. Descarga `update-manifest.json` y `update-manifest.json.sig` y verifica la **firma Ed25519** con la clave pública incluida en `src/update.mjs`. Si la firma no es válida, no se instala nada.
2. El manifiesto trae el SHA-256 de cada archivo (`src/`, `public/`, `assets/` y `package.json`). Se comprueban **todos antes de tocar nada**.
3. Tras verificar, se detiene el servidor, se guarda una copia de los archivos reemplazados en `%LOCALAPPDATA%\SharIA\backups` y se copia la versión nueva.
4. Se arranca la versión nueva y se comprueba `/health` durante 60 segundos.
5. Si no responde con la versión esperada, **se restaura la copia anterior** y SharIA vuelve sola a la versión que funcionaba. El resultado queda en `update-state.json` y se ve en el diagnóstico.

El proceso vive fuera del servidor (`src/apply-update.mjs`), así que puede deshacer la actualización incluso si la versión nueva no arranca.

### Instalador completo (respaldo)

1. Pulsa **Actualizar ahora** y confirma.
2. SharIA descarga el instalador y comprueba su **SHA-256** contra el que publica GitHub. Si no coincide, borra el archivo y no ejecuta nada.
3. El instalador se abre en modo silencioso, conserva tu `.env` y tus claves, y SharIA vuelve a arrancar sola en segundo plano (con el modo móvil que tuvieras guardado).
4. La página del panel se reconecta sola cuando el servidor nuevo está listo.

- En **Linux**, la actualización usa el `.tar.gz`, lo verifica y ejecuta el instalador incluido con `--prefix` en la misma carpeta, conservando `.env`.
- Las actualizaciones solo se pueden lanzar **desde el propio PC** (o desde un dispositivo de tu tailnet con Tailscale Serve). El teléfono por Wi-Fi no puede instalar nada.
- Si GitHub no publica una huella SHA-256 para un paquete, SharIA **no lo instala automáticamente**; muestra el enlace para descargarlo a mano. El script `publish-release.ps1` sube siempre `SHA256SUMS.txt`.
- Para desactivar las comprobaciones: `UPDATE_ENABLED=false` en `.env`.

### Firmar una versión nueva

La clave privada de firma está en `keys/update-signing-private.pem` y **no se sube al repositorio**. La pública está en `src/update.mjs`.

```bat
node scripts\make-update-key.mjs --print   :: ver la clave pública actual
node scripts\build-app-update.mjs          :: crea y firma el paquete pequeño
```

`publish-release.ps1` hace los dos pasos solo: construye el paquete, lo firma y sube `SharIA-app-<versión>.tar.gz`, `update-manifest.json` y `.sig` junto al instalador. **Guarda la clave privada**: sin ella no se pueden firmar versiones nuevas (la copia está en `ARCHIVO IMPORTANTE.txt`).

> La primera vez hay que instalar la 1.4.0 a mano: las versiones anteriores (1.3.3 y menores) no tienen el actualizador. A partir de la 1.4.0, las siguientes se instalan desde el panel.

---

## 1. Arrancar

**Opción A (Windows):** doble clic en **SharIA** (después de `instalar.bat`) o en `SharIA.exe`. Para ver la consola con los registros, usa `start.bat`.

**Opción B (terminal):**

```bat
cd C:\ruta\a\SharIA
npm start
```

Verás:

```
  Servidor:     http://127.0.0.1:8787
  Interfaz web: http://127.0.0.1:8787/
  Centro:       http://127.0.0.1:8787/panel
```

El programa **SharIA** abre directamente el **Centro de control** (`/panel`); desde ahí se entra al chat. También puedes abrir `http://127.0.0.1:8787` en el navegador. La primera vez aparece la pantalla **«Personaliza tu experiencia»**: nombre, idioma de las respuestas, país, jerga y tono. La clave `API_ACCESS_KEY` se rellena sola en el PC y se muestra como **Conectado automáticamente**; en el celular llega con el QR. A partir de ahí la IA adapta su forma de hablarte y todo queda guardado en tu navegador.

> No hace falta `npm install`: el proyecto usa solo módulos nativos de Node (fetch, http, crypto).

### Interfaz web

- **Barra lateral** con tus conversaciones recientes, búsqueda, título automático, borrado con deshacer y perfil al pie.
- **Chat tipo GPT**: mensajes del usuario a la derecha, respuestas a la izquierda, copiado con un clic y streaming en vivo.
- **Límite de uso arriba a la derecha**: peticiones restantes del minuto, con barra de progreso y renovación automática.
- **Personalización inicial** (sin menús de ajustes): idioma, país, jerga y tono. Se puede editar desde tu perfil o desde «Cambiar» en la pantalla de inicio.
- **Personalización total**: nombre, avatar, logotipo, personalidad (por ejemplo, «como un gatito»), color, luz, tipografía, menú y CSS propio. También fondo con foto propia (opacidad, desenfoque, oscurecido, ajuste y posición), un **diseñador con IA** que acepta fotos de referencia y una sección **La IA** para modelo, creatividad, longitud, emojis, voz, sonido y avisos. Se guarda en `ui.json` y también viste el móvil. Ver [docs/PERSONALIZACION.md](docs/PERSONALIZACION.md).
- **Adjuntar archivos** con el clip, arrastrando o pegando (imágenes, PDF, código, texto…). Se guardan en `uploads/` dentro de la carpeta de trabajo.
- **Interruptor Preguntar / Auto**: en *Preguntar* la IA te muestra cada acción y espera tu permiso; en *Auto* actúa sola dentro de su carpeta.
- **Actividad visible**: cada herramienta aparece con su resultado y su salida se puede desplegar.
- **Exportar / Importar chats**: botones al pie de la barra lateral. La exportación descarga un `.json` con todas tus conversaciones; la importación lo combina con las actuales (los chats con el mismo identificador se reemplazan).
- **Aviso al terminar**: si activas «Avisarme cuando termine» en tu perfil, el navegador lanza una notificación cuando la respuesta llega mientras estás en otra pestaña o aplicación.
- Las conversaciones se guardan en `localStorage`; no salen de tu equipo.

### Centro de control: uso, diagnóstico y API

- **Uso de la IA**: tarjeta en *Inicio* con los tokens de hoy, el coste estimado en dólares, el número de peticiones, los modelos usados y el histórico de los últimos 7 días. Se guarda en `%LOCALAPPDATA%\SharIA\usage.json` (Linux: `~/.local/state/SharIA/usage.json`).
- **Diagnóstico**: al final de *Inicio*, botones **Actualizar** y **Descargar**. Muestra versión, tiempo activo, memoria del proceso, rutas, estado de la actualización y las últimas 250 líneas del registro (`logs/sharia.log`, rotado a 2 MB). Solo responde desde el propio PC.
- **OpenAPI**: `GET /openapi.json` publica la especificación de la API para Postman, Insomnia o el SDK de OpenAI.

---

## 1.1. Agente local (control del PC)

La IA deja de ser un chat: recibe herramientas reales y trabaja en tu equipo como un asistente.

Las herramientas de archivos trabajan dentro de **`AGENT_WORKDIR`** (por defecto, la carpeta `IA` de tu propio usuario, por ejemplo `C:\Users\TU_USUARIO\IA`). Cualquier ruta fuera de esa carpeta se rechaza, incluso con `..` o rutas absolutas. La terminal (`run_command`) sí puede llegar a todo el equipo, porque para eso está el control real del PC; cada comando pasa por el motor de riesgo antes de ejecutarse.

Herramientas disponibles:

| Herramienta | Qué hace |
|---|---|
| `list_files` | Lista archivos y carpetas |
| `read_file` | Lee un archivo de texto |
| `write_file` / `append_file` | Crea o sobrescribe / añade |
| `edit_file` | Sustituye un fragmento exacto (ideal para código) |
| `delete_path` / `move_path` / `make_dir` | Borra, mueve/renombra y crea carpetas |
| `search_files` | Busca texto en todos los archivos |
| `run_command` | Ejecuta PowerShell en el equipo (empieza en la carpeta de trabajo) |
| `open_path` / `open_url` | Abre archivos o webs con la app predeterminada |
| `fetch_url` | Descarga el contenido de una URL |
| `system_info` | Sistema, CPU y su uso actual, memoria en uso/libre y tiempo encendido (una sola llamada) |

**Ver y controlar el equipo (nativo, sin Python)**

| Herramienta | Qué hace |
|---|---|
| `screenshot` | Captura la pantalla real y **devuelve la imagen al modelo** (la IA ve tu escritorio) |
| `mouse_move` / `click` / `scroll` | Ratón nativo; coordenadas en píxeles o fracciones `0-1` (`0.5, 0.5` = centro) |
| `type_text` | Escribe texto (acentos y emojis incluidos) y opcionalmente pulsa Enter |
| `press_key` | Teclas y combinaciones: `enter`, `tab`, `esc`, `ctrl+s`, `alt+tab`, `win+r`… |
| `list_windows` | Lista las ventanas abiertas con proceso y título |
| `focus_window` | Trae al frente la ventana que coincida con un título |
| `open_app` | Abre una aplicación y **la deja en primer plano** |
| `wait` | Espera a que una app cargue o responda |

**Crear, buscar y controlar el sistema**

| Herramienta | Qué hace |
|---|---|
| `generate_image` / `edit_image` / `view_image` | Crea, edita o analiza imágenes |
| `generate_video` | Monta un MP4 real con escenas, narración y música usando ffmpeg local |
| `speak` / `transcribe_audio` / `generate_music` | Voz, transcripción y música |
| `web_search` | Busca en internet con fuentes (Gemini o respaldo Bing RSS) |
| `http_request` / `download_file` | Llama a APIs y descarga archivos a la carpeta de trabajo |
| `system_control` | Apagar, reiniciar, suspender, hibernar, cerrar sesión o cancelar el apagado; volumen, teclas multimedia, bloqueo, portapapeles y notificaciones |
| `process_control` | Lista los procesos que más CPU o RAM consumen y cierra uno por PID o nombre |
| `self_edit` | Lista, lee, escribe, comprueba y reinicia el propio código de la IA |

Cuando la cuota gratuita de Gemini se agota, la IA no se queda sin respuesta: las imágenes usan un respaldo gratuito o un diseño tipográfico local, la música se compone con ffmpeg, la búsqueda usa Bing y el vídeo se monta igualmente con escenas locales.

El agente trabaja en bucle **plan → ejecutar → comprobar** (hasta 24 pasos) y verifica lo que hace con capturas: antes de actuar para situarse y después para confirmar que el clic o el texto salieron bien.

**Respuestas rápidas (automático)**

El chat elige el camino más corto según el mensaje, sin que tengas que tocar nada:

- **Charla y preguntas simples** → responde el modelo ligero (`FAST_MODEL`) sin herramientas, con un prompt mínimo y los datos reales del equipo ya incluidos. Suele contestar en ~1 s; la interfaz lo marca como **Rápido**.
- **Datos del equipo** (RAM, CPU, ventanas, archivos, captura) → agente reducido con solo herramientas de lectura (`system_info`, `list_windows`, `list_files`, `read_file`, `search_files`, `screenshot`). Una o dos llamadas en vez del bucle completo.
- **Acciones reales** (crear, abrir, borrar, ejecutar, imagen, vídeo…) → agente completo con las 37 herramientas, permiso de lectura automática y autorización solo para lo sensible.

`system_info` devuelve en una sola llamada el uso de CPU, la memoria en uso/libre y el tiempo encendido, para que la IA no tenga que encadenar comandos. Si un modelo devuelve `429`/`503`, se aparta durante un minuto y se usa el siguiente sin volver a esperar por él.

**Modos de permiso**

- **Preguntar** (por defecto): el servidor pausa el agente solo para acciones sensibles y la interfaz muestra una tarjeta con la acción exacta y los botones **Permitir**, **Denegar** y **Permitir siempre**. Leer datos del equipo, listar ventanas o abrir archivos en modo lectura no piden permiso (`AGENT_AUTO_LOW_RISK`).
- **Modo peligroso** (abajo a la derecha del chat): la IA ejecuta sin preguntar las acciones normales. Aun así, lo peligroso (apagar, borrar, matar procesos) pide permiso, y lo **muy peligroso** exige escribir `CONFIRMO` en la tarjeta, aunque el modo sea automático.
- **Muy peligroso**: tocar `C:\Windows`, `System32`, el registro, cuentas de usuario, permisos del sistema, procesos vitales o comandos ofuscados. La tarjeta se vuelve roja, explica el motivo y no deja continuar con un simple clic.

Hay un tercer nivel que no se pregunta: **bloqueado**. Formatear discos (`format`, `diskpart`), cambiar el arranque (`bcdedit`), borrar copias de seguridad (`vssadmin delete`) o desactivar Defender/firewall se rechazan siempre, también en modo peligroso. SharIA no ejecuta acciones que puedan dejar el equipo inservible o sin protección.

---

## 2. Autenticación

Todas las rutas `/v1/*` exigen una de estas cabeceras:

```http
x-api-key: sk-local-...
```

o

```http
Authorization: Bearer sk-local-...
```

La clave está en `.env` (`API_ACCESS_KEY`). Si alguna vez se filtra, cámbiala ahí y reinicia. `/health` es la única ruta pública.

Además hay un límite de **60 peticiones por minuto por IP** (configurable).

---

## 3. Endpoints

### `GET /health`
Estado del servicio. No requiere clave.

### `GET /v1/models`
Lista los modelos de texto disponibles con la clave.

```bash
curl -H "x-api-key: TU_CLAVE" http://127.0.0.1:8787/v1/models
```

### `GET /v1/usage`
Uso del límite de peticiones de tu IP (la interfaz lo consulta para el indicador superior).

```json
{
  "limit": 60,
  "used": 3,
  "remaining": 57,
  "windowSeconds": 60,
  "resetsInSeconds": 42
}
```

### `GET /v1/usage/today`
Tokens consumidos hoy y coste estimado. El servidor lo alimenta con cada respuesta del modelo (chat, agente y API compatible con OpenAI).

```json
{
  "today": {
    "day": "2026-12-07",
    "promptTokens": 1820,
    "completionTokens": 640,
    "totalTokens": 2460,
    "requests": 9,
    "models": { "gemini-3.5-flash": { "promptTokens": 1820, "completionTokens": 640, "requests": 9 } },
    "costUsd": 0.0021
  },
  "last7Days": [{ "day": "2026-12-07", "totalTokens": 2460, "requests": 9, "costUsd": 0.0021 }],
  "prices": { "inputPerMillion": 0.3, "outputPerMillion": 2.5, "currency": "USD" },
  "dailyLimit": 0,
  "remaining": null
}
```

### `GET /diagnostics`
Estado del servidor para soporte: versión, tiempo activo, memoria, rutas, última comprobación de actualización, uso del día y las últimas 250 líneas del registro. **Solo responde desde el propio PC** (loopback); desde el móvil devuelve 403.

### `GET /openapi.json`
Especificación OpenAPI 3.1 de toda la API, lista para importar en Postman, Insomnia o generar un cliente.

### `GET /v1/agent`
Estado del agente local, su carpeta y sus herramientas.

```json
{
  "enabled": true,
  "workdir": "C:\\Users\\TU_USUARIO\\IA",
  "autoApprove": false,
  "allowShell": true,
  "maxSteps": 10,
  "tools": [{ "name": "write_file", "description": "…" }]
}
```

### `POST /v1/agent`
Igual que `/v1/chat` pero con herramientas reales y streaming de actividad.

```bash
curl -X POST http://127.0.0.1:8787/v1/agent ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"mode\":\"auto\",\"messages\":[{\"role\":\"user\",\"content\":\"Crea hola.txt con 'Hola' y ejecútalo\"}]}"
```

Eventos SSE:

```
data: {"type":"start","model":"gemini-3.5-flash","mode":"auto","workdir":"C:\\Users\\TU_USUARIO\\IA"}
data: {"type":"delta","text":"Voy a crear el archivo…"}
data: {"type":"tool","phase":"start","id":"tool_1a2b","summary":"Escribir hola.txt","risk":"medium"}
data: {"type":"approval","approval":{"id":"ap_9f3c","summary":"Escribir hola.txt","risk":"medium"}}
data: {"type":"tool","phase":"result","id":"tool_1a2b","ok":true,"output":"Archivo escrito…"}
data: {"type":"done","steps":2,"usage":{...},"activity":[...]}
data: [DONE]
```

Campo `mode`: `auto` (sin permisos) o `confirm` (pide autorización). Campo `attachments`: `[{ "path": "uploads/…" }]` con archivos subidos previamente.

### `POST /v1/agent/approve`
Responde a una tarjeta de permiso mientras el stream sigue abierto.

```json
{ "id": "ap_9f3c", "decision": "allow" }
```

`decision` puede ser `allow` o `deny`. Responde `{ "ok": true }` si la autorización seguía pendiente.

### `POST /v1/files`
Sube un archivo (JSON con base64) a `uploads/` dentro de la carpeta de trabajo. Límite: 25 MB.

```json
{
  "name": "informe.pdf",
  "mime": "application/pdf",
  "data": "JVBERi0xLjQK…"
}
```

Devuelve `{ "path": "uploads/20261124…-informe.pdf", "name": "informe.pdf", "size": 123456 }`. Las imágenes y PDF se envían al modelo como contenido nativo.

### `GET /panel`
Centro de control del equipo. Página independiente del chat con módulos de **Inicio** (resumen real del PC), **Rendimiento**, **Archivos**, **Componentes**, **Procesos**, **Red**, **Pantalla** y **La IA**. Usa la misma clave local del chat para los endpoints `/pc/*`; en el propio PC se conecta sola y solo muestra la pantalla de clave si se abre desde otro dispositivo sin el QR.

### `GET /update/check` y `POST /update/apply`
Comprueban y aplican actualizaciones. Exigen `x-api-key` y **solo funcionan desde el propio PC** (`403` desde la red local). `GET /update/check` devuelve la versión instalada, la última, las notas y la huella SHA-256; `?force=1` ignora la caché de 10 minutos. `POST /update/apply` descarga el paquete, verifica la huella, lo borra si no coincide y lanza el instalador en silencio. No acepta una URL del cliente: siempre usa la Release de GitHub configurada en `UPDATE_REPO`.

### `GET /movil` y `GET /movil/info`
Página para usar SharIA desde el celular: muestra la dirección de la red local, un **dominio automático** (`sharia.TU_IP.sslip.io`) y un **código QR**, con instrucciones para añadirla a la pantalla de inicio en iPhone/iPad y Android. El QR abre la propia página de instalación (`installUrl`), no el chat. `/movil/info` devuelve la URL LAN, la URL de instalación, el dominio, la IP, el puerto y si el motor está escuchando en toda la red (`lan`). Solo tiene sentido con `HOST=0.0.0.0` (lo activa `SharIA.exe --mobile`).

### Endpoints `/pc/*` (centro de control)
Todos requieren `x-api-key` (`401` sin clave).

| Ruta | Qué hace |
|---|---|
| `GET /pc/overview` | Resumen: Windows, CPU, RAM, volúmenes y accesos rápidos |
| `GET /pc/performance` | CPU total y por núcleo, memoria y tiempo encendido |
| `GET /pc/components` | Placa, BIOS, CPU, módulos de RAM, GPU, discos, monitores y batería |
| `GET /pc/processes?sort=cpu\|memory&limit=40` | Procesos con CPU, memoria y ruta; incluye el `total` real |
| `GET /pc/files?dir=RUTA` | Contenido de una carpeta (solo lectura) |
| `GET /pc/preview?file=RUTA` | Texto, imagen o audio/vídeo listo para la vista previa |
| `GET /pc/network` | Adaptadores, IP, MAC, puerta de enlace, DNS y perfiles Wi-Fi |
| `GET /pc/screenshot` | Captura real de la pantalla |
| `POST /pc/open` | Abre `{ "path": "…" }` o lo muestra en Explorer con `"reveal": true` |
| `POST /pc/kill` | Cierra un proceso `{ "pid": 1234 }` (los procesos del sistema están protegidos) |
| `POST /pc/lock` | Bloquea la sesión de Windows |

```bash
curl -H "x-api-key: TU_CLAVE" "http://127.0.0.1:8787/pc/performance"
```

### `GET /media/<ruta>`
Sirve las imágenes, audios y vídeos generados dentro de `AGENT_WORKDIR/media`. No pide clave, pero está confinado a esa carpeta (`403` si intenta salir) y admite `Range` para reproducir vídeo.

### `POST /v1/chat`
Chat con memoria opcional y streaming.

```bash
curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" ^
  -H "x-api-key: TU_CLAVE" ^
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Hola, ¿quién eres?\"}]}"
```

Respuesta:

```json
{
  "id": "chat_5f1c…",
  "object": "chat.completion",
  "model": "gemini-3.5-flash",
  "text": "Soy tu API de IA local…",
  "finishReason": "STOP",
  "usage": { "promptTokens": 8, "completionTokens": 42, "totalTokens": 50 },
  "latencyMs": 830
}
```

### `POST /v1/chat/completions`
Compatible con el SDK de OpenAI (`stream`, `messages`, `max_tokens`, `temperature`…).

```python
# pip install openai
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8787/v1", api_key="TU_CLAVE")
stream = client.chat.completions.create(
    model="gemini-3.5-flash",
    messages=[{"role": "user", "content": "Hola"}],
    stream=True,
)
for chunk in stream:
    print(chunk.choices[0].delta.content or "", end="")
```

```js
// JavaScript
import OpenAI from "openai";

const client = new OpenAI({ baseURL: "http://127.0.0.1:8787/v1", apiKey: "TU_CLAVE" });
const res = await client.chat.completions.create({
  model: "gemini-3.5-flash",
  messages: [{ role: "user", content: "Hola" }],
});
console.log(res.choices[0].message.content);
```

---

## 4. Parámetros de `POST /v1/chat`

| Campo | Tipo | Descripción |
|---|---|---|
| `messages` | array (**obligatorio**) | `[{ role: "user" \| "assistant" \| "system", content: "…" }]` |
| `model` | string | Modelo a usar. Por defecto `DEFAULT_MODEL` |
| `system` | string | Instrucciones de sistema (alternativa a un mensaje `system`) |
| `temperature` | number 0–2 | Creatividad |
| `maxTokens` | integer 1–65536 | Longitud máxima de la respuesta |
| `topP` / `topK` | number / integer | Muestreo alternativo |
| `thinking` | boolean | Activa el razonamiento profundo (más lento) |
| `thinkingBudget` | integer −1–32768 | Presupuesto de razonamiento (0 = desactivado, −1 = dinámico) |
| `stream` | boolean | Devuelve la respuesta por SSE en tiempo real |
| `sessionId` | string | Activa memoria de conversación |
| `reset` | boolean | Borra el historial de esa `sessionId` antes de responder |

### Memoria de conversación

```bash
curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"sessionId\":\"mia-1\",\"messages\":[{\"role\":\"user\",\"content\":\"Mi color favorito es el azul\"}]}"

curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"sessionId\":\"mia-1\",\"messages\":[{\"role\":\"user\",\"content\":\"¿Cuál es mi color favorito?\"}]}"
```

Las sesiones viven en memoria, caducan a los 60 minutos y se guardan solo mientras el servidor está encendido. Para memoria permanente, persiste el array `messages` en tu aplicación.

### Streaming (SSE)

```js
const res = await fetch("http://127.0.0.1:8787/v1/chat", {
  method: "POST",
  headers: { "content-type": "application/json", "x-api-key": "TU_CLAVE" },
  body: JSON.stringify({ messages: [{ role: "user", content: "Cuenta un chiste" }], stream: true }),
});

const reader = res.body.getReader();
const decoder = new TextDecoder();
while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  process.stdout.write(decoder.decode(value, { stream: true }));
}
```

Eventos:

```
data: {"type":"start","model":"gemini-3.5-flash",...}
data: {"type":"delta","text":"Había una vez…"}
data: {"type":"done","finishReason":"STOP","usage":{...}}
data: [DONE]
```

---

## 5. Configuración (`.env`)

| Variable | Por defecto | Descripción |
|---|---|---|
| `GEMINI_API_KEY` | — | Clave del proveedor (Google AI Studio) |
| `AI_PROVIDER` | `auto` | `auto`, `gemini`, `openai` u `ollama` |
| `OPENAI_API_KEY` | — | Clave de OpenAI o de cualquier API compatible |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Dirección compatible (LM Studio, OpenRouter…) |
| `OPENAI_MODEL` | `gpt-4o-mini` | Modelo cuando `AI_PROVIDER=openai` |
| `OPENAI_FALLBACK_MODELS` | — | Modelos de reserva separados por comas |
| `GROQ_API_KEY` | — | Clave de Groq (se añade a `auto`) |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Modelo de Groq |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434/v1` | API local de Ollama |
| `OLLAMA_MODEL` | `llama3.1:8b` | Modelo local |
| `API_ACCESS_KEY` | — | Clave que deben enviar tus clientes |
| `HOST` | `127.0.0.1` | Interfaz de escucha. `0.0.0.0` la expone en la red local |
| `PORT` | `8787` | Puerto |
| `DEFAULT_MODEL` | `gemini-3.5-flash` | Modelo por defecto |
| `FAST_MODEL` | `gemini-3.5-flash-lite` | Modelo ligero para charla, preguntas simples y datos del equipo |
| `FALLBACK_MODELS` | `gemini-3.5-flash-lite,gemini-3-flash-preview` | Modelos de reserva si el principal falla |
| `THINKING_BUDGET` | `0` | Razonamiento por defecto (0 = rápido) |
| `RATE_LIMIT_PER_MIN` | `60` | Límite por IP |
| `REQUEST_TIMEOUT_MS` | `120000` | Tiempo máximo por petición |
| `MAX_BODY_BYTES` | `1048576` | Tamaño máximo del cuerpo |
| `SESSION_TTL_MIN` | `60` | Caducidad de sesiones |
| `MAX_SESSIONS` | `200` | Sesiones simultáneas |
| `CORS_ORIGIN` | `*` | Orígenes permitidos (lista separada por comas o `*`) |
| `AGENT_ENABLED` | `true` | Activa el agente local y sus herramientas |
| `AGENT_WORKDIR` | `~/IA` | Carpeta única donde puede leer y escribir |
| `AGENT_AUTO_APPROVE` | `false` | `true` = actúa sin pedir permiso por defecto |
| `AGENT_AUTO_LOW_RISK` | `true` | Las herramientas de solo lectura no piden permiso en modo Preguntar |
| `AGENT_ALLOW_SHELL` | `true` | Permite ejecutar comandos (PowerShell) |
| `AGENT_ALLOW_INPUT` | `true` | Permite capturas, ratón y teclado (`false` = solo archivos) |
| `AGENT_MAX_STEPS` | `24` | Máximo de pasos modelo→herramienta por petición |
| `AGENT_APPROVAL_TIMEOUT_MIN` | `10` | Minutos que espera una autorización |
| `UPLOAD_MAX_BYTES` | `26214400` | Tamaño máximo por archivo subido |
| `UPDATE_ENABLED` | `true` | Comprueba si hay versiones nuevas en GitHub |
| `UPDATE_REPO` | `angelmoonblosson-max/sharia` | Repositorio del que se leen las Releases |
| `UPDATE_CHANNEL` | `stable` | `stable` (última Release estable) o `beta` (incluye versiones preliminares) |
| `UPDATE_CHECK_MINUTES` | `360` | Cada cuántos minutos se vuelve a comprobar |
| `PRICE_INPUT_PER_M` | `0.30` | Precio orientativo por millón de tokens de entrada (USD) para el medidor |
| `PRICE_OUTPUT_PER_M` | `2.50` | Precio orientativo por millón de tokens de salida (USD) para el medidor |
| `DAILY_TOKEN_LIMIT` | `0` | Tope diario de tokens (`0` = sin límite); al alcanzarlo responde 429 |
| `SHARIA_DATA_DIR` | `%LOCALAPPDATA%\SharIA` | Carpeta de datos que sobrevive a las actualizaciones (logs, uso, memoria y tareas) |

Si un modelo está saturado (`503`), sin cupo (`429`) o retirado (`404`), la API prueba automáticamente los `FALLBACK_MODELS` y te informa del modelo real que respondió en el campo `model`.

### Otros proveedores: OpenAI, Groq y Ollama

SharIA ya no depende de una sola nube. `AI_PROVIDER` decide qué se usa:

| `AI_PROVIDER` | Comportamiento |
|---|---|
| `auto` (por defecto) | Empieza con Gemini y, si no responde (cupo, saturación o error), pasa solo al siguiente proveedor configurado: OpenAI, Groq u Ollama. |
| `gemini` | Solo Gemini. |
| `openai` | Solo la API compatible con OpenAI que indiques. |
| `ollama` | Solo el modelo local de Ollama. |

**OpenAI o cualquier API compatible** (LM Studio, OpenRouter, DeepSeek…):

```env
AI_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
# OPENAI_FALLBACK_MODELS=gpt-4.1-mini
```

**Groq** (muy rápido y con plan gratuito):

```env
GROQ_API_KEY=gsk_...
GROQ_MODEL=llama-3.3-70b-versatile
```

Groq se añade automáticamente a la cadena de `auto` cuando hay clave.

**Ollama local** (sin internet, sin cuota y sin enviar nada fuera):

```bat
ollama pull llama3.1:8b
ollama serve
```

SharIA detecta Ollama al arrancar (puerto 11434). Si quieres forzarlo:

```env
AI_PROVIDER=ollama
OLLAMA_MODEL=llama3.1:8b
```

Notas honestas:

- El medidor de tokens usa los precios de `PRICE_INPUT_PER_M` / `PRICE_OUTPUT_PER_M`; ajústalos si usas otro proveedor.
- Las herramientas de imagen, vídeo y voz siguen usando Gemini (o sus respaldos locales); el chat y el agente funcionan con cualquier proveedor.
- Con `auto`, si Gemini falla a mitad de una respuesta ya empezada no se repite el turno en otro proveedor (evita respuestas duplicadas): el siguiente mensaje sí usa el proveedor disponible.

### Memoria persistente y tareas programadas

SharIA recuerda lo que le pides y puede trabajar sola a una hora concreta. Todo se guarda en `SHARIA_DATA_DIR` (`memory.json` y `jobs.json`) y sobrevive a reinicios y actualizaciones.

En la interfaz web, los botones **Memoria** y **Tareas** de la barra lateral abren un panel para añadir, pausar y borrar sin escribir comandos.

- **Memoria**: di «recuerda que…», «ten en cuenta…» o «no olvides…». El agente lo guarda con `memory_save` y lo consulta con `memory_search` / `memory_list`. También puedes gestionarla por API:

```bat
curl -H "x-api-key: TU_CLAVE" http://127.0.0.1:8787/v1/memory
curl -X POST -H "x-api-key: TU_CLAVE" -H "content-type: application/json" ^
     -d "{\"text\":\"Mi proyecto se llama SharIA\"}" http://127.0.0.1:8787/v1/memory
```

- **Tareas**: «cada lunes a las 9 resúmeme las noticias» o «recuérdame el 24 a las 18:00». Se programan con `schedule_task` (fecha ISO o cron de 5 campos) y se gestionan con `list_tasks` / `cancel_task` o por API (`/v1/tasks`).

```bat
curl -X POST -H "x-api-key: TU_CLAVE" -H "content-type: application/json" ^
     -d "{\"name\":\"Resumen\",\"when\":\"0 9 * * 1\",\"prompt\":\"Resume las noticias de la semana\"}" ^
     http://127.0.0.1:8787/v1/tasks
```

Las tareas se ejecutan **sin nadie delante**: por seguridad, cualquier acción que pediría permiso se deniega. No pueden apagar el equipo, borrar archivos ni cambiar el sistema. Si una tarea las necesita, termina explicando qué debe hacer el usuario.

### Privacidad

SharIA no tiene servidores propios ni telemetría. Las conversaciones, la memoria, las tareas y los archivos se quedan en tu PC; solo sale lo que envías al proveedor de IA que elijas. Detalles completos en [`docs/PRIVACIDAD.md`](docs/PRIVACIDAD.md).

---

## 6. Comprobar modelos

El catálogo de Google cambia a menudo. Este comando prueba **una llamada real** con cada modelo y te dice cuáles funcionan con tu clave:

```bat
npm run check
```

O con modelos concretos:

```bat
node scripts/check-models.mjs gemini-3.5-flash gemini-3.5-flash-lite gemini-3-flash-preview
```

---

## 7. Pruebas

```bat
npm test
npm run test:providers
npm run test:autonomy
npm run test:endpoints
```

Levanta el servidor si hace falta y verifica autenticación, modelos, chat, fallback, memoria, streaming, compatibilidad OpenAI, uso, agente local, herramientas de control del equipo, centro de control (`/panel` y `/pc/*`), medios protegidos, subida de archivos, personalización (fondo, preferencias de la IA y diseñador), autorizaciones, validaciones, salud y la lógica de actualizaciones (versiones, huellas SHA-256, firma Ed25519 del manifiesto, actualización pequeña y rollback). Las otras suites prueban sin red externa el adaptador OpenAI-compatible, el enrutador con fallback, la memoria persistente, el planificador de tareas (cron, fechas, reinicios y errores) y los endpoints reales de memoria, tareas y personalización en un puerto y una carpeta temporales. Resultado actual: **176/176**.

---

## 8. Seguridad

- El archivo `.env` contiene tus dos secretos y está en `.gitignore`. **Nunca lo subas a un repositorio ni lo pegues en chats públicos.**
- Por defecto el servidor escucha solo en `127.0.0.1`: nadie de fuera de tu PC puede usarlo.
- Si quieres usarlo desde el móvil en tu red local, cambia `HOST=0.0.0.0` y abre el puerto en el Firewall de Windows; en ese caso usa una clave larga y no lo expongas directamente a Internet (pon delante un túnel como Cloudflare Tunnel o Tailscale).
- Los límites de tamaño, tiempo y frecuencia están activos por defecto.
- **El agente puede modificar archivos y ejecutar comandos.** Las herramientas de archivos están confinadas a `AGENT_WORKDIR`, pero la terminal puede llegar al resto del equipo. Usa `Preguntar` (por defecto) si quieres revisar cada acción. `AGENT_AUTO_APPROVE=true` o el botón *Permitir siempre* agilizan lo normal, nunca lo muy peligroso.
- **También controla el ratón y el teclado de verdad.** Con `AGENT_ALLOW_INPUT=true` puede hacer clic y escribir en cualquier ventana abierta, exactamente como tú: no existe sandbox posible para eso. Si prefieres que solo mire, pon `AGENT_ALLOW_INPUT=false`: mantendrá las capturas de pantalla pero no podrá mover el ratón ni pulsar teclas.
- **Tres niveles de protección**: lo normal fluye; lo peligroso (apagar, borrar, matar procesos) pide permiso; lo muy peligroso (Windows, registro, cuentas, procesos vitales) exige escribir `CONFIRMO`. Formatear, reparticionar, cambiar el arranque o desactivar Defender/firewall se bloquea siempre.
- No expongas el servidor a Internet con el agente activo: cualquiera con la clave podría ejecutar comandos en tu PC. Si lo necesitas, usa `Preguntar` y una clave larga detrás de un túnel privado.

---

## 9. Problemas comunes

| Mensaje | Causa | Solución |
|---|---|---|
| `La API key del proveedor no es válida` | `GEMINI_API_KEY` incorrecta o sin permisos | Revísala en `.env` |
| `El modelo solicitado no existe` | Modelo retirado para cuentas nuevas (p. ej. `gemini-2.5-flash`) | Usa `npm run check` y ajusta `DEFAULT_MODEL` |
| `Límite de peticiones del proveedor alcanzado` | Cuota gratuita de Gemini agotada | Espera o activa facturación en Google AI Studio |
| `this model is currently experiencing high demand` | Saturación temporal del modelo | El fallback ya prueba otro modelo automáticamente |
| La respuesta se corta en preguntas largas | `maxTokens` bajo | Súbelo o deja que use el valor por defecto |

