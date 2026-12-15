# Genera "SharIA.zip": la app completa, lista para descargar y usar en otro PC.
#
# Incluye:
#   - SharIA.exe (lanzador nativo, sin consola)
#   - node.exe (motor, no hace falta instalar Node.js)
#   - ffmpeg.exe y ffprobe.exe (vídeo, música y audio)
#   - interfaz, Centro de control, scripts e instrucciones
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\build-package.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\build-package.ps1 -Public
#
# El ZIP normal se crea en la carpeta del proyecto y se copia al Escritorio.
# El ZIP -Public no lleva claves y sirve para publicarlo en GitHub.

param([switch]$Public)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'SharIA.exe'
$icon = Join-Path $root 'assets\ia.ico'
$dist = Join-Path $root 'dist'
if ($Public) {
  $stage = Join-Path $dist 'public\SharIA'
  $zip = Join-Path $dist 'SharIA-public.zip'
} else {
  $stage = Join-Path $dist 'SharIA'
  $zip = Join-Path $root 'SharIA.zip'
}
$version = '1.0.0'
try { $version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version } catch { }

# --- Asegurar que existe el ejecutable y el icono -------------------------
if (-not (Test-Path $icon)) {
  & (Join-Path $PSScriptRoot 'make-icon.ps1')
}
if (-not (Test-Path $exe)) {
  & (Join-Path $PSScriptRoot 'build-exe.ps1')
}
if (-not (Test-Path $exe)) {
  throw 'No se pudo crear SharIA.exe.'
}

# --- Localizar un Node.js real (no un lanzador/shim) ----------------------
$nodeCandidates = @(
  (Get-Command node.exe -ErrorAction SilentlyContinue).Source,
  'C:\Program Files\nodejs\node.exe',
  'C:\Program Files (x86)\nodejs\node.exe'
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique

$node = $nodeCandidates |
  Where-Object { (Get-Item $_).Length -gt 30MB } |
  Select-Object -First 1
if (-not $node) {
  throw 'No encuentro un node.exe real para incluir en el paquete. Instala Node.js 20 o superior.'
}

# --- Preparar la carpeta del paquete --------------------------------------
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null

Write-Output 'Copiando la aplicación...'
foreach ($dir in @('src', 'public', 'assets', 'docs')) {
  Copy-Item (Join-Path $root $dir) -Destination $stage -Recurse -Force
}

$scriptsOut = Join-Path $stage 'scripts'
New-Item -ItemType Directory -Path $scriptsOut -Force | Out-Null
foreach ($file in @(
  'install.ps1',
  'uninstall.ps1',
  'build-exe.ps1',
  'make-icon.ps1',
  'stop-server.ps1',
  'configurar.ps1',
  'check-models.mjs',
  'autostart-on.bat',
  'autostart-off.bat',
  'launcher.cs',
  'launcher.manifest'
)) {
  Copy-Item (Join-Path $PSScriptRoot $file) -Destination $scriptsOut -Force
}

foreach ($file in @(
  'SharIA.exe',
  'package.json',
  'README.md',
  'instalar.bat',
  'desinstalar.bat',
  'CONFIGURAR.bat',
  'start.bat',
  'stop.bat',
  '.env.example'
)) {
  Copy-Item (Join-Path $root $file) -Destination $stage -Force
}

Write-Output 'Incluyendo Node.js (motor)...'
Copy-Item $node (Join-Path $stage 'node.exe') -Force

# --- ffmpeg y ffprobe (solo los ejecutables, sin documentación) -----------
$ffmpegRoot = Join-Path $root 'bin\ffmpeg'
$ffmpeg = Get-ChildItem $ffmpegRoot -Recurse -Filter 'ffmpeg.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
$ffprobe = Get-ChildItem $ffmpegRoot -Recurse -Filter 'ffprobe.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
$binOut = Join-Path $stage 'bin\ffmpeg'
New-Item -ItemType Directory -Path $binOut -Force | Out-Null
if ($ffmpeg) {
  Write-Output 'Incluyendo ffmpeg...'
  Copy-Item $ffmpeg.FullName (Join-Path $binOut 'ffmpeg.exe') -Force
  if ($ffprobe) { Copy-Item $ffprobe.FullName (Join-Path $binOut 'ffprobe.exe') -Force }
} else {
  Write-Warning 'No hay ffmpeg local. La app lo descargará la primera vez que se pida un vídeo.'
}

# --- Configuración ---------------------------------------------------------
if ($Public) {
  # El paquete público no lleva secretos: se configuran con CONFIGURAR.bat.
  Write-Output 'Paquete público: sin claves (se configuran al instalar).'
} else {
  # Se quita la ruta absoluta para que cada PC use su propia carpeta de usuario.
  $envText = Get-Content (Join-Path $root '.env') -Raw
  $envText = [regex]::Replace($envText, '(?m)^[ \t]*AGENT_WORKDIR=.*\r?\n?', '')
  $envOut = Join-Path $stage '.env'
  [System.IO.File]::WriteAllText($envOut, $envText, (New-Object System.Text.UTF8Encoding($false)))
}

if ($Public) {
  $readme = @'
SharIA - LEEME PRIMERO
=====================

1. Descomprime este ZIP (clic derecho -> Extraer todo).
   Por ejemplo en: C:\Users\TU_USUARIO\Apps\SharIA

2. Configura tu clave de Gemini:
   - Doble clic en "CONFIGURAR.bat".
   - Abre https://aistudio.google.com/apikey, crea una clave y pégala.
   - La clave local de acceso ya no se escribe: en el PC se conecta sola.
   - Al iniciar Windows, SharIA arranca en segundo plano y se conecta
     automáticamente, sin ventanas. Para verla: SharIA.exe --key.

3. Entra en la carpeta y haz doble clic en "SharIA.exe".
   - Se abre el Centro de control en una ventana propia.
   - No hace falta instalar Node.js ni ffmpeg: ya vienen dentro.
   - Si Windows muestra SmartScreen: "Más información" -> "Ejecutar de todos modos".

4. Opcional: doble clic en "instalar.bat" para crear los accesos directos
   "SharIA", "Ver mi clave", "Abrir en otro PC", "Modo solo este PC", "Acceso remoto" y "Detener SharIA".
   También activa el arranque con Windows: la clave se conecta sola al
   iniciar sesión, sin ventanas ni claves.

5. Para abrirla desde otro ordenador de tu red: abre "Abrir en otro PC"
   (o SharIA.exe --lan). Muestra la dirección, por ejemplo
   http://192.168.1.7:8787, y la clave está en "Ver mi clave". Los dos
   equipos deben estar en la misma Wi-Fi o por cable. El modo red local se
   recuerda al reiniciar; para volver a solo este PC usa SharIA.exe --local.

6. Para usarla desde otro ordenador fuera de casa: instala Tailscale
   (gratis) en los dos PCs, inicia sesión con la misma cuenta y abre
   "Acceso remoto" (o SharIA.exe --remote). Te dará una dirección HTTPS
   privada. El router no se toca.

Cómo se usa:
  SharIA.exe            -> Centro de control
  SharIA.exe --chat     -> Chat directamente
  SharIA.exe --key      -> Ver mi clave de acceso
  SharIA.exe --startup  -> Arranque silencioso (lo usa el inicio de Windows)
  SharIA.exe --welcome  -> Ver la clave y dejar el motor listo (manual)
  SharIA.exe --lan      -> Abrir en otro PC de la red local; se recuerda
  SharIA.exe --local    -> Volver a modo solo este PC (desactiva --lan)
  SharIA.exe --remote   -> Acceso privado desde cualquier sitio (Tailscale)
  SharIA.exe --remote-off -> Desactiva el acceso remoto
  SharIA.exe --stop     -> Detener el servidor
  SharIA.exe --no-open  -> Arrancar sin abrir el navegador (diagnóstico)

IMPORTANTE:
  SharIA se ejecuta en TU PC, no en GitHub. GitHub solo aloja la descarga.
  Necesita una clave de Gemini (Google AI Studio) para responder.
  Nunca compartas tu archivo .env con nadie.
'@
} else {
  $readme = @'
SharIA - LEEME PRIMERO
=====================

1. Descomprime este ZIP (clic derecho -> Extraer todo).
   Por ejemplo en: C:\Users\TU_USUARIO\Apps\SharIA

2. Entra en la carpeta y haz doble clic en "SharIA.exe".
   - Se abre el Centro de control en una ventana propia.
   - No hace falta instalar Node.js ni ffmpeg: ya vienen dentro.
   - Si Windows muestra SmartScreen: "Más información" -> "Ejecutar de todos modos".

3. Opcional: doble clic en "instalar.bat" para crear los accesos directos
   "SharIA", "Ver mi clave", "Abrir en otro PC", "Modo solo este PC", "Acceso remoto" y "Detener SharIA".
   También activa el arranque con Windows: la clave se conecta sola al
   iniciar sesión, sin ventanas ni claves.

4. Para abrirla desde otro ordenador de tu red: abre "Abrir en otro PC"
   (o SharIA.exe --lan). Muestra la dirección, por ejemplo
   http://192.168.1.7:8787, y la clave está en "Ver mi clave". Los dos
   equipos deben estar en la misma Wi-Fi o por cable. El modo red local se
   recuerda al reiniciar; para volver a solo este PC usa SharIA.exe --local.

5. Para usarla desde otro ordenador fuera de casa: instala Tailscale
   (gratis) en los dos PCs, inicia sesión con la misma cuenta y abre
   "Acceso remoto" (o SharIA.exe --remote). Te dará una dirección HTTPS
   privada. El router no se toca.

Cómo se usa:
  SharIA.exe            -> Centro de control
  SharIA.exe --chat     -> Chat directamente
  SharIA.exe --key      -> Ver mi clave de acceso
  SharIA.exe --startup  -> Arranque silencioso (lo usa el inicio de Windows)
  SharIA.exe --welcome  -> Ver la clave y dejar el motor listo (manual)
  SharIA.exe --lan      -> Abrir en otro PC de la red local; se recuerda
  SharIA.exe --local    -> Volver a modo solo este PC (desactiva --lan)
  SharIA.exe --remote   -> Acceso privado desde cualquier sitio (Tailscale)
  SharIA.exe --remote-off -> Desactiva el acceso remoto
  SharIA.exe --stop     -> Detener el servidor
  SharIA.exe --no-open  -> Arrancar sin abrir el navegador (diagnóstico)

IMPORTANTE:
  Este ZIP incluye tu clave de Gemini y tu clave local de acceso.
  NO lo compartas tal cual. Si quieres pasárselo a otra persona, usa
  el paquete público sin claves que se genera con -Public.
  La carpeta de trabajo de la IA se crea sola en la carpeta del usuario.
'@
}
[System.IO.File]::WriteAllText((Join-Path $stage 'LEEME PRIMERO.txt'), $readme, (New-Object System.Text.UTF8Encoding($true)))

# --- Firma opcional del ejecutable ----------------------------------------
$sign = Join-Path $PSScriptRoot 'sign.ps1'
$stageExe = Join-Path $stage 'SharIA.exe'
if ((Test-Path $sign) -and (Test-Path $stageExe)) { & $sign $stageExe }

# --- Crear el ZIP (reproducible) ------------------------------------------
Write-Output 'Comprimiendo el paquete (puede tardar un poco)...'

function New-ReproducibleZip([string]$Source, [string]$Destination, [int]$Epoch) {
  $destDir = Split-Path -Parent $Destination
  New-Item -ItemType Directory -Path $destDir -Force | Out-Null
  if (Test-Path $Destination) { Remove-Item $Destination -Force }

  Add-Type -AssemblyName System.IO.Compression | Out-Null
  Add-Type -AssemblyName System.IO.Compression.FileSystem | Out-Null
  $fixed = [DateTimeOffset]::FromUnixTimeSeconds($Epoch).UtcDateTime

  $stream = [System.IO.File]::Open($Destination, [System.IO.FileMode]::CreateNew)
  try {
    $zip = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
      $base = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\', '/')
      Get-ChildItem -LiteralPath $Source -Recurse -File | Sort-Object FullName | ForEach-Object {
        $rel = $_.FullName.Substring($base.Length).TrimStart('\', '/').Replace('\', '/')
        $entry = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Fastest)
        $entry.LastWriteTime = $fixed
        $input = [System.IO.File]::OpenRead($_.FullName)
        try {
          $output = $entry.Open()
          try { $input.CopyTo($output) } finally { $output.Dispose() }
        } finally { $input.Dispose() }
      }
    } finally { $zip.Dispose() }
  } finally { $stream.Dispose() }
}

$epoch = [int]([DateTimeOffset]::new(2023, 11, 14, 22, 13, 20, [TimeSpan]::Zero).ToUnixTimeSeconds())
if ($env:SOURCE_DATE_EPOCH) {
  $parsed = 0
  if ([int]::TryParse($env:SOURCE_DATE_EPOCH, [ref]$parsed) -and $parsed -gt 0) { $epoch = $parsed }
}
New-ReproducibleZip -Source $stage -Destination $zip -Epoch $epoch

$sizeMb = [math]::Round((Get-Item $zip).Length / 1MB, 1)

Write-Output ''
Write-Output ("Listo: " + $zip + " (" + $sizeMb + " MB)")
if (-not $Public) {
  $desktopZip = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SharIA.zip'
  Copy-Item $zip $desktopZip -Force
  Write-Output ("Copia en el Escritorio: " + $desktopZip)
}
Write-Output 'Doble clic en el ZIP -> Extraer todo -> SharIA.exe'
