@echo off
chcp 65001 >nul
title Agente de ventas The Neas
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Instalando Node.js ^(solo la primera vez^)...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo.
  echo Node.js instalado. Cierra esta ventana y vuelve a abrir iniciar-agente.bat
  pause
  exit /b
)

if not exist node_modules (
  echo Instalando componentes ^(solo la primera vez, tarda 1-2 minutos^)...
  call npm install --omit=dev --no-audit --no-fund
)

if not exist config.env (
  copy config.ejemplo.env config.env >nul
  echo.
  echo Se abrio config.env: pega tu clave de Groq, guarda y vuelve a abrir este archivo.
  notepad config.env
  exit /b
)

:bucle
node index.js
if errorlevel 3 (
  echo.
  pause
  exit /b
)
if errorlevel 2 if not errorlevel 3 (
  echo.
  echo La sesion de WhatsApp se cerro. Vuelve a escanear el QR.
  rmdir /s /q "datos\sesion-whatsapp" 2>nul
)
echo Reiniciando en 10 segundos... (cierra esta ventana para detenerlo)
timeout /t 10 /nobreak >nul
goto bucle
