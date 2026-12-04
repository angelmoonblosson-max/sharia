@echo off
title SharIA - inicio automatico
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = Split-Path -Parent '%~dp0';" ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'SharIA.lnk';" ^
  "$s = New-Object -ComObject WScript.Shell; $c = $s.CreateShortcut($lnk);" ^
  "$c.TargetPath = Join-Path $root 'SharIA.exe';" ^
  "$c.Arguments = '';" ^
  "$c.WorkingDirectory = $root; $c.IconLocation = (Join-Path $root 'assets\ia.ico');" ^
  "$c.WindowStyle = 7; $c.Save();" ^
  "Write-Host 'Activado: SharIA se abrira sola al encender el equipo.'"
timeout /t 3 >nul
