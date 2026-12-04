@echo off
title Crear paquete descargable de SharIA
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-package.ps1"
echo.
pause
