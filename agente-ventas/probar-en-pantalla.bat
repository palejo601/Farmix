@echo off
chcp 65001 >nul
title Probar agente (sin WhatsApp)
cd /d "%~dp0"
if not exist node_modules call npm install --omit=dev --no-audit --no-fund
node probar.js
pause
