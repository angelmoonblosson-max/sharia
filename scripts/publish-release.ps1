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
$apk = Join-Path $root 'dist\SharIA-Android.apk'
$hasApk = Test-Path $apk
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
$shaApk = if ($hasApk) { (Get-FileHash $apk -Algorithm SHA256).Hash.ToLower() } else { '' }

# Archivo de huellas que usa el actualizador como respaldo si GitHub no
# devuelve el digest del asset. Formato estándar de sha256sum.
$checksumLines = @(
  "$shaSetup  SharIA-Setup.exe"
  "$shaZip  SharIA.zip"
  "$shaLinux  SharIA-Linux-x86_64.tar.gz"
  "$shaApp  SharIA-app-$version.tar.gz"
)
if ($hasArm) { $checksumLines += "$shaLinuxArm  SharIA-Linux-aarch64.tar.gz" }
if ($hasApk) { $checksumLines += "$shaApk  SharIA-Android.apk" }
$checksumText = $checksumLines -join "`n"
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
$(if ($hasArm) { @"

Linux ARM64: SharIA-Linux-aarch64.tar.gz
  - Para Raspberry Pi, servidores Ampere y equipos ARM de 64 bits.
  - Mismos comandos que la versión x86_64.
"@ })

Novedades de esta versión
  - Fondo propio: sube una foto, un dibujo o un patrón y decora toda la app con opacidad, desenfoque, oscurecido, ajuste (cubrir, entera o repetida), posición y fondo fijo. También viste la página del móvil.
  - Diseñador con IA dentro del estudio: describe cómo la quieres o adjunta una foto de referencia. Te propone los cambios, los ves en la vista previa y los aplicas tú. La foto se puede usar directamente de fondo, avatar o logo.
  - Sección «La IA»: modelo, creatividad, longitud máxima, estilo de respuesta, emojis, sugerencias, lectura en voz alta, sonido al terminar y avisos del sistema.
  - Personalización total anterior: nombre, avatar y logotipo; personalidad libre («como un gatito»), color de acento, luz, resplandor, redondeo, densidad, tipografía, enlaces del menú y CSS propio.
  - Todo se guarda en ui.json y se comparte entre PC y móvil. La personalidad, la longitud y los emojis solo cambian cómo habla la IA: nunca la verdad, las reglas de seguridad ni lo que puede hacer el agente.
  - 176 pruebas automáticas (saneado, fondo, preferencias de la IA, diseñador, persistencia, reinicio y menú), CI en Windows y Linux, paquetes reproducibles y política de privacidad publicada en docs/PRIVACIDAD.md.
  - Se mantienen el agente con niveles de seguridad y CONFIRMO, la actualización pequeña firmada (Ed25519, SHA-256 y rollback), el QR, Tailscale y la clave local automática.
  - Móvil: la app entra directa al chat, el QR usa la IP directa del PC y el APK se actualiza solo cada 6 horas con verificación SHA-256.

  APK de Android: SharIA-Android.apk (también en la web, con actualización automática)
  https://angelmoonblosson-max.github.io/sharia/apk/SharIA-Android.apk

  El APK necesita el PC encendido y en la misma Wi-Fi (o conectado por Tailscale): la IA
  sigue corriendo en tu PC, el móvil es la ventana.

  Si vienes de la 1.3.3 o anterior, instala esta versión a mano una vez. Desde la 1.4.0
  las siguientes se actualizan desde el propio panel.

Web: https://$owner.github.io/$repo/

SHA-256 instalador: $shaSetup
SHA-256 ZIP: $shaZip
SHA-256 Linux: $shaLinux
$(if ($hasArm) { "SHA-256 Linux ARM64: $shaLinuxArm" })
$(if ($hasApk) { "SHA-256 APK: $shaApk" })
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
      $asset.name -eq 'SharIA-Linux-x86_64.tar.gz' -or $asset.name -eq 'SharIA-Linux-aarch64.tar.gz' -or
      $asset.name -eq 'SHA256SUMS.txt' -or
      $asset.name -eq 'update-manifest.json' -or $asset.name -eq 'update-manifest.json.sig' -or
      $asset.name -eq 'SharIA-Android.apk' -or
      $asset.name -like 'SharIA-app-*.tar.gz' -or $asset.name -like 'SharIA-*-Android.apk') {
    Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$slug/releases/assets/$($asset.id)" -Headers $headers -TimeoutSec 30
    Write-Output "asset anterior borrado: $($asset.name)"
  }
}

$uploads = @(
  @{ Path = $setup; Name = 'SharIA-Setup.exe'; Type = 'application/vnd.microsoft.portable-executable' },
  @{ Path = $zip; Name = 'SharIA.zip'; Type = 'application/zip' },
  @{ Path = $linux; Name = 'SharIA-Linux-x86_64.tar.gz'; Type = 'application/gzip' }
)
if ($hasArm) {
  $uploads += @{ Path = $linuxArm; Name = 'SharIA-Linux-aarch64.tar.gz'; Type = 'application/gzip' }
}
if ($hasApk) {
  $apkName = "SharIA-$version-Android.apk"
  $uploads += @{ Path = $apk; Name = 'SharIA-Android.apk'; Type = 'application/vnd.android.package-archive' }
  if (Test-Path (Join-Path $root "dist\$apkName")) {
    $uploads += @{ Path = (Join-Path $root "dist\$apkName"); Name = $apkName; Type = 'application/vnd.android.package-archive' }
  }
}
$uploads += @(
  @{ Path = $appPackage; Name = "SharIA-app-$version.tar.gz"; Type = 'application/gzip' },
  @{ Path = $manifest; Name = 'update-manifest.json'; Type = 'application/json' },
  @{ Path = $manifestSig; Name = 'update-manifest.json.sig'; Type = 'application/octet-stream' },
  @{ Path = $checksums; Name = 'SHA256SUMS.txt'; Type = 'text/plain' }
)

foreach ($item in $uploads) {
  $size = [math]::Round((Get-Item $item.Path).Length / 1MB, 1)
  Write-Output "Subiendo $($item.Name) ($size MB)..."
  $url = "https://uploads.github.com/repos/$slug/releases/$($release.id)/assets?name=$($item.Name)"
  try {
    Invoke-RestMethod -Method Post -Uri $url -Headers $headers -InFile $item.Path -ContentType $item.Type -TimeoutSec 1200 | Out-Null
    Write-Output "  subido"
  } catch {
    # Si otro proceso (CI, otra ejecución) ya subió ese asset, se conserva y se sigue.
    $ex = "$($_.Exception.Message) $($_.ErrorDetails.Message)"
    if ($ex -match 'already_exists') {
      Write-Output "  ya existía (se conserva): $($item.Name)"
    } else {
      throw
    }
  }
}

Write-Output ''
Write-Output "Descarga instalador: https://github.com/$slug/releases/latest/download/SharIA-Setup.exe"
Write-Output "Descarga Linux:      https://github.com/$slug/releases/latest/download/SharIA-Linux-x86_64.tar.gz"
Write-Output "Descarga ZIP:        https://github.com/$slug/releases/latest/download/SharIA.zip"
Write-Output "Huellas SHA-256:     https://github.com/$slug/releases/latest/download/SHA256SUMS.txt"
Write-Output "Web:                 https://$owner.github.io/$repo/"
