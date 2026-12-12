# SharIA

Asistente de inteligencia artificial propio, construido **desde cero** sobre Node.js (sin frameworks ni dependencias externas) y conectado a **Google Gemini** o a cualquier API compatible con OpenAI (incluido **Ollama** local). Incluye servidor HTTP, autenticaciÃ³n, lÃ­mites, memoria de conversaciÃ³n, streaming en tiempo real, compatibilidad con el SDK de OpenAI, una interfaz web de chat, un **Centro de control** del PC y un **agente local** que puede leer, escribir, ejecutar y organizar archivos. Se ejecuta con **`SharIA.exe`** en Windows y con **`sharia`** en Linux, sin consola.

## Descargar

**[â¬‡ Descargar SharIA-Setup.exe](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA-Setup.exe)** Â· **[Linux (.tar.gz)](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA-Linux-x86_64.tar.gz)** Â· **[ZIP portÃ¡til](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SharIA.zip)** Â· **[Huellas SHA-256](https://github.com/angelmoonblosson-max/sharia/releases/latest/download/SHA256SUMS.txt)** Â· **[PÃ¡gina web](https://angelmoonblosson-max.github.io/sharia/)**

El instalador de Windows es un Ãºnico `.exe` e incluye la app, Node.js y ffmpeg. No hace falta instalar nada mÃ¡s:

1. Ejecuta **`SharIA-Setup.exe`**.
2. Sigue el asistente (no pide administrador).
3. Al terminar, se abre una ventana para pegar tu clave de [Google AI Studio](https://aistudio.google.com/apikey). La clave local de acceso ya no hay que escribirla: en el PC se conecta sola.

En **Linux** hay un paquete `.tar.gz` que tambiÃ©n incluye Node.js y ffmpeg:

```bash
tar -xzf SharIA-Linux-x86_64.tar.gz
cd SharIA-Linux
./install.sh
```

El instalador de Linux no pide administrador: deja la app en `~/.local/share/SharIA`, crea el comando `sharia` y una entrada en el menÃº. La primera vez pide la clave de Gemini.

> SharIA se ejecuta en tu PC. GitHub solo aloja la descarga. El paquete pÃºblico no contiene claves.

```
sharia/
â”œâ”€â”€ SharIA.exe             # Ejecutable: arranca la app y abre el Centro de control
â”œâ”€â”€ SharIA-Setup.exe       # Instalador Ãºnico para Windows (recomendado)
â”œâ”€â”€ SharIA.zip             # Paquete portÃ¡til (app + Node + ffmpeg)
â”œâ”€â”€ SharIA-Linux-x86_64.tar.gz # Paquete para Linux (app + Node + ffmpeg)
â”œâ”€â”€ crear-instalador.bat   # Crea/actualiza "SharIA-Setup.exe" con doble clic
â”œâ”€â”€ crear-paquete.bat      # Crea/actualiza "SharIA.zip" con doble clic
â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ server.mjs        # Servidor HTTP, rutas, auth, lÃ­mites, SSE
â”‚   â”œâ”€â”€ gemini.mjs        # Cliente de Gemini + fallback entre modelos
â”‚   â”œâ”€â”€ agent.mjs         # Bucle del agente, herramientas y autorizaciones
â”‚   â”œâ”€â”€ intent.mjs        # Distingue pregunta, orden y continuaciÃ³n
â”‚   â”œâ”€â”€ safety.mjs        # Riesgo de cada acciÃ³n: normal, peligroso, crÃ­tico o bloqueado
â”‚   â”œâ”€â”€ tools.mjs         # Archivos, terminal, bÃºsqueda y web
â”‚   â”œâ”€â”€ pc.mjs            # Datos reales del PC para el Centro de control
â”‚   â”œâ”€â”€ sessions.mjs      # Memoria de conversaciÃ³n con caducidad
â”‚   â”œâ”€â”€ usage.mjs         # Contador de tokens y coste estimado por dÃ­a
â”‚   â”œâ”€â”€ update.mjs        # ComprobaciÃ³n, firma SHA-256/Ed25519 e instalaciÃ³n
â”‚   â”œâ”€â”€ apply-update.mjs  # Instalador aparte con rollback automÃ¡tico
â”‚   â”œâ”€â”€ openapi.mjs       # EspecificaciÃ³n OpenAPI de la API
â”‚   â””â”€â”€ config.mjs        # Lectura de .env y configuraciÃ³n
â”œâ”€â”€ public/
â”‚   â”œâ”€â”€ index.html        # Interfaz web de chat
â”‚   â””â”€â”€ panel.html        # Centro de control del PC
â”œâ”€â”€ assets/
â”‚   â””â”€â”€ ia.ico            # Icono de la app (generado)
â”œâ”€â”€ scripts/
â”‚   â”œâ”€â”€ launcher.cs       # CÃ³digo del ejecutable
â”‚   â”œâ”€â”€ launcher.manifest # Manifiesto (DPI, sin administrador)
â”‚   â”œâ”€â”€ build-exe.ps1     # Compila "SharIA.exe"
â”‚   â”œâ”€â”€ build-package.ps1 # Crea el ZIP portÃ¡til con todo incluido
â”‚   â”œâ”€â”€ build-installer.ps1 # Crea el instalador "SharIA-Setup.exe"
â”‚   â”œâ”€â”€ build-linux.ps1   # Crea "SharIA-Linux-x86_64.tar.gz"
â”‚   â”œâ”€â”€ linux/            # Lanzador, instalador y desinstalador de Linux
â”‚   â”œâ”€â”€ installer.iss     # ConfiguraciÃ³n de Inno Setup
â”‚   â”œâ”€â”€ installer-readme.txt # Texto del asistente de instalaciÃ³n
â”‚   â”œâ”€â”€ make-wizard.ps1   # Genera las imÃ¡genes del instalador
â”‚   â”œâ”€â”€ publish-release.ps1 # Publica instalador y ZIP en GitHub
â”‚   â”œâ”€â”€ build-app-update.mjs # Crea y firma la actualizaciÃ³n pequeÃ±a
â”‚   â”œâ”€â”€ make-update-key.mjs # Genera el par de claves Ed25519
â”‚   â”œâ”€â”€ check-models.mjs  # DiagnÃ³stico: quÃ© modelos funcionan con tu clave
â”‚   â”œâ”€â”€ stop-server.ps1   # Cierre real del proceso
â”‚   â”œâ”€â”€ make-icon.ps1     # Genera el icono .ico
â”‚   â”œâ”€â”€ install.ps1       # Crea los accesos directos al .exe
â”‚   â””â”€â”€ uninstall.ps1     # Los elimina
â”œâ”€â”€ .env                  # Secretos (NO compartir, NO subir a git)
â”œâ”€â”€ test.mjs              # 54 pruebas automÃ¡ticas de extremo a extremo
â”œâ”€â”€ instalar.bat          # Instala SharIA como programa (doble clic)
â”œâ”€â”€ desinstalar.bat       # Quita los accesos directos
â””â”€â”€ start.bat             # Arranque con consola visible (modo desarrollo)
```

---

## 0. El ejecutable (recomendado)

**`SharIA.exe`** es un programa nativo de Windows (sin ventana negra). Al hacer doble clic:

1. Comprueba si el motor ya estÃ¡ encendido.
2. Si no lo estÃ¡, lo arranca en segundo plano (Node.js).
3. Espera a que responda y abre el **Centro de control** en una ventana propia de Chrome/Edge (`--app`, sin pestaÃ±as ni barra de direcciones).

No hay que abrir una terminal ni escribir comandos.

**Instalarlo en el escritorio y en Inicio:** doble clic en `instalar.bat`. Crea:

| En el escritorio | QuÃ© hace |
|---|---|
| **SharIA** | Abre `SharIA.exe`: arranca el motor si hace falta y muestra el Centro de control |
| **Detener SharIA** | Ejecuta `SharIA.exe --stop`: apaga el servidor y avisa con un mensaje que se cierra solo |

TambiÃ©n queda en el menÃº Inicio (pulsa `Windows`, escribe `SharIA`) y activa el arranque con Windows: SharIA se inicia en segundo plano y la clave se conecta sola, sin ventanas.

**Opciones del ejecutable**

```bat
"SharIA.exe"            :: Centro de control (lo normal)
"SharIA.exe" --chat     :: Abre directamente el chat
"SharIA.exe" --key      :: Muestra la clave local de acceso (API_ACCESS_KEY)
"SharIA.exe" --startup  :: Arranque silencioso: motor listo y clave conectada (lo que se ejecuta al iniciar sesiÃ³n)
"SharIA.exe" --welcome  :: Muestra la clave y deja el motor listo (manual)
"SharIA.exe" --mobile   :: Abre SharIA en el celular por Wi-Fi (QR) y recuerda el modo
"SharIA.exe" --local    :: Vuelve a modo solo PC y desactiva el modo mÃ³vil guardado
"SharIA.exe" --stop     :: Detiene el servidor
"SharIA.exe" --no-open  :: Arranca el motor sin abrir el navegador (diagnÃ³stico)
```

- Se puede abrir varias veces: si ya estÃ¡ en marcha, solo trae la ventana, no duplica el servidor.
- La primera vez te pedirÃ¡ tu nombre (pantalla *Personaliza tu experiencia*). La clave `API_ACCESS_KEY` se rellena sola en este PC: verÃ¡s **Conectado automÃ¡ticamente** en lugar del campo de clave.
- **Al iniciar sesiÃ³n en Windows** SharIA arranca sola en segundo plano y la clave se conecta automÃ¡ticamente: no aparece ninguna ventana ni hay que escribir nada. Si quieres verla o copiarla, usa **Inicio â†’ SharIA â†’ Ver mi clave**.
- El icono es el mismo logo `///` de la interfaz, generado por `scripts/make-icon.ps1`.
- Para que se abra sola al encender el equipo: `scripts\autostart-on.bat` (y `scripts\autostart-off.bat` para deshacerlo). El instalador lo activa por defecto.
- Para quitarla del escritorio y del menÃº Inicio: `desinstalar.bat`. Tus archivos y conversaciones no se tocan.

**Recompilar el ejecutable** (si cambias el lanzador o el icono):

```bat
powershell -ExecutionPolicy Bypass -File scripts\build-exe.ps1
```

Usa el compilador de C# que ya trae Windows (.NET Framework 4.x); no descarga nada. Si algo no arranca, el programa lo dice con un aviso y el motivo real estÃ¡ en `server-live.err`.

---

## 0.1 Instalador .exe (lo mÃ¡s fÃ¡cil)

**`SharIA-Setup.exe`** es un Ãºnico archivo de unos 78 MB que instala SharIA sin pedir administrador. Dentro van la app, Node.js y ffmpeg.

1. Doble clic en **`SharIA-Setup.exe`**.
2. Sigue el asistente. Por defecto deja activado **Iniciar SharIA con Windows** (conexiÃ³n automÃ¡tica, sin ventanas); puedes desmarcarlo. SharIA queda lista en segundo plano y se conecta sola.
3. Al terminar, SharIA se abre y te pide tu clave de Gemini.

Crea los accesos **SharIA**, **Ver mi clave**, **Usar en el mÃ³vil**, **Modo solo PC**, **Acceso remoto**, **Detener SharIA**, **Configurar clave** y **Desinstalar SharIA**, y se instala en `%LOCALAPPDATA%\Programs\SharIA`. El desinstalador conserva tu `.env` por si vuelves a instalarla.

**Crear o actualizar el instalador** despuÃ©s de cambiar la app:

```bat
crear-instalador.bat
```

o `npm run build:setup`. Genera `dist\SharIA-Setup.exe` y lo copia a la raÃ­z y al Escritorio. Necesita Inno Setup 6 (`winget install --id JRSoftware.InnoSetup -e --scope user`).

Para publicar el instalador y el ZIP en la Release de GitHub:

```bat
npm run publish:release
```

Sube los dos archivos y actualiza las notas con sus SHA-256.

### Quitar el aviso de SmartScreen (firma digital)

Windows muestra **â€œWindows protegiÃ³ tu PCâ€** cuando el `.exe` no tiene una firma digital reconocida. Eso **no se puede desactivar desde el cÃ³digo**: se resuelve firmando `SharIA.exe` y `SharIA-Setup.exe` con un certificado de firma de cÃ³digo.

El proyecto ya estÃ¡ preparado para firmar automÃ¡ticamente. Solo hay que darle un certificado:

```powershell
# OpciÃ³n A: archivo .pfx
$env:SHARIA_SIGN_PFX = 'C:\ruta\sharia.pfx'
$env:SHARIA_SIGN_PFX_PASSWORD = 'tu-contraseÃ±a'

# OpciÃ³n B: certificado instalado en el almacÃ©n del usuario
$env:SHARIA_SIGN_THUMBPRINT = 'ABCDEF012345...'
```

DespuÃ©s, cualquier `npm run build:setup` firma los ejecutables y comprueba la firma. Si no hay certificado, el build sigue funcionando y solo omite la firma.

Opciones para conseguir el certificado:

- **SignPath Foundation** (gratis para proyectos open source): hay que solicitarlo y conectar el repositorio.
- **Certum Open Source Code Signing** (muy econÃ³mico, tambiÃ©n para open source).
- **Azure Trusted Signing** (unos 10 USD/mes; pide antigÃ¼edad de empresa y no estÃ¡ disponible para todos).
- **Certificado OV/EV normal** (unos 200â€“400 USD/aÃ±o).

Aun firmado, SmartScreen puede tardar en ganar reputaciÃ³n con las primeras descargas; lo que desaparece es el â€œeditor desconocidoâ€. Se puede comprobar con:

```powershell
Get-AuthenticodeSignature dist\SharIA-Setup.exe
```

GuÃ­a paso a paso, requisitos y texto listo para la solicitud de **SignPath Foundation** (gratis): [`docs/FIRMA-DIGITAL.md`](docs/FIRMA-DIGITAL.md).

---

## 0.2 Descargarla en un ZIP (para otro PC o para guardarla)

En el **Centro de control** pulsa **Descargar app** (arriba a la derecha o al pie del menÃº). TambiÃ©n puedes abrir `http://127.0.0.1:8787/descargar` o usar el archivo `SharIA.zip` de la carpeta del proyecto. Al crear el paquete tambiÃ©n se copia al Escritorio.

El ZIP incluye **todo**: la app, `node.exe`, `ffmpeg`, `ffprobe`, tu configuraciÃ³n y las claves. **No hay que instalar Node.js ni ffmpeg.**

1. Descomprime el ZIP (clic derecho â†’ *Extraer todo*) donde quieras.
2. Entra en la carpeta y abre **`SharIA.exe`**.
3. Opcional: doble clic en `instalar.bat` para crear los accesos directos y activar el arranque con Windows (la clave se conecta sola).

> **Importante:** el ZIP contiene tu `GEMINI_API_KEY`. No lo compartas tal cual. Si quieres pasÃ¡rselo a otra persona, borra esa lÃ­nea del archivo `.env` y que esa persona ponga su propia clave.

**Crear o actualizar el ZIP** despuÃ©s de cambiar la app:

```bat
crear-paquete.bat
```

o `npm run build:zip`. Genera `SharIA.zip` (unos 120 MB) y lo copia al Escritorio.

---

## 0.3 Linux (instalador .tar.gz)

**`SharIA-Linux-x86_64.tar.gz`** incluye la app, Node.js y ffmpeg. No hace falta instalar nada mÃ¡s, y tampoco pide administrador.

Requisitos: Linux **x86_64** con glibc 2.28 o superior (Ubuntu 20.04+, Debian 10+, Fedora 32+â€¦) y un navegador. Para los avisos con ventana y el generador de imÃ¡genes local conviene tener `zenity` y Chrome/Chromium, pero no son obligatorios.

```bash
tar -xzf SharIA-Linux-x86_64.tar.gz
cd SharIA-Linux
./install.sh
```

El instalador:

1. Copia la app a `~/.local/share/SharIA` (conserva tu `.env` si reinstalas).
2. Genera tu clave local `API_ACCESS_KEY` si es la primera vez.
3. Te pide la clave de Gemini (o la deja para despuÃ©s con `sharia --config`).
4. Crea el comando `sharia` en `~/.local/bin` y una entrada en el menÃº de aplicaciones.
5. Deja un acceso directo en el escritorio si existe esa carpeta.

Comandos:

```bash
sharia              # Centro de control
sharia --chat       # Chat
sharia --mobile     # Modo mÃ³vil por Wi-Fi (QR); se recuerda tras reiniciar
sharia --local      # Vuelve a modo solo PC
sharia --remote     # Acceso privado desde cualquier sitio (Tailscale)
sharia --remote-off # Desactiva el acceso remoto
sharia --key        # Ver la clave local
sharia --config     # Cambiar la clave de Gemini
sharia --stop       # Detener el servidor
```

- En Linux el Centro de control del PC y algunas acciones concretas (captura de pantalla, procesos, portapapeles, brillo) siguen siendo funciones de Windows. El chat, el agente, la terminal, los archivos, el vÃ­deo, la mÃºsica, la voz, el mÃ³vil y la API funcionan en Linux.
- Si el firewall estÃ¡ activo, permite el puerto para el celular: `sudo ufw allow 8787/tcp` o `sudo firewall-cmd --add-port=8787/tcp`.
- Desinstalar: `~/.local/share/SharIA/uninstall.sh`. La carpeta `~/IA` y tus archivos no se borran.

**Crear o actualizar el paquete de Linux** (en Windows, con Python 3 instalado):

```bat
npm run build:linux
```

Genera `dist\SharIA-Linux-x86_64.tar.gz`. Descarga Node.js y ffmpeg de Linux una sola vez y los guarda en `dist\linux-cache`.

---

## 0.4 Usar SharIA en el celular (iPhone / Android)

SharIA se abre desde el celular por la Wi-Fi de casa, sin App Store y sin instalar nada en el telÃ©fono.

1. En el PC, abre **Inicio â†’ SharIA â†’ Usar en el mÃ³vil** (o ejecuta `SharIA.exe --mobile`).
2. Windows puede pedir permiso para abrir el puerto 8787 la primera vez. Acepta.
3. Se abre una pÃ¡gina con un **cÃ³digo QR** y un dominio automÃ¡tico (por ejemplo **http://sharia.TU_IP.sslip.io:8787/movil**). Escanea el QR con la cÃ¡mara del celular: te lleva a la pÃ¡gina de instalaciÃ³n.
4. En **iPhone/iPad**: Safari â†’ **Compartir** â†’ **AÃ±adir a pantalla de inicio**. En **Android**: Chrome â†’ menÃº **â‹®** â†’ **Instalar app** o **AÃ±adir a pantalla de inicio**.
5. Si escaneaste el QR, el celular queda conectado solo: no hay que escribir ninguna clave. Si abres la direcciÃ³n a mano, sÃ­ te pedirÃ¡ la clave local (en el PC: **Inicio â†’ SharIA â†’ Ver mi clave**).

### App Android (APK)

En Android tambiÃ©n puedes instalar SharIA como una **app normal** (no una pestaÃ±a del navegador):

1. Descarga `SharIA-<versiÃ³n>-Android.apk` desde la [Ãºltima versiÃ³n](https://github.com/angelmoonblosson-max/sharia/releases/latest).
2. Abre el archivo en el celular y acepta Â«Instalar de origen desconocidoÂ» (Android lo pide porque la app no viene de Play Store).
3. La primera vez escribe la direcciÃ³n que muestra SharIA en el PC (por ejemplo `http://192.168.1.5:8787`) y, si quieres, la clave local. Queda guardada.
4. Para cambiar la direcciÃ³n o borrar la clave: botÃ³n **AtrÃ¡s** cuando ya estÃ¡s en la pantalla principal.

- La app recuerda direcciÃ³n y clave, abre el chat a pantalla completa y permite subir archivos, usar el micrÃ³fono y descargar lo que genere.
- Funciona con la IP de casa, con el dominio `sslip.io` o con la direcciÃ³n de **Tailscale**; acepta cualquier direcciÃ³n.
- La IA sigue corriendo en el PC: el mÃ³vil es la ventana. El PC tiene que estar encendido.
- EstÃ¡ firmada con una clave propia de SharIA, no con la de depuraciÃ³n: las versiones nuevas se instalan encima sin desinstalar.
- En iPhone/iPad no hay APK; usa la PWA del paso 4.

- El dominio se genera con la IP actual del PC (`sharia.TU_IP.sslip.io`) y siempre apunta a ella. Si el celular no lo abre (por ejemplo, sin internet), debajo del QR aparece la IP como respaldo.
- Los dos tienen que estar en la **misma Wi-Fi** y el PC encendido con SharIA abierta.
- `--mobile` reinicia el motor escuchando en la red local (`0.0.0.0`), abre el puerto 8787 en el firewall y **recuerda el modo**: al reiniciar el PC, SharIA vuelve a arrancar en modo mÃ³vil y el celular sigue entrando. Para volver a solo PC usa `SharIA.exe --local`.
- El puerto solo queda abierto mientras usas el modo mÃ³vil. No la actives en una **Wi-Fi pÃºblica** (cafeterÃ­a, aeropuerto): en casa o en una red de confianza.

---

## 0.5 Usarla desde cualquier sitio (Tailscale)

La Wi-Fi de casa solo llega hasta la puerta. Para entrar desde el mÃ³vil en cualquier red (datos, trabajo, viaje) sin abrir puertos en el router, SharIA usa **Tailscale**: una red privada entre tus dispositivos.

1. Instala Tailscale (gratis) en el PC: <https://tailscale.com/download/windows>
2. Crea la cuenta e inicia sesiÃ³n.
3. Instala Tailscale en el iPhone/Android y entra con la **misma cuenta**.
4. En el PC: **Inicio â†’ SharIA â†’ Acceso remoto** (o `SharIA.exe --remote`).
5. SharIA te darÃ¡ una direcciÃ³n HTTPS parecida a `https://tu-pc.tu-red.ts.net`. Ãbrela en el mÃ³vil (con Tailscale activo) y aÃ±Ã¡dela a la pantalla de inicio.

- La direcciÃ³n es **privada**: solo los dispositivos conectados a tu cuenta de Tailscale pueden entrar. No se abre ningÃºn puerto del router y el trÃ¡fico va cifrado.
- Si Tailscale avisa de que **HTTPS no estÃ¡ activado**, actÃ­valo en su panel web (**DNS â†’ HTTPS**) y vuelve a pulsar **Acceso remoto**.
- El PC tiene que estar encendido y SharIA arrancando con Windows (el modo mÃ³vil o local da igual: Tailscale llega al puerto local).
- Para desactivarlo: `SharIA.exe --remote-off`.
- En Linux: `sharia --remote` y `sharia --remote-off`.

---

## 0.6 Actualizaciones automÃ¡ticas

A partir de la **1.4.0**, SharIA mira si hay una versiÃ³n nueva al arrancar y cada 6 horas. Si la hay, aparece un aviso en el **Centro de control â†’ Inicio** con el botÃ³n **Actualizar ahora**.

### ActualizaciÃ³n pequeÃ±a firmada (1.5.0)

Cuando la versiÃ³n nueva publica un manifiesto firmado, SharIA **no descarga el instalador completo** (unos 78 MB): baja solo la app (`SharIA-app-<versiÃ³n>.tar.gz`, ~0,4 MB).

1. Descarga `update-manifest.json` y `update-manifest.json.sig` y verifica la **firma Ed25519** con la clave pÃºblica incluida en `src/update.mjs`. Si la firma no es vÃ¡lida, no se instala nada.
2. El manifiesto trae el SHA-256 de cada archivo (`src/`, `public/`, `assets/` y `package.json`). Se comprueban **todos antes de tocar nada**.
3. Tras verificar, se detiene el servidor, se guarda una copia de los archivos reemplazados en `%LOCALAPPDATA%\SharIA\backups` y se copia la versiÃ³n nueva.
4. Se arranca la versiÃ³n nueva y se comprueba `/health` durante 60 segundos.
5. Si no responde con la versiÃ³n esperada, **se restaura la copia anterior** y SharIA vuelve sola a la versiÃ³n que funcionaba. El resultado queda en `update-state.json` y se ve en el diagnÃ³stico.

El proceso vive fuera del servidor (`src/apply-update.mjs`), asÃ­ que puede deshacer la actualizaciÃ³n incluso si la versiÃ³n nueva no arranca.

### Instalador completo (respaldo)

1. Pulsa **Actualizar ahora** y confirma.
2. SharIA descarga el instalador y comprueba su **SHA-256** contra el que publica GitHub. Si no coincide, borra el archivo y no ejecuta nada.
3. El instalador se abre en modo silencioso, conserva tu `.env` y tus claves, y SharIA vuelve a arrancar sola en segundo plano (con el modo mÃ³vil que tuvieras guardado).
4. La pÃ¡gina del panel se reconecta sola cuando el servidor nuevo estÃ¡ listo.

- En **Linux**, la actualizaciÃ³n usa el `.tar.gz`, lo verifica y ejecuta el instalador incluido con `--prefix` en la misma carpeta, conservando `.env`.
- Las actualizaciones solo se pueden lanzar **desde el propio PC** (o desde un dispositivo de tu tailnet con Tailscale Serve). El telÃ©fono por Wi-Fi no puede instalar nada.
- Si GitHub no publica una huella SHA-256 para un paquete, SharIA **no lo instala automÃ¡ticamente**; muestra el enlace para descargarlo a mano. El script `publish-release.ps1` sube siempre `SHA256SUMS.txt`.
- Para desactivar las comprobaciones: `UPDATE_ENABLED=false` en `.env`.

### Firmar una versiÃ³n nueva

La clave privada de firma estÃ¡ en `keys/update-signing-private.pem` y **no se sube al repositorio**. La pÃºblica estÃ¡ en `src/update.mjs`.

```bat
node scripts\make-update-key.mjs --print   :: ver la clave pÃºblica actual
node scripts\build-app-update.mjs          :: crea y firma el paquete pequeÃ±o
```

`publish-release.ps1` hace los dos pasos solo: construye el paquete, lo firma y sube `SharIA-app-<versiÃ³n>.tar.gz`, `update-manifest.json` y `.sig` junto al instalador. **Guarda la clave privada**: sin ella no se pueden firmar versiones nuevas (la copia estÃ¡ en `ARCHIVO IMPORTANTE.txt`).

> La primera vez hay que instalar la 1.4.0 a mano: las versiones anteriores (1.3.3 y menores) no tienen el actualizador. A partir de la 1.4.0, las siguientes se instalan desde el panel.

---

## 1. Arrancar

**OpciÃ³n A (Windows):** doble clic en **SharIA** (despuÃ©s de `instalar.bat`) o en `SharIA.exe`. Para ver la consola con los registros, usa `start.bat`.

**OpciÃ³n B (terminal):**

```bat
cd C:\ruta\a\SharIA
npm start
```

VerÃ¡s:

```
  Servidor:     http://127.0.0.1:8787
  Interfaz web: http://127.0.0.1:8787/
  Centro:       http://127.0.0.1:8787/panel
```

El programa **SharIA** abre directamente el **Centro de control** (`/panel`); desde ahÃ­ se entra al chat. TambiÃ©n puedes abrir `http://127.0.0.1:8787` en el navegador. La primera vez aparece la pantalla **Â«Personaliza tu experienciaÂ»**: nombre, idioma de las respuestas, paÃ­s, jerga y tono. La clave `API_ACCESS_KEY` se rellena sola en el PC y se muestra como **Conectado automÃ¡ticamente**; en el celular llega con el QR. A partir de ahÃ­ la IA adapta su forma de hablarte y todo queda guardado en tu navegador.

> No hace falta `npm install`: el proyecto usa solo mÃ³dulos nativos de Node (fetch, http, crypto).

### Interfaz web

- **Barra lateral** con tus conversaciones recientes, bÃºsqueda, tÃ­tulo automÃ¡tico, borrado con deshacer y perfil al pie.
- **Chat tipo GPT**: mensajes del usuario a la derecha, respuestas a la izquierda, copiado con un clic y streaming en vivo.
- **LÃ­mite de uso arriba a la derecha**: peticiones restantes del minuto, con barra de progreso y renovaciÃ³n automÃ¡tica.
- **PersonalizaciÃ³n inicial** (sin menÃºs de ajustes): idioma, paÃ­s, jerga y tono. Se puede editar desde tu perfil o desde Â«CambiarÂ» en la pantalla de inicio.
- **Adjuntar archivos** con el clip, arrastrando o pegando (imÃ¡genes, PDF, cÃ³digo, textoâ€¦). Se guardan en `uploads/` dentro de la carpeta de trabajo.
- **Interruptor Preguntar / Auto**: en *Preguntar* la IA te muestra cada acciÃ³n y espera tu permiso; en *Auto* actÃºa sola dentro de su carpeta.
- **Actividad visible**: cada herramienta aparece con su resultado y su salida se puede desplegar.
- **Exportar / Importar chats**: botones al pie de la barra lateral. La exportaciÃ³n descarga un `.json` con todas tus conversaciones; la importaciÃ³n lo combina con las actuales (los chats con el mismo identificador se reemplazan).
- **Aviso al terminar**: si activas Â«Avisarme cuando termineÂ» en tu perfil, el navegador lanza una notificaciÃ³n cuando la respuesta llega mientras estÃ¡s en otra pestaÃ±a o aplicaciÃ³n.
- Las conversaciones se guardan en `localStorage`; no salen de tu equipo.

### Centro de control: uso, diagnÃ³stico y API

- **Uso de la IA**: tarjeta en *Inicio* con los tokens de hoy, el coste estimado en dÃ³lares, el nÃºmero de peticiones, los modelos usados y el histÃ³rico de los Ãºltimos 7 dÃ­as. Se guarda en `%LOCALAPPDATA%\SharIA\usage.json` (Linux: `~/.local/state/SharIA/usage.json`).
- **DiagnÃ³stico**: al final de *Inicio*, botones **Actualizar** y **Descargar**. Muestra versiÃ³n, tiempo activo, memoria del proceso, rutas, estado de la actualizaciÃ³n y las Ãºltimas 250 lÃ­neas del registro (`logs/sharia.log`, rotado a 2 MB). Solo responde desde el propio PC.
- **OpenAPI**: `GET /openapi.json` publica la especificaciÃ³n de la API para Postman, Insomnia o el SDK de OpenAI.

---

## 1.1. Agente local (control del PC)

La IA deja de ser un chat: recibe herramientas reales y trabaja en tu equipo como un asistente.

Las herramientas de archivos trabajan dentro de **`AGENT_WORKDIR`** (por defecto, la carpeta `IA` de tu propio usuario, por ejemplo `C:\Users\TU_USUARIO\IA`). Cualquier ruta fuera de esa carpeta se rechaza, incluso con `..` o rutas absolutas. La terminal (`run_command`) sÃ­ puede llegar a todo el equipo, porque para eso estÃ¡ el control real del PC; cada comando pasa por el motor de riesgo antes de ejecutarse.

Herramientas disponibles:

| Herramienta | QuÃ© hace |
|---|---|
| `list_files` | Lista archivos y carpetas |
| `read_file` | Lee un archivo de texto |
| `write_file` / `append_file` | Crea o sobrescribe / aÃ±ade |
| `edit_file` | Sustituye un fragmento exacto (ideal para cÃ³digo) |
| `delete_path` / `move_path` / `make_dir` | Borra, mueve/renombra y crea carpetas |
| `search_files` | Busca texto en todos los archivos |
| `run_command` | Ejecuta PowerShell en el equipo (empieza en la carpeta de trabajo) |
| `open_path` / `open_url` | Abre archivos o webs con la app predeterminada |
| `fetch_url` | Descarga el contenido de una URL |
| `system_info` | Sistema, CPU y su uso actual, memoria en uso/libre y tiempo encendido (una sola llamada) |

**Ver y controlar el equipo (nativo, sin Python)**

| Herramienta | QuÃ© hace |
|---|---|
| `screenshot` | Captura la pantalla real y **devuelve la imagen al modelo** (la IA ve tu escritorio) |
| `mouse_move` / `click` / `scroll` | RatÃ³n nativo; coordenadas en pÃ­xeles o fracciones `0-1` (`0.5, 0.5` = centro) |
| `type_text` | Escribe texto (acentos y emojis incluidos) y opcionalmente pulsa Enter |
| `press_key` | Teclas y combinaciones: `enter`, `tab`, `esc`, `ctrl+s`, `alt+tab`, `win+r`â€¦ |
| `list_windows` | Lista las ventanas abiertas con proceso y tÃ­tulo |
| `focus_window` | Trae al frente la ventana que coincida con un tÃ­tulo |
| `open_app` | Abre una aplicaciÃ³n y **la deja en primer plano** |
| `wait` | Espera a que una app cargue o responda |

**Crear, buscar y controlar el sistema**

| Herramienta | QuÃ© hace |
|---|---|
| `generate_image` / `edit_image` / `view_image` | Crea, edita o analiza imÃ¡genes |
| `generate_video` | Monta un MP4 real con escenas, narraciÃ³n y mÃºsica usando ffmpeg local |
| `speak` / `transcribe_audio` / `generate_music` | Voz, transcripciÃ³n y mÃºsica |
| `web_search` | Busca en internet con fuentes (Gemini o respaldo Bing RSS) |
| `http_request` / `download_file` | Llama a APIs y descarga archivos a la carpeta de trabajo |
| `system_control` | Apagar, reiniciar, suspender, hibernar, cerrar sesiÃ³n o cancelar el apagado; volumen, teclas multimedia, bloqueo, portapapeles y notificaciones |
| `process_control` | Lista los procesos que mÃ¡s CPU o RAM consumen y cierra uno por PID o nombre |
| `self_edit` | Lista, lee, escribe, comprueba y reinicia el propio cÃ³digo de la IA |

Cuando la cuota gratuita de Gemini se agota, la IA no se queda sin respuesta: las imÃ¡genes usan un respaldo gratuito o un diseÃ±o tipogrÃ¡fico local, la mÃºsica se compone con ffmpeg, la bÃºsqueda usa Bing y el vÃ­deo se monta igualmente con escenas locales.

El agente trabaja en bucle **plan â†’ ejecutar â†’ comprobar** (hasta 24 pasos) y verifica lo que hace con capturas: antes de actuar para situarse y despuÃ©s para confirmar que el clic o el texto salieron bien.

**Respuestas rÃ¡pidas (automÃ¡tico)**

El chat elige el camino mÃ¡s corto segÃºn el mensaje, sin que tengas que tocar nada:

- **Charla y preguntas simples** â†’ responde el modelo ligero (`FAST_MODEL`) sin herramientas, con un prompt mÃ­nimo y los datos reales del equipo ya incluidos. Suele contestar en ~1 s; la interfaz lo marca como **RÃ¡pido**.
- **Datos del equipo** (RAM, CPU, ventanas, archivos, captura) â†’ agente reducido con solo herramientas de lectura (`system_info`, `list_windows`, `list_files`, `read_file`, `search_files`, `screenshot`). Una o dos llamadas en vez del bucle completo.
- **Acciones reales** (crear, abrir, borrar, ejecutar, imagen, vÃ­deoâ€¦) â†’ agente completo con las 37 herramientas, permiso de lectura automÃ¡tica y autorizaciÃ³n solo para lo sensible.

`system_info` devuelve en una sola llamada el uso de CPU, la memoria en uso/libre y el tiempo encendido, para que la IA no tenga que encadenar comandos. Si un modelo devuelve `429`/`503`, se aparta durante un minuto y se usa el siguiente sin volver a esperar por Ã©l.

**Modos de permiso**

- **Preguntar** (por defecto): el servidor pausa el agente solo para acciones sensibles y la interfaz muestra una tarjeta con la acciÃ³n exacta y los botones **Permitir**, **Denegar** y **Permitir siempre**. Leer datos del equipo, listar ventanas o abrir archivos en modo lectura no piden permiso (`AGENT_AUTO_LOW_RISK`).
- **Modo peligroso** (abajo a la derecha del chat): la IA ejecuta sin preguntar las acciones normales. Aun asÃ­, lo peligroso (apagar, borrar, matar procesos) pide permiso, y lo **muy peligroso** exige escribir `CONFIRMO` en la tarjeta, aunque el modo sea automÃ¡tico.
- **Muy peligroso**: tocar `C:\Windows`, `System32`, el registro, cuentas de usuario, permisos del sistema, procesos vitales o comandos ofuscados. La tarjeta se vuelve roja, explica el motivo y no deja continuar con un simple clic.

Hay un tercer nivel que no se pregunta: **bloqueado**. Formatear discos (`format`, `diskpart`), cambiar el arranque (`bcdedit`), borrar copias de seguridad (`vssadmin delete`) o desactivar Defender/firewall se rechazan siempre, tambiÃ©n en modo peligroso. SharIA no ejecuta acciones que puedan dejar el equipo inservible o sin protecciÃ³n.

---

## 2. AutenticaciÃ³n

Todas las rutas `/v1/*` exigen una de estas cabeceras:

```http
x-api-key: sk-local-...
```

o

```http
Authorization: Bearer sk-local-...
```

La clave estÃ¡ en `.env` (`API_ACCESS_KEY`). Si alguna vez se filtra, cÃ¡mbiala ahÃ­ y reinicia. `/health` es la Ãºnica ruta pÃºblica.

AdemÃ¡s hay un lÃ­mite de **60 peticiones por minuto por IP** (configurable).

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
Uso del lÃ­mite de peticiones de tu IP (la interfaz lo consulta para el indicador superior).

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
Estado del servidor para soporte: versiÃ³n, tiempo activo, memoria, rutas, Ãºltima comprobaciÃ³n de actualizaciÃ³n, uso del dÃ­a y las Ãºltimas 250 lÃ­neas del registro. **Solo responde desde el propio PC** (loopback); desde el mÃ³vil devuelve 403.

### `GET /openapi.json`
EspecificaciÃ³n OpenAPI 3.1 de toda la API, lista para importar en Postman, Insomnia o generar un cliente.

### `GET /v1/agent`
Estado del agente local, su carpeta y sus herramientas.

```json
{
  "enabled": true,
  "workdir": "C:\\Users\\TU_USUARIO\\IA",
  "autoApprove": false,
  "allowShell": true,
  "maxSteps": 10,
  "tools": [{ "name": "write_file", "description": "â€¦" }]
}
```

### `POST /v1/agent`
Igual que `/v1/chat` pero con herramientas reales y streaming de actividad.

```bash
curl -X POST http://127.0.0.1:8787/v1/agent ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"mode\":\"auto\",\"messages\":[{\"role\":\"user\",\"content\":\"Crea hola.txt con 'Hola' y ejecÃºtalo\"}]}"
```

Eventos SSE:

```
data: {"type":"start","model":"gemini-3.5-flash","mode":"auto","workdir":"C:\\Users\\TU_USUARIO\\IA"}
data: {"type":"delta","text":"Voy a crear el archivoâ€¦"}
data: {"type":"tool","phase":"start","id":"tool_1a2b","summary":"Escribir hola.txt","risk":"medium"}
data: {"type":"approval","approval":{"id":"ap_9f3c","summary":"Escribir hola.txt","risk":"medium"}}
data: {"type":"tool","phase":"result","id":"tool_1a2b","ok":true,"output":"Archivo escritoâ€¦"}
data: {"type":"done","steps":2,"usage":{...},"activity":[...]}
data: [DONE]
```

Campo `mode`: `auto` (sin permisos) o `confirm` (pide autorizaciÃ³n). Campo `attachments`: `[{ "path": "uploads/â€¦" }]` con archivos subidos previamente.

### `POST /v1/agent/approve`
Responde a una tarjeta de permiso mientras el stream sigue abierto.

```json
{ "id": "ap_9f3c", "decision": "allow" }
```

`decision` puede ser `allow` o `deny`. Responde `{ "ok": true }` si la autorizaciÃ³n seguÃ­a pendiente.

### `POST /v1/files`
Sube un archivo (JSON con base64) a `uploads/` dentro de la carpeta de trabajo. LÃ­mite: 25 MB.

```json
{
  "name": "informe.pdf",
  "mime": "application/pdf",
  "data": "JVBERi0xLjQKâ€¦"
}
```

Devuelve `{ "path": "uploads/20261124â€¦-informe.pdf", "name": "informe.pdf", "size": 123456 }`. Las imÃ¡genes y PDF se envÃ­an al modelo como contenido nativo.

### `GET /panel`
Centro de control del equipo. PÃ¡gina independiente del chat con mÃ³dulos de **Inicio** (resumen real del PC), **Rendimiento**, **Archivos**, **Componentes**, **Procesos**, **Red**, **Pantalla** y **La IA**. Usa la misma clave local del chat para los endpoints `/pc/*`; en el propio PC se conecta sola y solo muestra la pantalla de clave si se abre desde otro dispositivo sin el QR.

### `GET /update/check` y `POST /update/apply`
Comprueban y aplican actualizaciones. Exigen `x-api-key` y **solo funcionan desde el propio PC** (`403` desde la red local). `GET /update/check` devuelve la versiÃ³n instalada, la Ãºltima, las notas y la huella SHA-256; `?force=1` ignora la cachÃ© de 10 minutos. `POST /update/apply` descarga el paquete, verifica la huella, lo borra si no coincide y lanza el instalador en silencio. No acepta una URL del cliente: siempre usa la Release de GitHub configurada en `UPDATE_REPO`.

### `GET /movil` y `GET /movil/info`
PÃ¡gina para usar SharIA desde el celular: muestra la direcciÃ³n de la red local, un **dominio automÃ¡tico** (`sharia.TU_IP.sslip.io`) y un **cÃ³digo QR**, con instrucciones para aÃ±adirla a la pantalla de inicio en iPhone/iPad y Android. El QR abre la propia pÃ¡gina de instalaciÃ³n (`installUrl`), no el chat. `/movil/info` devuelve la URL LAN, la URL de instalaciÃ³n, el dominio, la IP, el puerto y si el motor estÃ¡ escuchando en toda la red (`lan`). Solo tiene sentido con `HOST=0.0.0.0` (lo activa `SharIA.exe --mobile`).

### Endpoints `/pc/*` (centro de control)
Todos requieren `x-api-key` (`401` sin clave).

| Ruta | QuÃ© hace |
|---|---|
| `GET /pc/overview` | Resumen: Windows, CPU, RAM, volÃºmenes y accesos rÃ¡pidos |
| `GET /pc/performance` | CPU total y por nÃºcleo, memoria y tiempo encendido |
| `GET /pc/components` | Placa, BIOS, CPU, mÃ³dulos de RAM, GPU, discos, monitores y baterÃ­a |
| `GET /pc/processes?sort=cpu\|memory&limit=40` | Procesos con CPU, memoria y ruta; incluye el `total` real |
| `GET /pc/files?dir=RUTA` | Contenido de una carpeta (solo lectura) |
| `GET /pc/preview?file=RUTA` | Texto, imagen o audio/vÃ­deo listo para la vista previa |
| `GET /pc/network` | Adaptadores, IP, MAC, puerta de enlace, DNS y perfiles Wi-Fi |
| `GET /pc/screenshot` | Captura real de la pantalla |
| `POST /pc/open` | Abre `{ "path": "â€¦" }` o lo muestra en Explorer con `"reveal": true` |
| `POST /pc/kill` | Cierra un proceso `{ "pid": 1234 }` (los procesos del sistema estÃ¡n protegidos) |
| `POST /pc/lock` | Bloquea la sesiÃ³n de Windows |

```bash
curl -H "x-api-key: TU_CLAVE" "http://127.0.0.1:8787/pc/performance"
```

### `GET /media/<ruta>`
Sirve las imÃ¡genes, audios y vÃ­deos generados dentro de `AGENT_WORKDIR/media`. No pide clave, pero estÃ¡ confinado a esa carpeta (`403` si intenta salir) y admite `Range` para reproducir vÃ­deo.

### `POST /v1/chat`
Chat con memoria opcional y streaming.

```bash
curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" ^
  -H "x-api-key: TU_CLAVE" ^
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Hola, Â¿quiÃ©n eres?\"}]}"
```

Respuesta:

```json
{
  "id": "chat_5f1câ€¦",
  "object": "chat.completion",
  "model": "gemini-3.5-flash",
  "text": "Soy tu API de IA localâ€¦",
  "finishReason": "STOP",
  "usage": { "promptTokens": 8, "completionTokens": 42, "totalTokens": 50 },
  "latencyMs": 830
}
```

### `POST /v1/chat/completions`
Compatible con el SDK de OpenAI (`stream`, `messages`, `max_tokens`, `temperature`â€¦).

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

## 4. ParÃ¡metros de `POST /v1/chat`

| Campo | Tipo | DescripciÃ³n |
|---|---|---|
| `messages` | array (**obligatorio**) | `[{ role: "user" \| "assistant" \| "system", content: "â€¦" }]` |
| `model` | string | Modelo a usar. Por defecto `DEFAULT_MODEL` |
| `system` | string | Instrucciones de sistema (alternativa a un mensaje `system`) |
| `temperature` | number 0â€“2 | Creatividad |
| `maxTokens` | integer 1â€“65536 | Longitud mÃ¡xima de la respuesta |
| `topP` / `topK` | number / integer | Muestreo alternativo |
| `thinking` | boolean | Activa el razonamiento profundo (mÃ¡s lento) |
| `thinkingBudget` | integer âˆ’1â€“32768 | Presupuesto de razonamiento (0 = desactivado, âˆ’1 = dinÃ¡mico) |
| `stream` | boolean | Devuelve la respuesta por SSE en tiempo real |
| `sessionId` | string | Activa memoria de conversaciÃ³n |
| `reset` | boolean | Borra el historial de esa `sessionId` antes de responder |

### Memoria de conversaciÃ³n

```bash
curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"sessionId\":\"mia-1\",\"messages\":[{\"role\":\"user\",\"content\":\"Mi color favorito es el azul\"}]}"

curl -X POST http://127.0.0.1:8787/v1/chat ^
  -H "Content-Type: application/json" -H "x-api-key: TU_CLAVE" ^
  -d "{\"sessionId\":\"mia-1\",\"messages\":[{\"role\":\"user\",\"content\":\"Â¿CuÃ¡l es mi color favorito?\"}]}"
```

Las sesiones viven en memoria, caducan a los 60 minutos y se guardan solo mientras el servidor estÃ¡ encendido. Para memoria permanente, persiste el array `messages` en tu aplicaciÃ³n.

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
data: {"type":"delta","text":"HabÃ­a una vezâ€¦"}
data: {"type":"done","finishReason":"STOP","usage":{...}}
data: [DONE]
```

---

## 5. ConfiguraciÃ³n (`.env`)

| Variable | Por defecto | DescripciÃ³n |
|---|---|---|
| `GEMINI_API_KEY` | â€” | Clave del proveedor (Google AI Studio) |
| `API_ACCESS_KEY` | â€” | Clave que deben enviar tus clientes |
| `HOST` | `127.0.0.1` | Interfaz de escucha. `0.0.0.0` la expone en la red local |
| `PORT` | `8787` | Puerto |
| `DEFAULT_MODEL` | `gemini-3.5-flash` | Modelo por defecto |
| `FAST_MODEL` | `gemini-3.5-flash-lite` | Modelo ligero para charla, preguntas simples y datos del equipo |
| `FALLBACK_MODELS` | `gemini-3.5-flash-lite,gemini-3-flash-preview` | Modelos de reserva si el principal falla |
| `THINKING_BUDGET` | `0` | Razonamiento por defecto (0 = rÃ¡pido) |
| `RATE_LIMIT_PER_MIN` | `60` | LÃ­mite por IP |
| `REQUEST_TIMEOUT_MS` | `120000` | Tiempo mÃ¡ximo por peticiÃ³n |
| `MAX_BODY_BYTES` | `1048576` | TamaÃ±o mÃ¡ximo del cuerpo |
| `SESSION_TTL_MIN` | `60` | Caducidad de sesiones |
| `MAX_SESSIONS` | `200` | Sesiones simultÃ¡neas |
| `CORS_ORIGIN` | `*` | OrÃ­genes permitidos (lista separada por comas o `*`) |
| `AGENT_ENABLED` | `true` | Activa el agente local y sus herramientas |
| `AGENT_WORKDIR` | `~/IA` | Carpeta Ãºnica donde puede leer y escribir |
| `AGENT_AUTO_APPROVE` | `false` | `true` = actÃºa sin pedir permiso por defecto |
| `AGENT_AUTO_LOW_RISK` | `true` | Las herramientas de solo lectura no piden permiso en modo Preguntar |
| `AGENT_ALLOW_SHELL` | `true` | Permite ejecutar comandos (PowerShell) |
| `AGENT_ALLOW_INPUT` | `true` | Permite capturas, ratÃ³n y teclado (`false` = solo archivos) |
| `AGENT_MAX_STEPS` | `24` | MÃ¡ximo de pasos modeloâ†’herramienta por peticiÃ³n |
| `AGENT_APPROVAL_TIMEOUT_MIN` | `10` | Minutos que espera una autorizaciÃ³n |
| `UPLOAD_MAX_BYTES` | `26214400` | TamaÃ±o mÃ¡ximo por archivo subido |
| `UPDATE_ENABLED` | `true` | Comprueba si hay versiones nuevas en GitHub |
| `UPDATE_REPO` | `angelmoonblosson-max/sharia` | Repositorio del que se leen las Releases |
| `UPDATE_CHANNEL` | `stable` | `stable` (Ãºltima Release estable) o `beta` (incluye versiones preliminares) |
| `UPDATE_CHECK_MINUTES` | `360` | Cada cuÃ¡ntos minutos se vuelve a comprobar |
| `PRICE_INPUT_PER_M` | `0.30` | Precio orientativo por millÃ³n de tokens de entrada (USD) para el medidor |
| `PRICE_OUTPUT_PER_M` | `2.50` | Precio orientativo por millÃ³n de tokens de salida (USD) para el medidor |
| `DAILY_TOKEN_LIMIT` | `0` | Tope diario de tokens (`0` = sin lÃ­mite); al alcanzarlo responde 429 |
| `SHARIA_DATA_DIR` | `%LOCALAPPDATA%\SharIA` | Carpeta de datos que sobrevive a las actualizaciones (logs y uso) |

Si un modelo estÃ¡ saturado (`503`), sin cupo (`429`) o retirado (`404`), la API prueba automÃ¡ticamente los `FALLBACK_MODELS` y te informa del modelo real que respondiÃ³ en el campo `model`.

---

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

## 6. Comprobar modelos

El catÃ¡logo de Google cambia a menudo. Este comando prueba **una llamada real** con cada modelo y te dice cuÃ¡les funcionan con tu clave:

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
```

Levanta el servidor si hace falta y verifica autenticaciÃ³n, modelos, chat, fallback, memoria, streaming, compatibilidad OpenAI, uso, agente local, herramientas de control del equipo, centro de control (`/panel` y `/pc/*`), medios protegidos, subida de archivos, autorizaciones, validaciones, salud y la lÃ³gica de actualizaciones (versiones, huellas SHA-256, firma Ed25519 del manifiesto, actualizaciÃ³n pequeÃ±a y rollback). Resultado actual: **107/107**.

---

## 8. Seguridad

- El archivo `.env` contiene tus dos secretos y estÃ¡ en `.gitignore`. **Nunca lo subas a un repositorio ni lo pegues en chats pÃºblicos.**
- Por defecto el servidor escucha solo en `127.0.0.1`: nadie de fuera de tu PC puede usarlo.
- Si quieres usarlo desde el mÃ³vil en tu red local, cambia `HOST=0.0.0.0` y abre el puerto en el Firewall de Windows; en ese caso usa una clave larga y no lo expongas directamente a Internet (pon delante un tÃºnel como Cloudflare Tunnel o Tailscale).
- Los lÃ­mites de tamaÃ±o, tiempo y frecuencia estÃ¡n activos por defecto.
- **El agente puede modificar archivos y ejecutar comandos.** Las herramientas de archivos estÃ¡n confinadas a `AGENT_WORKDIR`, pero la terminal puede llegar al resto del equipo. Usa `Preguntar` (por defecto) si quieres revisar cada acciÃ³n. `AGENT_AUTO_APPROVE=true` o el botÃ³n *Permitir siempre* agilizan lo normal, nunca lo muy peligroso.
- **TambiÃ©n controla el ratÃ³n y el teclado de verdad.** Con `AGENT_ALLOW_INPUT=true` puede hacer clic y escribir en cualquier ventana abierta, exactamente como tÃº: no existe sandbox posible para eso. Si prefieres que solo mire, pon `AGENT_ALLOW_INPUT=false`: mantendrÃ¡ las capturas de pantalla pero no podrÃ¡ mover el ratÃ³n ni pulsar teclas.
- **Tres niveles de protecciÃ³n**: lo normal fluye; lo peligroso (apagar, borrar, matar procesos) pide permiso; lo muy peligroso (Windows, registro, cuentas, procesos vitales) exige escribir `CONFIRMO`. Formatear, reparticionar, cambiar el arranque o desactivar Defender/firewall se bloquea siempre.
- No expongas el servidor a Internet con el agente activo: cualquiera con la clave podrÃ­a ejecutar comandos en tu PC. Si lo necesitas, usa `Preguntar` y una clave larga detrÃ¡s de un tÃºnel privado.

---

## 9. Problemas comunes

| Mensaje | Causa | SoluciÃ³n |
|---|---|---|
| `La API key del proveedor no es vÃ¡lida` | `GEMINI_API_KEY` incorrecta o sin permisos | RevÃ­sala en `.env` |
| `El modelo solicitado no existe` | Modelo retirado para cuentas nuevas (p. ej. `gemini-2.5-flash`) | Usa `npm run check` y ajusta `DEFAULT_MODEL` |
| `LÃ­mite de peticiones del proveedor alcanzado` | Cuota gratuita de Gemini agotada | Espera o activa facturaciÃ³n en Google AI Studio |
| `this model is currently experiencing high demand` | SaturaciÃ³n temporal del modelo | El fallback ya prueba otro modelo automÃ¡ticamente |
| La respuesta se corta en preguntas largas | `maxTokens` bajo | SÃºbelo o deja que use el valor por defecto |

