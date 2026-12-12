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
$checksums = Join-Path $root 'dist\SHA256SUMS.txt'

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

# --- Paquete pequeño firmado (actualizaciones sin instalador) ------------
Write-Output 'Construyendo y firmando la actualización pequeña...'
& node (Join-Path $PSScriptRoot 'build-app-update.mjs')
if ($LASTEXITCODE -ne 0) { throw 'No pude construir el paquete pequeño de actualización.' }
$appPackage = Join-Path $root "dist\update\SharIA-app-$version.tar.gz"
$manifest = Join-Path $root 'dist\update\update-manifest.json'
$manifestSig = Join-Path $root 'dist\update\update-manifest.json.sig'
foreach ($file in @($appPackage, $manifest, $manifestSig)) {
  if (-not (Test-Path $file)) { throw "Falta $file" }
}

$shaSetup = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
$shaZip = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
$shaLinux = (Get-FileHash $linux -Algorithm SHA256).Hash.ToLower()
$shaApp = (Get-FileHash $appPackage -Algorithm SHA256).Hash.ToLower()

# Archivo de huellas que usa el actualizador como respaldo si GitHub no
# devuelve el digest del asset. Formato estándar de sha256sum.
$checksumText = @(
  "$shaSetup  SharIA-Setup.exe"
  "$shaZip  SharIA.zip"
  "$shaLinux  SharIA-Linux-x86_64.tar.gz"
  "$shaApp  SharIA-app-$version.tar.gz"
) -join "`n"
[IO.File]::WriteAllText($checksums, $checksumText + "`n", (New-Object System.Text.UTF8Encoding($false)))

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
  - El agente distingue una orden de una pregunta y ejecuta al primer intento: si le pides algo, lo hace (antes a veces solo respondía con texto).
  - Control total del PC: abre y cierra programas, ve y cierra procesos por CPU o RAM, y apaga, reinicia, suspende, hiberna o cierra sesión.
  - Capa de seguridad por niveles: normal, peligroso, muy peligroso y bloqueado. Lo muy peligroso pide escribir CONFIRMO; lo bloqueado no se ejecuta nunca (formatear discos, desactivar Defender, tocar el registro crítico, evasiones, etc.).
  - Tarjeta de aprobación en el panel: muestra los motivos, pregunta «¿Estás seguro de que quieres realizar esta acción?» y en las acciones muy peligrosas exige escribir CONFIRMO.
  - Se mantiene la app Android (APK), la PWA para iPhone/iPad, la actualización pequeña firmada (Ed25519, SHA-256 por archivo y rollback automático) y el botón «Buscar actualización».
  - Se mantienen la clave local automática, el QR del celular, Tailscale y Linux.

  El APK necesita el PC encendido y en la misma Wi-Fi (o conectado por Tailscale): la IA
  sigue corriendo en tu PC, el móvil es la ventana.

  Si vienes de la 1.3.3 o anterior, instala esta versión a mano una vez. Desde la 1.4.0
  las siguientes se actualizan desde el propio panel.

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
  if ($asset.name -eq 'SharIA-Setup.exe' -or $asset.name -eq 'SharIA.zip' -or
      $asset.name -eq 'SharIA-Linux-x86_64.tar.gz' -or $asset.name -eq 'SHA256SUMS.txt' -or
      $asset.name -eq 'update-manifest.json' -or $asset.name -eq 'update-manifest.json.sig' -or
      $asset.name -like 'SharIA-app-*.tar.gz') {
    Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$slug/releases/assets/$($asset.id)" -Headers $headers -TimeoutSec 30
    Write-Output "asset anterior borrado: $($asset.name)"
  }
}

foreach ($item in @(
  @{ Path = $setup; Name = 'SharIA-Setup.exe'; Type = 'application/vnd.microsoft.portable-executable' },
  @{ Path = $zip; Name = 'SharIA.zip'; Type = 'application/zip' },
  @{ Path = $linux; Name = 'SharIA-Linux-x86_64.tar.gz'; Type = 'application/gzip' },
  @{ Path = $appPackage; Name = "SharIA-app-$version.tar.gz"; Type = 'application/gzip' },
  @{ Path = $manifest; Name = 'update-manifest.json'; Type = 'application/json' },
  @{ Path = $manifestSig; Name = 'update-manifest.json.sig'; Type = 'application/octet-stream' },
  @{ Path = $checksums; Name = 'SHA256SUMS.txt'; Type = 'text/plain' }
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
Write-Output "Huellas SHA-256:     https://github.com/$slug/releases/latest/download/SHA256SUMS.txt"
Write-Output "Web:                 https://$owner.github.io/$repo/"
