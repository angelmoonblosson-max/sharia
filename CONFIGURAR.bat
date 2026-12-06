@echo off
title SharIA - Configuracion inicial
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\configurar.ps1"
exit /b
