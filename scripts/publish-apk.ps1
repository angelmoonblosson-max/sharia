# Publica el APK para que los celulares se actualicen solos.
#
# Copia el APK a apk\SharIA-Android.apk, escribe apk\latest.json con su
# versionCode y su SHA-256, y lo sube a GitHub. La web (GitHub Pages) sirve
# esos dos archivos y la app Android los consulta cada 6 horas.
#
# Uso:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\publish-apk.ps1
#   powershell ... -File scripts\publish-apk.ps1 -Apk "ruta\SharIA.apk"
#   powershell ... -File scripts\publish-apk.ps1 -NoPush

param(
    [string]$Apk = 'dist\SharIA-Android.apk',
    [switch]$NoPush
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path $Apk)) { $Apk = Join-Path $root $Apk }
if (-not (Test-Path $Apk)) { throw "No encuentro el APK: $Apk" }

$pkg = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = [string]$pkg.version
$parts = $version.Split('.')
$patch = 0
if ($parts.Count -gt 2 -and $parts[2] -match '^\d+') { $patch = [int]$Matches[0] }
# Mismo cálculo que android\app\build.gradle.
$code = [int]$parts[0] * 10000 + [int]$parts[1] * 100 + $patch

$dir = Join-Path $root 'apk'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$dest = Join-Path $dir 'SharIA-Android.apk'
$manifest = Join-Path $dir 'latest.json'

$hash = (Get-FileHash $Apk -Algorithm SHA256).Hash.ToLower()

# No repetir el commit si el APK publicado ya es exactamente este.
if (Test-Path $manifest) {
    try {
        $old = Get-Content $manifest -Raw | ConvertFrom-Json
        if ($old.sha256 -eq $hash -and [int]$old.versionCode -eq $code) {
            Write-Output "Sin cambios: el APK $version ya esta publicado."
            return
        }
    } catch { }
}

Copy-Item $Apk $dest -Force

# Un APK es un ZIP: evita publicar una pagina de error con extension .apk.
$bytes = [IO.File]::ReadAllBytes($dest)
if ($bytes.Length -lt 4096 -or $bytes[0] -ne 0x50 -or $bytes[1] -ne 0x4B) {
    throw "El archivo no parece un APK valido: $dest"
}

$json = [ordered]@{
    versionName = $version
    versionCode = $code
    apk         = 'https://angelmoonblosson-max.github.io/sharia/apk/SharIA-Android.apk'
    sha256      = $hash
    publishedAt = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'",
        [Globalization.CultureInfo]::InvariantCulture)
} | ConvertTo-Json

[IO.File]::WriteAllText($manifest, $json + "`n",
    (New-Object System.Text.UTF8Encoding($false)))

Write-Output "APK $version (codigo $code)"
Write-Output "  archivo: $dest"
Write-Output "  SHA-256: $hash"

$changes = git -C $root status --porcelain apk
if ($changes) {
    git -C $root add apk
    git -C $root commit -m "APK $version y manifiesto de actualizacion automatica" | Out-Null
    if (-not $NoPush) { git -C $root push origin main }
    Write-Output 'Publicado. GitHub Pages tarda un minuto en servirlo.'
} else {
    Write-Output 'Sin cambios: el APK publicado ya es este.'
}
