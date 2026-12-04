@echo off
title SharIA - Crear instalador
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-installer.ps1"
echo.
pause
