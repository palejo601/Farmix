@echo off
call "%~dp0detener-agente.bat" silencioso
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AgenteTheNeas.vbs" 2>nul
echo Arranque automatico quitado y agente detenido.
pause
