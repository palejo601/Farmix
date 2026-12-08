@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*index.js*') -or ($_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*correr-oculto.bat*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
if /i "%1"=="silencioso" exit /b
echo Agente detenido. (Se volvera a encender la proxima vez que prendas el PC.)
echo Para quitar el arranque automatico usa desactivar-24-7.bat
pause
