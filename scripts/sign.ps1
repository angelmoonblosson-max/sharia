# Firma digital de los ejecutables de SharIA (Windows / Authenticode).
#
# Sin certificado configurado no hace nada: el build sigue funcionando.
# Con certificado, firma SharIA.exe y SharIA-Setup.exe para que Windows
# deje de mostrarlos como "editor desconocido".
#
# Certificado en un archivo .pfx:
#   $env:SHARIA_SIGN_PFX = 'C:\ruta\sharia.pfx'
#   $env:SHARIA_SIGN_PFX_PASSWORD = 'contraseña'
#
# O certificado instalado en el almacén de Windows (SimplySign, token USB…):
#   $env:SHARIA_SIGN_THUMBPRINT = 'ABCDEF...'
#
# Uso:
#   scripts\sign.ps1 -Check                 # ¿está todo listo? (no firma)
#   scripts\sign.ps1 SharIA.exe             # firma
#   scripts\sign.ps1 -Require SharIA.exe    # falla si no puede firmar
#
# La firma usa SHA-256 y sellado de tiempo RFC3161, y se verifica al terminar.

param(
  [switch]$Require,
  [switch]$Check,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Files = @()
)

$ErrorActionPreference = 'Stop'

# --- Localizar signtool.exe ------------------------------------------------
$signtool = (Get-Command signtool.exe -ErrorAction SilentlyContinue).Source
if (-not $signtool) {
  $kits = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'),
    (Join-Path $env:ProgramFiles 'Windows Kits\10\bin')
  ) | Where-Object { $_ -and (Test-Path $_) }
  foreach ($kitsDir in $kits) {
    $signtool = Get-ChildItem $kitsDir -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1 -ExpandProperty FullName
    if ($signtool) { break }
  }
}
if (-not $signtool) {
  if ($Require) { throw 'No encuentro signtool.exe. Instala el Windows SDK.' }
  Write-Output 'Firma omitida: no hay signtool.exe (Windows SDK).'
  return
}

# --- Certificado -----------------------------------------------------------
$pfx = "$($env:SHARIA_SIGN_PFX)".Trim()
$pfxPassword = $env:SHARIA_SIGN_PFX_PASSWORD
$thumbprint = ("$($env:SHARIA_SIGN_THUMBPRINT)" -replace '\s', '').Trim().ToUpperInvariant()

$cert = $null
$certOrigin = ''

if ($thumbprint) {
  foreach ($storeName in @('CurrentUser', 'LocalMachine')) {
    $found = Get-ChildItem "Cert:\$storeName\My" -ErrorAction SilentlyContinue |
      Where-Object { $_.Thumbprint -eq $thumbprint } |
      Select-Object -First 1
    if ($found) {
      $cert = $found
      $certOrigin = "almacén $storeName\My"
      break
    }
  }
  if (-not $cert) {
    $msg = "No hay ningún certificado con huella $thumbprint en CurrentUser\My ni LocalMachine\My."
    if ($Require) { throw $msg }
    Write-Output "Firma omitida: $msg"
    return
  }
} elseif ($pfx) {
  if (-not (Test-Path $pfx)) {
    $msg = "No existe el archivo PFX: $pfx"
    if ($Require) { throw $msg }
    Write-Output "Firma omitida: $msg"
    return
  }
  try {
    $secure = if ($pfxPassword) { ConvertTo-SecureString $pfxPassword -AsPlainText -Force } else { $null }
    $cert = if ($secure) {
      New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($pfx, $secure)
    } else {
      New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($pfx)
    }
    $certOrigin = "archivo $pfx"
  } catch {
    $msg = "No pude abrir el PFX (¿contraseña incorrecta?): $($_.Exception.Message)"
    if ($Require) { throw $msg }
    Write-Output "Firma omitida: $msg"
    return
  }
}

if (-not $cert) {
  if ($Require) {
    throw 'No hay certificado de firma. Define SHARIA_SIGN_PFX o SHARIA_SIGN_THUMBPRINT.'
  }
  Write-Output 'Firma omitida: no hay certificado configurado (SHARIA_SIGN_PFX / SHARIA_SIGN_THUMBPRINT).'
  return
}

# --- Comprobar que el certificado sirve para firmar código ------------------
$problems = @()
$codeSigningOid = '1.3.6.1.5.5.7.3.3'
$keyUsageFlags = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]

$ekuExt = $cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' } | Select-Object -First 1
if ($ekuExt) {
  $ekuOids = @($ekuExt.EnhancedKeyUsages | ForEach-Object { $_.Value })
  if ($ekuOids.Count -gt 0 -and $ekuOids -notcontains $codeSigningOid) {
    $problems += 'el certificado no incluye el uso "Firma de código" (Code Signing EKU)'
  }
}
if (-not $cert.HasPrivateKey) {
  $problems += 'el certificado no tiene clave privada disponible'
}
if ($cert.NotAfter -lt (Get-Date)) {
  $problems += "el certificado caducó el $($cert.NotAfter.ToString('yyyy-MM-dd'))"
}
if ($cert.NotBefore -gt (Get-Date)) {
  $problems += "el certificado todavía no es válido hasta $($cert.NotBefore.ToString('yyyy-MM-dd'))"
}
$kuExt = $cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.15' } | Select-Object -First 1
if ($kuExt) {
  $flags = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]$kuExt.KeyUsages
  if (($flags -band $keyUsageFlags::DigitalSignature) -eq 0) {
    $problems += 'la extensión Key Usage no permite "Digital Signature"'
  }
}

$report = @(
  "signtool:    $signtool",
  "certificado: $($cert.Subject)",
  "origen:      $certOrigin",
  "huella:      $($cert.Thumbprint)",
  "válido:      $($cert.NotBefore.ToString('yyyy-MM-dd')) → $($cert.NotAfter.ToString('yyyy-MM-dd'))"
)
Write-Output ($report -join "`n")

if ($problems.Count -gt 0) {
  $msg = 'El certificado no sirve para firmar SharIA: ' + ($problems -join '; ') + '.'
  if ($Require) { throw $msg }
  Write-Output "Firma omitida: $msg"
  return
}

if ($Check) {
  Write-Output 'Estado: listo para firmar. Certificado válido y signtool disponible.'
  return
}

if (-not $Files -or $Files.Count -eq 0) {
  throw 'Indica al menos un archivo para firmar.'
}

# Servidores de sellado de tiempo (RFC3161). Se prueban en orden.
$timestamps = @(
  'http://timestamp.digicert.com',
  'http://timestamp.sectigo.com',
  'http://timestamp.globalsign.com/tsa/r6advanced1',
  'http://timestamp.ssl.com'
)

function Invoke-Sign([string]$file) {
  $signed = $false
  foreach ($ts in $timestamps) {
    $cmd = @('sign', '/fd', 'SHA256', '/tr', $ts, '/td', 'SHA256')
    if ($pfx) {
      $cmd += @('/f', $pfx)
      if ($pfxPassword) { $cmd += @('/p', $pfxPassword) }
    } else {
      $cmd += @('/sha1', $cert.Thumbprint)
    }
    $cmd += $file

    & $signtool @cmd 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
      $signed = $true
      break
    }
    Write-Output "  sellado con $ts no disponible, probando otro…"
  }
  if (-not $signed) { throw "No se pudo firmar: $file" }

  & $signtool verify /pa /all $file 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "La firma no se pudo verificar: $file" }

  $signature = Get-AuthenticodeSignature -FilePath $file
  if ($signature.Status -ne 'Valid') {
    throw "Firma no válida en $file ($($signature.Status))."
  }
  Write-Output ("Firmado: " + (Split-Path -Leaf $file) + " [" + $signature.SignerCertificate.Subject + "]")
}

foreach ($file in $Files) {
  if (-not (Test-Path $file)) { throw "No existe el archivo: $file" }
  Invoke-Sign ((Resolve-Path $file).Path)
}
