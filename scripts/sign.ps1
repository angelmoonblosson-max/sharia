# Firma digital de los ejecutables de SharIA (Windows).
#
# Sin certificado configurado no hace nada: el build sigue funcionando.
# Con certificado, firma SharIA.exe y SharIA-Setup.exe para que Windows
# deje de mostrarlos como "editor desconocido".
#
# Certificado en un archivo .pfx:
#   $env:SHARIA_SIGN_PFX = 'C:\ruta\sharia.pfx'
#   $env:SHARIA_SIGN_PFX_PASSWORD = 'contraseña'
#
# O certificado instalado en el almacén del usuario:
#   $env:SHARIA_SIGN_THUMBPRINT = 'ABCDEF...'
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\sign.ps1 SharIA.exe
#   powershell -ExecutionPolicy Bypass -File scripts\sign.ps1 -Require SharIA-Setup.exe

param(
  [switch]$Require,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Files = @()
)

$ErrorActionPreference = 'Stop'

if (-not $Files -or $Files.Count -eq 0) {
  throw 'Indica al menos un archivo para firmar.'
}

# --- Localizar signtool.exe ------------------------------------------------
$signtool = (Get-Command signtool.exe -ErrorAction SilentlyContinue).Source
if (-not $signtool) {
  $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $signtool = Get-ChildItem $kits -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
}
if (-not $signtool) {
  if ($Require) { throw 'No encuentro signtool.exe. Instala el Windows SDK.' }
  Write-Output 'Firma omitida: no hay signtool.exe (Windows SDK).'
  return
}

# --- Certificado -----------------------------------------------------------
$pfx = $env:SHARIA_SIGN_PFX
if ($null -eq $pfx) { $pfx = '' }
$pfx = $pfx.Trim()
$pfxPassword = $env:SHARIA_SIGN_PFX_PASSWORD
$thumbprint = $env:SHARIA_SIGN_THUMBPRINT
if ($null -eq $thumbprint) { $thumbprint = '' }
$thumbprint = ($thumbprint -replace '\s', '').Trim()

if (-not $pfx -and -not $thumbprint) {
  if ($Require) {
    throw 'No hay certificado de firma. Define SHARIA_SIGN_PFX o SHARIA_SIGN_THUMBPRINT.'
  }
  Write-Output 'Firma omitida: no hay certificado configurado (SHARIA_SIGN_PFX / SHARIA_SIGN_THUMBPRINT).'
  return
}

$timestamp = 'http://timestamp.digicert.com'
$timestampAlt = 'http://timestamp.sectigo.com'

function Invoke-Sign([string]$file) {
  $base = @('sign', '/fd', 'SHA256') + @('/tr', $timestamp, '/td', 'SHA256')
  if ($pfx) {
    $base += @('/f', $pfx)
    if ($pfxPassword) { $base += @('/p', $pfxPassword) }
  } else {
    $base += @('/sha1', $thumbprint)
  }
  $base += $file

  & $signtool @base
  if ($LASTEXITCODE -ne 0) {
    # Segundo intento con otro servidor de sellado de tiempo.
    $alt = @('sign', '/fd', 'SHA256') + @('/tr', $timestampAlt, '/td', 'SHA256')
    if ($pfx) {
      $alt += @('/f', $pfx)
      if ($pfxPassword) { $alt += @('/p', $pfxPassword) }
    } else {
      $alt += @('/sha1', $thumbprint)
    }
    $alt += $file
    & $signtool @alt
    if ($LASTEXITCODE -ne 0) { throw "No se pudo firmar: $file" }
  }

  & $signtool verify /pa /all $file
  if ($LASTEXITCODE -ne 0) { throw "La firma no se pudo verificar: $file" }

  $signature = Get-AuthenticodeSignature -FilePath $file
  if ($signature.Status -ne 'Valid') {
    throw "Firma no válida en $file ($($signature.Status))."
  }
  Write-Output ("Firmado: " + (Split-Path -Leaf $file) + " [" + $signature.SignerCertificate.Subject + "]")
}

foreach ($file in $Files) {
  $full = (Resolve-Path $file).Path
  if (-not (Test-Path $full)) { throw "No existe el archivo: $file" }
  Invoke-Sign $full
}
