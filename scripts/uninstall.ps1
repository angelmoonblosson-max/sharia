# Quita los accesos directos de SharIA (no borra la aplicación ni tus archivos).
$ErrorActionPreference = 'Stop'

$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'SharIA'
$startup = [Environment]::GetFolderPath('Startup')

foreach ($file in @('SharIA.lnk', 'Detener SharIA.lnk', 'Ver mi clave.lnk', 'Usar en el móvil.lnk')) {
  $path = Join-Path $desktop $file
  if (Test-Path $path) { Remove-Item $path -Force; Write-Output "borrado: $path" }
}

if (Test-Path $startMenu) { Remove-Item $startMenu -Recurse -Force; Write-Output "borrado: $startMenu" }

$auto = Join-Path $startup 'SharIA.lnk'
if (Test-Path $auto) { Remove-Item $auto -Force; Write-Output "borrado: $auto" }

# Quita el permiso de firewall del modo móvil (si se puede; requiere admin).
try {
  netsh advfirewall firewall delete rule name="SharIA (celular)" 2>&1 | Out-Null
  Write-Output 'regla de firewall del celular eliminada (o no existía).'
} catch { }

Write-Output 'SharIA ya no aparece en el escritorio ni en Inicio.'
