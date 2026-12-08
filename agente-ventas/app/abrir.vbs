' Abre la aplicacion The Neas: enciende el agente (si no esta encendido) y muestra el tablero.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
raiz = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = raiz
url = "http://localhost:3434/"

Function Responde()
  On Error Resume Next
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 1000, 1000
  h.Open "GET", url & "api/estado", False
  h.Send
  Responde = (Err.Number = 0 And h.Status = 200)
End Function

If Not Responde() Then
  sh.Run "cmd /c """"" & raiz & "\correr-oculto.bat""""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If Responde() Then Exit For
  Next
End If

navegador = ""
For Each ruta In Array(sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
                       sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
                       sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
                       sh.ExpandEnvironmentStrings("%LocalAppData%") & "\Google\Chrome\Application\chrome.exe")
  If navegador = "" And fso.FileExists(ruta) Then navegador = ruta
Next
If navegador <> "" Then
  sh.Run """" & navegador & """ --app=" & url & " --window-size=1360,820", 1, False
Else
  sh.Run url, 1, False
End If
