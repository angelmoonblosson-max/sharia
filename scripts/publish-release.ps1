# Publica SharIA en GitHub: crea/actualiza la Release y sube el instalador, el ZIP y el paquete Linux.
#
# Requisitos:
#   - git configurado con credenciales de GitHub (git credential fill)
#   - dist\SharIA-Setup.exe, dist\SharIA-public.zip y dist\SharIA-Linux-x86_64.tar.gz ya generados
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\publish-release.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\publish-release.ps1 -Tag v1.0.1

param([string]$Tag = '')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $root 'dist\SharIA-Setup.exe'
$zip = Join-Path $root 'dist\SharIA-public.zip'
$linux = Join-Path $root 'dist\SharIA-Linux-x86_64.tar.gz'

foreach ($file in @($setup, $zip, $linux)) {
  if (-not (Test-Path $file)) {
    throw "Falta $file. Ejecuta scripts\build-installer.ps1, scripts\build-package.ps1 -Public y scripts\build-linux.ps1."
  }
}

# --- Credenciales de GitHub ----------------------------------------------
$cred = "protocol=https`nhost=github.com`n`n" | git credential fill
$pass = ($cred | Select-String '^password=').Line -replace '^password=',''
if (-not $pass) { throw 'No hay credenciales de GitHub guardadas para git.' }

$remote = (git remote get-url origin).Trim()
if ($remote -notmatch 'github\.com[:/](?<owner>[^/]+)/(?<repo>[^/.]+)') {
  throw "No puedo leer el repositorio desde origin: $remote"
}
$owner = $Matches.owner
$repo = $Matches.repo
$slug = "$owner/$repo"
$headers = @{
  Authorization = "Bearer $pass"
  Accept = 'application/vnd.github+json'
  'User-Agent' = 'SharIA'
}

$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if (-not $Tag) { $Tag = "v$version" }
$shaSetup = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
$shaZip = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
$shaLinux = (Get-FileHash $linux -Algorithm SHA256).Hash.ToLower()

$body = @"
SharIA $version - Asistente de IA local para Windows y Linux.

Windows - Instalador recomendado: SharIA-Setup.exe
  - Instala sin administrador, crea accesos directos y desinstalador.
  - Incluye la app, Node.js y ffmpeg.

Windows - Alternativa portátil: SharIA.zip
  - Descomprime y ejecuta SharIA.exe, sin instalar.

Linux: SharIA-Linux-x86_64.tar.gz
  - Incluye la app, Node.js y ffmpeg (Linux x86_64).
  - Instala sin administrador:
      tar -xzf SharIA-Linux-x86_64.tar.gz
      cd SharIA-Linux
      ./install.sh
  - Deja la app en ~/.local/share/SharIA, el comando "sharia" y una entrada en el menú.
  - Comandos: sharia, sharia --chat, sharia --mobile, sharia --remote, sharia --key, sharia --config, sharia --stop.

Novedades de esta versión
  - La clave local ya no se escribe: en el PC, SharIA se conecta sola.
  - Al iniciar Windows, SharIA arranca en segundo plano y se conecta sin ventanas ni claves.
  - El QR del celular conecta el iPhone o Android automáticamente, sin teclear ninguna clave.
  - Configurar la clave de Gemini ahora es una ventana con botón Pegar y comprobación.
  - SharIA también para Linux: instalador .tar.gz con Node.js y ffmpeg incluidos.
  - SharIA en el celular: Inicio -> SharIA -> Usar en el móvil (o SharIA.exe --mobile / sharia --mobile).
  - Dominio automático en tu Wi-Fi: http://sharia.TU_IP.sslip.io:8787 (la IP sigue disponible como respaldo).
  - Escanea el QR desde el iPhone o Android: abre la página de instalación (misma Wi-Fi).
  - En iPhone: Safari -> Compartir -> Añadir a pantalla de inicio. En Android: Chrome -> Instalar app.
  - El modo móvil se recuerda al reiniciar: el celular sigue entrando. Para volver a solo PC usa --local.
  - Acceso desde cualquier sitio con Tailscale: --remote (privado, HTTPS y sin abrir puertos).
  - Nuevos accesos en el menú de Inicio: "Modo solo PC" y "Acceso remoto".
  - La carpeta del agente usa la ruta del usuario de cada equipo (ya no una ruta fija).
  - En Linux, las funciones propias de Windows (captura de pantalla, procesos, brillo, portapapeles) pueden no estar disponibles; el chat, el agente, los archivos, el vídeo, la música, la voz, el móvil y la API sí funcionan.

Web: https://$owner.github.io/$repo/

SHA-256 instalador: $shaSetup
SHA-256 ZIP: $shaZip
SHA-256 Linux: $shaLinux
"@

$payload = @{
  tag_name = $Tag
  target_commitish = 'main'
  name = "SharIA $version"
  draft = $false
  prerelease = $false
  body = $body
} | ConvertTo-Json
$payloadFile = Join-Path $env:TEMP 'sharia-release.json'
[IO.File]::WriteAllText($payloadFile, $payload, (New-Object System.Text.UTF8Encoding($false)))

# --- Crear o actualizar la Release ---------------------------------------
$release = $null
try {
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$slug/releases/tags/$Tag" -Headers $headers -TimeoutSec 30
} catch {
  $release = $null
}

if ($release) {
  Invoke-RestMethod -Method Patch -Uri "https://api.github.com/repos/$slug/releases/$($release.id)" -Headers $headers -InFile $payloadFile -ContentType 'application/json; charset=utf-8' -TimeoutSec 40 | Out-Null
  Write-Output "Release actualizada: $($release.html_url)"
} else {
  $release = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$slug/releases" -Headers $headers -InFile $payloadFile -ContentType 'application/json; charset=utf-8' -TimeoutSec 40
  Write-Output "Release creada: $($release.html_url)"
}

# --- Reemplazar assets con el mismo nombre ------------------------------
$assets = Invoke-RestMethod -Uri "https://api.github.com/repos/$slug/releases/$($release.id)/assets" -Headers $headers -TimeoutSec 30
foreach ($asset in $assets) {
  if ($asset.name -eq 'SharIA-Setup.exe' -or $asset.name -eq 'SharIA.zip' -or $asset.name -eq 'SharIA-Linux-x86_64.tar.gz') {
    Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$slug/releases/assets/$($asset.id)" -Headers $headers -TimeoutSec 30
    Write-Output "asset anterior borrado: $($asset.name)"
  }
}

foreach ($item in @(
  @{ Path = $setup; Name = 'SharIA-Setup.exe'; Type = 'application/vnd.microsoft.portable-executable' },
  @{ Path = $zip; Name = 'SharIA.zip'; Type = 'application/zip' },
  @{ Path = $linux; Name = 'SharIA-Linux-x86_64.tar.gz'; Type = 'application/gzip' }
)) {
  $size = [math]::Round((Get-Item $item.Path).Length / 1MB, 1)
  Write-Output "Subiendo $($item.Name) ($size MB)..."
  $url = "https://uploads.github.com/repos/$slug/releases/$($release.id)/assets?name=$($item.Name)"
  Invoke-RestMethod -Method Post -Uri $url -Headers $headers -InFile $item.Path -ContentType $item.Type -TimeoutSec 1200 | Out-Null
  Write-Output "  subido"
}

Write-Output ''
Write-Output "Descarga instalador: https://github.com/$slug/releases/latest/download/SharIA-Setup.exe"
Write-Output "Descarga Linux:      https://github.com/$slug/releases/latest/download/SharIA-Linux-x86_64.tar.gz"
Write-Output "Descarga ZIP:        https://github.com/$slug/releases/latest/download/SharIA.zip"
Write-Output "Web:                 https://$owner.github.io/$repo/"
