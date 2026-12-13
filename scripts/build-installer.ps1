# Compila "SharIA-Setup.exe": un único instalador para Windows.
#
# Incluye la app completa, Node.js y ffmpeg. Crea los accesos directos y
# el desinstalador. No necesita administrador.
#
# Requisito: Inno Setup 6 (ISCC.exe). Si no está:
#   winget install --id JRSoftware.InnoSetup -e --scope user
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $root 'dist\public\SharIA'
$setup = Join-Path $root 'dist\SharIA-Setup.exe'

# --- Paquete base ---------------------------------------------------------
if (-not (Test-Path (Join-Path $stage 'SharIA.exe'))) {
  Write-Output 'Preparando el paquete base...'
  & (Join-Path $PSScriptRoot 'build-package.ps1') -Public
}

# --- Imágenes del instalador ---------------------------------------------
if (-not (Test-Path (Join-Path $root 'assets\wizard.png'))) {
  & (Join-Path $PSScriptRoot 'make-wizard.ps1')
}

# --- Localizar Inno Setup -------------------------------------------------
$candidates = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe',
  (Get-Command iscc.exe -ErrorAction SilentlyContinue).Source
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if (-not $candidates) {
  throw "No encuentro Inno Setup. Instálalo con:`n  winget install --id JRSoftware.InnoSetup -e --scope user"
}
$iscc = $candidates

# El ejecutable que va dentro del instalador también se firma.
$sign = Join-Path $PSScriptRoot 'sign.ps1'
$stageExe = Join-Path $stage 'SharIA.exe'
if ((Test-Path $sign) -and (Test-Path $stageExe)) { & $sign $stageExe }

Write-Output 'Compilando SharIA-Setup.exe...'
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
Write-Output "Versión del instalador: $version"
if (Test-Path $setup) { Remove-Item $setup -Force }
& $iscc "/DAppVersion=$version" (Join-Path $PSScriptRoot 'installer.iss')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $setup)) {
  throw 'La compilación del instalador falló.'
}

# Firma del instalador completo.
if (Test-Path $sign) { & $sign $setup }

# --- Copias cómodas -------------------------------------------------------
Copy-Item $setup (Join-Path $root 'SharIA-Setup.exe') -Force
$desktop = [Environment]::GetFolderPath('Desktop')
Copy-Item $setup (Join-Path $desktop 'SharIA-Setup.exe') -Force

$sizeMb = [math]::Round((Get-Item $setup).Length / 1MB, 1)
Write-Output ''
Write-Output ("Listo: " + $setup + " (" + $sizeMb + " MB)")
Write-Output ("Copia en el Escritorio: " + (Join-Path $desktop 'SharIA-Setup.exe'))
Write-Output 'Doble clic en SharIA-Setup.exe para instalar SharIA.'
