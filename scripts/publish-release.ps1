# Publica SharIA en GitHub: crea/actualiza la Release y sube el instalador y el ZIP.
#
# Requisitos:
#   - git configurado con credenciales de GitHub (git credential fill)
#   - dist\SharIA-Setup.exe y dist\SharIA-public.zip ya generados
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\publish-release.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\publish-release.ps1 -Tag v1.0.1

param([string]$Tag = '')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $root 'dist\SharIA-Setup.exe'
$zip = Join-Path $root 'dist\SharIA-public.zip'

foreach ($file in @($setup, $zip)) {
  if (-not (Test-Path $file)) {
    throw "Falta $file. Ejecuta scripts\build-installer.ps1 y scripts\build-package.ps1 -Public."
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

$body = @"
SharIA $version - Asistente de IA local para Windows.

Instalador recomendado: SharIA-Setup.exe
  - Instala sin administrador, crea accesos directos y desinstalador.
  - Incluye la app, Node.js y ffmpeg.

Alternativa portátil: SharIA.zip
  - Descomprime y ejecuta SharIA.exe, sin instalar.

Novedades de esta versión
  - SharIA en el celular: Inicio -> SharIA -> Usar en el móvil (o SharIA.exe --mobile).
  - Dominio automático en tu Wi-Fi: http://sharia.TU_IP.sslip.io:8787 (la IP sigue disponible como respaldo).
  - Escanea el QR desde el iPhone o Android: abre la página de instalación (misma Wi-Fi).
  - En iPhone: Safari -> Compartir -> Añadir a pantalla de inicio. En Android: Chrome -> Instalar app.
  - Se abre el puerto 8787 solo cuando usas el modo móvil; al abrirla normal vuelve a ser local.

Web: https://$owner.github.io/$repo/

SHA-256 instalador: $shaSetup
SHA-256 ZIP: $shaZip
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
  if ($asset.name -eq 'SharIA-Setup.exe' -or $asset.name -eq 'SharIA.zip') {
    Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$slug/releases/assets/$($asset.id)" -Headers $headers -TimeoutSec 30
    Write-Output "asset anterior borrado: $($asset.name)"
  }
}

foreach ($item in @(
  @{ Path = $setup; Name = 'SharIA-Setup.exe'; Type = 'application/vnd.microsoft.portable-executable' },
  @{ Path = $zip; Name = 'SharIA.zip'; Type = 'application/zip' }
)) {
  $size = [math]::Round((Get-Item $item.Path).Length / 1MB, 1)
  Write-Output "Subiendo $($item.Name) ($size MB)..."
  $url = "https://uploads.github.com/repos/$slug/releases/$($release.id)/assets?name=$($item.Name)"
  Invoke-RestMethod -Method Post -Uri $url -Headers $headers -InFile $item.Path -ContentType $item.Type -TimeoutSec 1200 | Out-Null
  Write-Output "  subido"
}

Write-Output ''
Write-Output "Descarga instalador: https://github.com/$slug/releases/latest/download/SharIA-Setup.exe"
Write-Output "Descarga ZIP:        https://github.com/$slug/releases/latest/download/SharIA.zip"
Write-Output "Web:                 https://$owner.github.io/$repo/"
