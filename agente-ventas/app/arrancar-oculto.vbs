' Enciende el agente en segundo plano (sin ventanas). Lo usa el arranque con Windows.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
raiz = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = raiz
sh.Run "cmd /c """"" & raiz & "\correr-oculto.bat""""", 0, False
