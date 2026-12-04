' ---------------------------------------------------------------
'  SharIA - detener
'  Cierra el servidor del agente y avisa cuando termina.
' ---------------------------------------------------------------
Option Explicit

Dim shell, fso, ps1
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

ps1 = fso.GetParentFolderName(WScript.ScriptFullName) & "\stop-server.ps1"

shell.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, True
WScript.Sleep 700

Dim req, stillUp
stillUp = False
On Error Resume Next
Set req = CreateObject("MSXML2.XMLHTTP.6.0")
req.Open "GET", "http://127.0.0.1:8787/health", False
req.Send
If Err.Number = 0 And req.Status = 200 Then stillUp = True
Err.Clear
On Error GoTo 0

If stillUp Then
  MsgBox "No pude detener SharIA. Cierra la ventana de Node o reinicia el equipo.", vbExclamation, "SharIA"
Else
  ' Aviso que se cierra solo a los 3 segundos.
  shell.Popup "SharIA se ha detenido.", 3, "SharIA", vbInformation
End If
