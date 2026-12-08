' Enciende el agente en segundo plano (sin ventanas). Lo usa el arranque con Windows.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.Run "cmd /c correr-oculto.bat", 0, False
