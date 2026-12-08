@echo off
rem Corre el agente sin ventana y lo reinicia si se cae. Lo usan la aplicacion y el arranque con Windows.
cd /d "%~dp0"
set AGENTE_APP=1
if not exist datos mkdir datos
:bucle
node index.js >> "datos\consola.log" 2>&1
if %errorlevel%==3 exit /b
if %errorlevel%==4 exit /b
timeout /t 10 /nobreak >nul
goto bucle
