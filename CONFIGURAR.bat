@echo off
title SharIA - Configuracion inicial
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\configurar.ps1"
echo.
pause
