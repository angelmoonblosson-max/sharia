SharIA 2.0.0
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
Inicio. También tendrás "Ver mi clave", "Abrir en otro PC",
"Modo solo este PC", "Acceso remoto", "Detener SharIA" y "Desinstalar SharIA".

En el PC ya no tienes que escribir la clave local: SharIA se conecta
sola. Al iniciar Windows arranca directamente en segundo plano, sin
ventanas y sin pedir nada. Si quieres verla o copiarla (por ejemplo,
para abrirla desde otro ordenador): Inicio -> SharIA -> Ver mi clave.

Abrirla desde otro ordenador de tu red
--------------------------------------
  1. En el PC: Inicio -> SharIA -> Abrir en otro PC (o SharIA.exe --lan).
  2. La página muestra una dirección, por ejemplo http://192.168.1.7:8787.
  3. En el otro ordenador, ábrela en el navegador y escribe la clave de
     "Ver mi clave". Los dos equipos deben estar en la misma red.
  4. El modo red local se recuerda al reiniciar. Para volver a solo este
     PC: SharIA.exe --local.

Desde cualquier sitio (fuera de casa)
-------------------------------------
La red local solo llega hasta tu casa. Para entrar desde otro ordenador
en cualquier red, sin tocar el router, usa Tailscale (gratis):

  1. Instala Tailscale en los dos PCs: https://tailscale.com/download/windows
  2. Inicia sesión con la misma cuenta en ambos.
  3. En el PC principal: Inicio -> SharIA -> Acceso remoto
  4. Abre en el otro ordenador la dirección https://TU-PC.TU-RED.ts.net

Solo tus equipos con Tailscale pueden entrar. Para desactivarlo:
SharIA.exe --remote-off

Actualizaciones automáticas
---------------------------
A partir de la 1.4.0, SharIA comprueba si hay una versión nueva al
arrancar y cada 6 horas. Si la hay, el Centro de control muestra un
aviso con el botón "Actualizar ahora".

  - Descarga el instalador y comprueba su huella SHA-256.
  - Si la huella no coincide, borra el archivo y no ejecuta nada.
  - Instala en silencio, conserva tus claves y vuelve a arrancar sola,
    respetando el modo red local que tuvieras guardado.

La primera vez hay que instalar esta 2.0.0 a mano. Las siguientes
versiones ya se actualizan desde el panel.

Si Windows muestra un aviso de SmartScreen, pulsa:
  Más información -> Ejecutar de todos modos
No es un virus: el instalador todavía no tiene firma digital de editor.
Cuando la tenga, Windows mostrará el nombre del editor sin ese aviso.

Más información: https://angelmoonblosson-max.github.io/sharia/
