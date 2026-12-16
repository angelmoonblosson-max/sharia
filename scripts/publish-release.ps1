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
$linuxArm = Join-Path $root 'dist\SharIA-Linux-aarch64.tar.gz'
$hasArm = Test-Path $linuxArm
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
$shaLinuxArm = if ($hasArm) { (Get-FileHash $linuxArm -Algorithm SHA256).Hash.ToLower() } else { '' }
$shaApp = (Get-FileHash $appPackage -Algorithm SHA256).Hash.ToLower()

# Archivo de huellas que usa el actualizador como respaldo si GitHub no
# devuelve el digest del asset. Formato estándar de sha256sum.
$checksumLines = @(
  "$shaSetup  SharIA-Setup.exe"
  "$shaZip  SharIA.zip"
  "$shaLinux  SharIA-Linux-x86_64.tar.gz"
  "$shaApp  SharIA-app-$version.tar.gz"
)
if ($hasArm) { $checksumLines += "$shaLinuxArm  SharIA-Linux-aarch64.tar.gz" }
$checksumText = $checksumLines -join "`n"
[IO.File]::WriteAllText($checksums, $checksumText + "`n", (New-Object System.Text.UTF8Encoding($false)))

$body = @"
SharIA $version - Asistente de IA local para ordenadores Windows y Linux.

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
  - Comandos: sharia, sharia --chat, sharia --lan, sharia --local, sharia --remote, sharia --key, sharia --config, sharia --stop.
$(if ($hasArm) { @"

Linux ARM64: SharIA-Linux-aarch64.tar.gz
  - Para Raspberry Pi, servidores Ampere y equipos ARM de 64 bits.
  - Mismos comandos que la versión x86_64.
"@ })

Novedades de esta versión
  - Nuevo modo «Sin límites», abajo junto a «Modo peligroso»: hay que pulsar «Seguro» tres veces
    (¿Seguro? → ¿De verdad estás seguro? → ¿En serio estás seguro?). Después la IA puede hacer
    absolutamente todo sin pedir permiso: cualquier archivo o ruta del equipo, cualquier comando,
    Windows, el registro y también reescribir su propio código para aplicarlo al reiniciarse.
  - El modo Sin límites no se guarda: al recargar la página o cerrar la app vuelve el modo Preguntar.
  - Se mantiene todo lo de la 2.0.0: SharIA es solo para ordenadores Windows y Linux, sin Android,
    APK, QR ni página para teléfonos. Abrir desde otro PC sigue disponible con «Abrir en otro PC»
    (--lan), Wi-Fi o Tailscale.
  - Se mantienen el fondo propio, el diseñador con IA, la personalización total, el agente con
    niveles de seguridad y CONFIRMO, la actualización pequeña firmada con rollback y la limpieza
    automática de restos móviles al arrancar.
  - 180 pruebas automáticas (saneado, fondo, preferencias de la IA, diseñador, persistencia,
    reinicio, menú y Sin límites), CI en Windows y Linux, paquetes reproducibles y privacidad publicada.

  Si vienes de la 1.9.0 o anterior, esta versión se instala sola desde el panel. SharIA es solo
  para ordenadores: el móvil ya no forma parte del producto.

Web: https://$owner.github.io/$repo/

SHA-256 instalador: $shaSetup
SHA-256 ZIP: $shaZip
SHA-256 Linux: $shaLinux
$(if ($hasArm) { "SHA-256 Linux ARM64: $shaLinuxArm" })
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

# --- Subir assets: solo lo que cambió, con reintentos --------------------
$existing = @{}
$listed = Invoke-RestMethod -Uri "https://api.github.com/repos/$slug/releases/$($release.id)/assets?per_page=100" -Headers $headers -TimeoutSec 30
foreach ($asset in $listed) { $existing[$asset.name] = $asset }

$uploads = @(
  @{ Path = $setup; Name = 'SharIA-Setup.exe'; Type = 'application/vnd.microsoft.portable-executable' },
  @{ Path = $zip; Name = 'SharIA.zip'; Type = 'application/zip' },
  @{ Path = $linux; Name = 'SharIA-Linux-x86_64.tar.gz'; Type = 'application/gzip' }
)
if ($hasArm) {
  $uploads += @{ Path = $linuxArm; Name = 'SharIA-Linux-aarch64.tar.gz'; Type = 'application/gzip' }
}
$uploads += @(
  @{ Path = $appPackage; Name = "SharIA-app-$version.tar.gz"; Type = 'application/gzip' },
  @{ Path = $manifest; Name = 'update-manifest.json'; Type = 'application/json' },
  @{ Path = $manifestSig; Name = 'update-manifest.json.sig'; Type = 'application/octet-stream' },
  @{ Path = $checksums; Name = 'SHA256SUMS.txt'; Type = 'text/plain' }
)

$failed = @()
foreach ($item in $uploads) {
  $file = Get-Item $item.Path
  $size = [math]::Round($file.Length / 1MB, 1)
  $localSha = (Get-FileHash $item.Path -Algorithm SHA256).Hash.ToLower()
  $current = $existing[$item.Name]
  if ($current) {
    $remoteSha = ([string]$current.digest) -replace '^sha256:', ''
    if ($remoteSha -eq $localSha) {
      Write-Output "sin cambios: $($item.Name)"
      continue
    }
    Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$slug/releases/assets/$($current.id)" -Headers $headers -TimeoutSec 30
    Write-Output "asset anterior borrado: $($item.Name)"
  }

  $url = "https://uploads.github.com/repos/$slug/releases/$($release.id)/assets?name=$($item.Name)"
  $done = $false
  for ($attempt = 1; $attempt -le 3 -and -not $done; $attempt++) {
    Write-Output "Subiendo $($item.Name) ($size MB, intento $attempt)..."
    try {
      Invoke-RestMethod -Method Post -Uri $url -Headers $headers -InFile $item.Path -ContentType $item.Type -TimeoutSec 1200 | Out-Null
      $done = $true
      Write-Output '  subido'
    } catch {
      $ex = "$($_.Exception.Message) $($_.ErrorDetails.Message)"
      if ($ex -match 'already_exists') {
        # Si otro proceso (CI, otra ejecución) ya subió ese asset, se conserva.
        Write-Output "  ya existía (se conserva): $($item.Name)"
        $done = $true
      } else {
        Write-Output "  fallo: $($_.Exception.Message)"
        if ($attempt -lt 3) { Start-Sleep -Seconds (5 * $attempt) }
      }
    }
  }
  if (-not $done) { $failed += $item.Name }
}
if ($failed.Count) {
  throw "No se pudieron subir: $($failed -join ', '). Vuelve a ejecutar el script: los assets que ya están bien se conservan."
}

Write-Output ''
Write-Output "Descarga instalador: https://github.com/$slug/releases/latest/download/SharIA-Setup.exe"
Write-Output "Descarga Linux:      https://github.com/$slug/releases/latest/download/SharIA-Linux-x86_64.tar.gz"
Write-Output "Descarga ZIP:        https://github.com/$slug/releases/latest/download/SharIA.zip"
Write-Output "Huellas SHA-256:     https://github.com/$slug/releases/latest/download/SHA256SUMS.txt"
Write-Output "Web:                 https://$owner.github.io/$repo/"
