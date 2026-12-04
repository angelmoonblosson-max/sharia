@echo off
title SharIA - inicio automatico
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = Split-Path -Parent '%~dp0';" ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'SharIA.lnk';" ^
  "$s = New-Object -ComObject WScript.Shell; $c = $s.CreateShortcut($lnk);" ^
  "$c.TargetPath = Join-Path $root 'SharIA.exe';" ^
  "$c.Arguments = '--welcome';" ^
  "$c.WorkingDirectory = $root; $c.IconLocation = (Join-Path $root 'assets\ia.ico');" ^
  "$c.WindowStyle = 1; $c.Save();" ^
  "Write-Host 'Activado: al iniciar sesion, SharIA te mostrara tu clave local.'"
timeout /t 3 >nul
