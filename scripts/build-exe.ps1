# Compila "SharIA.exe": un lanzador nativo de Windows (sin consola) que
# arranca el motor Node y abre el Centro de control.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\build-exe.ps1
#
# No necesita instalar nada: usa el compilador de .NET Framework que ya
# viene con Windows.

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
$icon = Join-Path $assets 'ia.ico'
$source = Join-Path $PSScriptRoot 'launcher.cs'
$manifest = Join-Path $PSScriptRoot 'launcher.manifest'
$output = Join-Path $root 'SharIA.exe'

# --- Localizar csc.exe (compilador de C# incluido en Windows) -------------
$candidates = @(
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) {
  throw 'No encuentro el compilador de C# de Windows (csc.exe). Instala .NET Framework 4.x.'
}

if (-not (Test-Path $icon)) {
  & (Join-Path $PSScriptRoot 'make-icon.ps1')
}

$framework = Split-Path -Parent $csc
$management = Join-Path $framework 'System.Management.dll'
if (-not (Test-Path $management)) {
  throw "No encuentro System.Management.dll en $framework"
}
$winforms = Join-Path $framework 'System.Windows.Forms.dll'
$drawing = Join-Path $framework 'System.Drawing.dll'
foreach ($lib in @($winforms, $drawing)) {
  if (-not (Test-Path $lib)) {
    throw "No encuentro $lib"
  }
}

Write-Output 'Compilando SharIA.exe...'
if (Test-Path $output) { Remove-Item $output -Force }

& $csc `
  /nologo `
  /target:winexe `
  /optimize+ `
  /codepage:65001 `
  /platform:anycpu `
  "/win32icon:$icon" `
  "/win32manifest:$manifest" `
  "/out:$output" `
  "/r:$management" `
  "/r:$winforms" `
  "/r:$drawing" `
  $source

if ($LASTEXITCODE -ne 0 -or -not (Test-Path $output)) {
  throw 'La compilación falló.'
}

# Firma opcional: si hay certificado configurado, se firma el ejecutable.
$sign = Join-Path $PSScriptRoot 'sign.ps1'
if (Test-Path $sign) { & $sign $output }

$size = [math]::Round((Get-Item $output).Length / 1KB, 1)
Write-Output ''
Write-Output ("Listo: " + $output + " (" + $size + " KB)")
Write-Output 'Doble clic para abrir SharIA. Usa "SharIA.exe --stop" para detenerla.'
