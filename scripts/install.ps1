# Instala SharIA como programa del ordenador:
#  - compila "SharIA.exe" si hace falta
#  - genera el icono si falta
#  - crea los accesos directos "SharIA" y "Detener SharIA" en el escritorio
#  - añade "SharIA" al menú Inicio (aparece al buscar en Windows)
#  - activa el arranque con Windows: la clave se conecta sola al iniciar sesión
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $root 'assets\ia.ico'
$exe = Join-Path $root 'SharIA.exe'
$build = Join-Path $PSScriptRoot 'build-exe.ps1'

if (-not (Test-Path $exe)) {
  & $build
}
if (-not (Test-Path $icon)) {
  & (Join-Path $PSScriptRoot 'make-icon.ps1')
}
if (-not (Test-Path $exe)) {
  throw "No se pudo crear SharIA.exe"
}

$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'SharIA'

New-Item -ItemType Directory -Path $startMenu -Force | Out-Null

$shell = New-Object -ComObject WScript.Shell

function New-Shortcut([string]$path, [string]$arguments, [string]$description) {
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $exe
  $lnk.Arguments = $arguments
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = $icon
  $lnk.Description = $description
  $lnk.WindowStyle = 1
  $lnk.Save()
  Write-Output ("  creado: " + $path)
}

Write-Output 'Instalando SharIA...'
# Quita el acceso del móvil que creaban las versiones 1.9.0 y anteriores.
Remove-Item -Force (Join-Path $startMenu 'Usar en el móvil.lnk') -ErrorAction SilentlyContinue
Remove-Item -Force (Join-Path $desktop 'Usar en el móvil.lnk') -ErrorAction SilentlyContinue
New-Shortcut (Join-Path $desktop 'SharIA.lnk') '' 'Abrir SharIA (agente local)'
New-Shortcut (Join-Path $desktop 'Detener SharIA.lnk') '--stop' 'Detener el servidor de SharIA'
New-Shortcut (Join-Path $startMenu 'SharIA.lnk') '' 'Abrir SharIA (agente local)'
New-Shortcut (Join-Path $startMenu 'Ver mi clave.lnk') '--key' 'Ver la clave local de acceso de SharIA'
New-Shortcut (Join-Path $startMenu 'Abrir en otro PC.lnk') '--lan' 'Abrir SharIA desde otro ordenador de la red'
New-Shortcut (Join-Path $startMenu 'Modo solo PC.lnk') '--local' 'Volver a usar SharIA solo en este PC'
New-Shortcut (Join-Path $startMenu 'Acceso remoto.lnk') '--remote' 'Usar SharIA desde cualquier sitio con Tailscale'
New-Shortcut (Join-Path $startMenu 'Detener SharIA.lnk') '--stop' 'Detener el servidor de SharIA'

# Arranque con Windows: motor listo y clave conectada, sin ventanas.
$startup = [Environment]::GetFolderPath('Startup')
New-Shortcut (Join-Path $startup 'SharIA.lnk') '--startup' 'Iniciar SharIA con Windows (conexión automática)'

Write-Output ''
Write-Output 'Listo. Abre "SharIA" desde el escritorio o búscalo en Inicio.'
Write-Output 'SharIA arrancará sola al iniciar Windows y se conectará sin pedir la clave.'
Write-Output ("Ejecutable: " + $exe)
