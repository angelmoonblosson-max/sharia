@echo off
title Detener API de IA
echo Deteniendo el servidor de la API (puerto 8787)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"
echo Listo.
timeout /t 2 >nul
