SharIA 1.4.0
============

Qué vas a instalar
------------------
SharIA, tu asistente de IA local para Windows. Incluye:

  - Chat, Centro de control del PC y agente
  - Imágenes, vídeo, voz y música
  - Node.js incluido (no hay que instalarlo)
  - ffmpeg incluido (no hay que instalarlo)

¿Usas Linux? Hay un paquete aparte (SharIA-Linux-x86_64.tar.gz) con
instalador ./install.sh. Este .exe es solo para Windows.

Qué necesitas
-------------
  - Windows 10 u 11 de 64 bits
  - Una clave gratuita de Google AI Studio (Gemini)

La primera vez que abras SharIA se abre una ventana para pegar esa
clave. Solo se guarda en tu equipo; nada se sube a GitHub.

Al terminar
-----------
Se creará un acceso directo "SharIA" en el Escritorio y en el menú
Inicio. También tendrás "Ver mi clave", "Usar en el móvil",
"Modo solo PC", "Acceso remoto", "Detener SharIA" y "Desinstalar SharIA".

En el PC ya no tienes que escribir la clave local: SharIA se conecta
sola. Al iniciar Windows arranca directamente en segundo plano, sin
ventanas y sin pedir nada. Si quieres verla o copiarla (por ejemplo,
para otro dispositivo que no use el QR): Inicio -> SharIA -> Ver mi clave.

También puedes usarla desde el celular, sin App Store:
  1. En el PC: Inicio -> SharIA -> Usar en el móvil
  2. Escanea el código QR con el iPhone o Android (misma Wi-Fi).
     El QR abre la página para instalarla en la pantalla de inicio.
  3. La página te da un dominio automático (sharia.TU_IP.sslip.io)
     y la IP por si tu red no resuelve el dominio.
  4. En iPhone: Compartir -> Añadir a pantalla de inicio
  5. El QR conecta el celular automáticamente: no hay que escribir clave.
     El modo móvil se recuerda al reiniciar el PC, así el celular sigue
     entrando. Para volver a solo PC: SharIA.exe --local.

Desde cualquier sitio (fuera de casa)
-------------------------------------
La Wi-Fi solo funciona dentro de casa. Para entrar desde el movil en
cualquier red, sin tocar el router, usa Tailscale (gratis):

  1. Instala Tailscale en el PC: https://tailscale.com/download/windows
  2. Inicia sesion y repite con la misma cuenta en el celular.
  3. En el PC: Inicio -> SharIA -> Acceso remoto
  4. Abre en el celular la direccion https://TU-PC.TU-RED.ts.net

Solo tus dispositivos con Tailscale pueden entrar. Para desactivarlo:
SharIA.exe --remote-off

Actualizaciones automáticas
---------------------------
A partir de la 1.4.0, SharIA comprueba si hay una versión nueva al
arrancar y cada 6 horas. Si la hay, el Centro de control muestra un
aviso con el botón "Actualizar ahora".

  - Descarga el instalador y comprueba su huella SHA-256.
  - Si la huella no coincide, borra el archivo y no ejecuta nada.
  - Instala en silencio, conserva tus claves y vuelve a arrancar sola,
    respetando el modo móvil que tuvieras guardado.

La primera vez hay que instalar esta 1.4.0 a mano. Las siguientes
versiones ya se actualizan desde el panel.

Si Windows muestra un aviso de SmartScreen, pulsa:
  Más información -> Ejecutar de todos modos
No es un virus: el instalador todavía no tiene firma digital de editor.
Cuando la tenga, Windows mostrará el nombre del editor sin ese aviso.

Más información: https://angelmoonblosson-max.github.io/sharia/
