# Genera "SharIA-Linux-x86_64.tar.gz": app + Node.js + ffmpeg para Linux.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\build-linux.ps1
#
# Requiere: curl.exe y Python 3 (para descomprimir .tar.xz y conservar permisos).
# El paquete se crea en dist\SharIA-Linux-x86_64.tar.gz.

param([switch]$ForceDownload)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$cache = Join-Path $dist 'linux-cache'
$stageRoot = Join-Path $dist 'linux'
$stage = Join-Path $stageRoot 'SharIA-Linux'
$archive = Join-Path $dist 'SharIA-Linux-x86_64.tar.gz'
$nodeVersion = 'v24.12.0'

$python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $python) { throw 'Necesito Python 3 para crear el paquete de Linux.' }
$tarTools = Join-Path $PSScriptRoot 'linux\tar-tools.py'

New-Item -ItemType Directory -Path $cache -Force | Out-Null
New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null

function Get-RemoteFile([string]$Url, [string]$Path) {
  if ((Test-Path $Path) -and -not $ForceDownload) { return }
  Write-Output ("Descargando " + (Split-Path $Path -Leaf) + "...")
  & curl.exe -L --fail --silent --show-error -o $Path $Url
  if ($LASTEXITCODE -ne 0) { throw "No pude descargar $Url" }
}

$nodeTar = Join-Path $cache "node-$nodeVersion-linux-x64.tar.xz"
$ffmpegTar = Join-Path $cache 'ffmpeg-release-amd64-static.tar.xz'
Get-RemoteFile "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-linux-x64.tar.xz" $nodeTar
Get-RemoteFile 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz' $ffmpegTar

$nodeDir = Join-Path $cache 'node'
$nodeBin = Join-Path $nodeDir "node-$nodeVersion-linux-x64\bin\node"
if (-not (Test-Path $nodeBin)) {
  if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
  Write-Output 'Extrayendo Node.js para Linux...'
  & $python $tarTools extract $nodeTar $nodeDir
  if ($LASTEXITCODE -ne 0) { throw 'No pude extraer Node.js.' }
}
if (-not (Test-Path $nodeBin)) { throw 'La descarga de Node.js no contenía bin/node.' }

$ffmpegDir = Join-Path $cache 'ffmpeg'
if (-not (Test-Path $ffmpegDir)) {
  Write-Output 'Extrayendo ffmpeg para Linux...'
  & $python $tarTools extract $ffmpegTar $ffmpegDir
  if ($LASTEXITCODE -ne 0) { throw 'No pude extraer ffmpeg.' }
}
$ffmpeg = Get-ChildItem $ffmpegDir -Recurse -File -Filter 'ffmpeg' | Select-Object -First 1
$ffprobe = Get-ChildItem $ffmpegDir -Recurse -File -Filter 'ffprobe' | Select-Object -First 1
if (-not $ffmpeg) { throw 'No encuentro el ejecutable ffmpeg de Linux.' }

# --- Preparar la carpeta ---------------------------------------------------
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null

Write-Output 'Copiando la aplicación...'
foreach ($dir in @('src', 'public', 'assets')) {
  Copy-Item (Join-Path $root $dir) -Destination $stage -Recurse -Force
}
foreach ($file in @('package.json', 'README.md', 'LICENSE', '.env.example')) {
  Copy-Item (Join-Path $root $file) -Destination $stage -Force
}
foreach ($file in @('SharIA', 'install.sh', 'uninstall.sh', 'LEEME-LINUX.txt')) {
  Copy-Item (Join-Path $PSScriptRoot "linux\$file") -Destination $stage -Force
}

Write-Output 'Incluyendo Node.js (motor)...'
$binDir = Join-Path $stage 'bin'
New-Item -ItemType Directory -Path $binDir -Force | Out-Null
Copy-Item $nodeBin (Join-Path $binDir 'node') -Force

Write-Output 'Incluyendo ffmpeg...'
$ffDir = Join-Path $binDir 'ffmpeg'
New-Item -ItemType Directory -Path $ffDir -Force | Out-Null
Copy-Item $ffmpeg.FullName (Join-Path $ffDir 'ffmpeg') -Force
if ($ffprobe) { Copy-Item $ffprobe.FullName (Join-Path $ffDir 'ffprobe') -Force }

# Los scripts deben tener saltos LF (no CRLF) para que Linux los ejecute.
foreach ($file in @('SharIA', 'install.sh', 'uninstall.sh', 'LEEME-LINUX.txt')) {
  $path = Join-Path $stage $file
  $text = [System.IO.File]::ReadAllText($path) -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
}

# --- Comprobar que los binarios son de Linux ------------------------------
function Test-Elf([string]$Path) {
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  return ($bytes.Length -gt 4 -and $bytes[0] -eq 0x7F -and $bytes[1] -eq 0x45 -and $bytes[2] -eq 0x4C -and $bytes[3] -eq 0x46)
}
if (-not (Test-Elf (Join-Path $binDir 'node'))) { throw 'El Node incluido no es un binario ELF de Linux.' }
if (-not (Test-Elf (Join-Path $ffDir 'ffmpeg'))) { throw 'El ffmpeg incluido no es un binario ELF de Linux.' }

# --- Crear el tar.gz conservando permisos ---------------------------------
Write-Output 'Comprimiendo el paquete de Linux (puede tardar un poco)...'
& $python $tarTools pack $stage $archive 'SharIA-Linux'
if ($LASTEXITCODE -ne 0) { throw 'No pude crear el tar.gz.' }

$sizeMb = [math]::Round((Get-Item $archive).Length / 1MB, 1)
Write-Output ''
Write-Output ("Listo: " + $archive + " (" + $sizeMb + " MB)")
Write-Output 'Instalar en Linux:'
Write-Output '  tar -xzf SharIA-Linux-x86_64.tar.gz'
Write-Output '  cd SharIA-Linux'
Write-Output '  ./install.sh'
