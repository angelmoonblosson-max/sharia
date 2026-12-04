@echo off
title SharIA - quitar inicio automatico
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'SharIA.lnk';" ^
  "if (Test-Path $lnk) { Remove-Item $lnk -Force };" ^
  "Write-Host 'Desactivado: SharIA ya no mostrara la clave al iniciar sesion.'"
timeout /t 3 >nul
