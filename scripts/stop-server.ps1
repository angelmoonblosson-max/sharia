# Detiene el servidor de SharIA (solo los procesos node que ejecutan src/server.mjs).
$ErrorActionPreference = 'SilentlyContinue'

Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -match '[\\/]server\.mjs' } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
    Write-Output ("detenido: PID " + $_.ProcessId)
  }
