@echo off
title SharIA (modo desarrollo)
cd /d "%~dp0"
echo Iniciando SharIA...
echo.
if exist "%~dp0node.exe" (
  "%~dp0node.exe" src\server.mjs
) else (
  node src\server.mjs
)
echo.
echo El servidor se ha detenido.
pause
