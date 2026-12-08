@echo off
rem Ahora se hace desde la aplicacion (Ajustes > Funcionamiento 24/7). Esto queda por compatibilidad.
set "INICIO=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%INICIO%\AgenteTheNeas.vbs" echo CreateObject("WScript.Shell").Run "wscript ""%~dp0app\arrancar-oculto.vbs""", 0, False
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
echo Listo: el agente se encendera solo con el PC.
pause
