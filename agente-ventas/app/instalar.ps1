# Crea el icono "The Neas Ventas" en el Escritorio y en el menu Inicio.
$raiz = Split-Path -Parent $PSScriptRoot
$sh = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) {
  $lnk = $sh.CreateShortcut((Join-Path $dir 'The Neas Ventas.lnk'))
  $lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $lnk.Arguments = '"' + (Join-Path $raiz 'app\abrir.vbs') + '"'
  $lnk.WorkingDirectory = $raiz
  $lnk.IconLocation = (Join-Path $raiz 'app\icono.ico') + ',0'
  $lnk.Description = 'Centro de ventas de The Neas Business'
  $lnk.Save()
}
Write-Output "Icono creado en el Escritorio y en el menu Inicio."
