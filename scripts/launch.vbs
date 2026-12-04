' ---------------------------------------------------------------
'  SharIA - lanzador
'  Arranca el servidor si no está corriendo y abre el navegador.
'  No muestra ninguna ventana negra.
' ---------------------------------------------------------------
Option Explicit

Dim fso, shell, root, url, appUrl, exeDir
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

exeDir = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(exeDir)
url = "http://127.0.0.1:8787/"
appUrl = url & "panel"

' --- Utilidades -------------------------------------------------

Function HealthOk()
  On Error Resume Next
  Dim req, code
  code = 0
  Set req = CreateObject("MSXML2.XMLHTTP.6.0")
  req.Open "GET", url & "health", False
  req.Send
  If Err.Number = 0 Then code = req.Status
  Err.Clear
  On Error GoTo 0
  HealthOk = (code = 200)
End Function

Function ServerRunning()
  On Error Resume Next
  Dim wmi, procs, p, cmd
  ServerRunning = False
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  Set procs = wmi.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name = 'node.exe'")
  For Each p In procs
    cmd = "" & p.CommandLine
    If InStr(1, cmd, "server.mjs", 1) > 0 And InStr(1, cmd, "src", 1) > 0 Then
      ServerRunning = True
      Exit Function
    End If
  Next
  On Error GoTo 0
End Function

Function NodeInstalled()
  NodeInstalled = (shell.Run("cmd /c where node >nul 2>nul", 0, True) = 0)
End Function

Sub WaitForServer(ByVal timeoutMs)
  Dim waited
  waited = 0
  Do While waited < timeoutMs
    If HealthOk() Then Exit Do
    WScript.Sleep 300
    waited = waited + 300
  Loop
End Sub

Function LastLogLine()
  Dim file, text
  LastLogLine = ""
  On Error Resume Next
  If fso.FileExists(root & "\server-live.err") Then
    Set file = fso.OpenTextFile(root & "\server-live.err", 1, False)
    If Not file.AtEndOfStream Then text = file.ReadAll
    file.Close
    If Len(Trim(text)) > 0 Then LastLogLine = Left(Trim(text), 400)
  End If
  Err.Clear
  On Error GoTo 0
End Function

' --- Arranque ---------------------------------------------------

' Abre la interfaz en una ventana propia (sin pestañas ni barra de direcciones).
' Si no hay Chrome ni Edge, usa el navegador predeterminado.
Sub OpenApp()
  Dim browsers, b, pf, pf86
  pf = shell.ExpandEnvironmentStrings("%ProgramFiles%")
  pf86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
  browsers = Array( _
    pf & "\Google\Chrome\Application\chrome.exe", _
    pf86 & "\Google\Chrome\Application\chrome.exe", _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Google\Chrome\Application\chrome.exe", _
    pf86 & "\Microsoft\Edge\Application\msedge.exe", _
    pf & "\Microsoft\Edge\Application\msedge.exe")

  For Each b In browsers
    If fso.FileExists(b) Then
      shell.Run """" & b & """ --app=" & appUrl & " --window-size=1440,940", 1, False
      Exit Sub
    End If
  Next

  shell.Run appUrl, 1, False
End Sub

If HealthOk() Then
  OpenApp
  WScript.Quit 0
End If

If Not NodeInstalled() Then
  MsgBox "No encuentro Node.js en este ordenador." & vbCrLf & vbCrLf & _
         "Instálalo desde https://nodejs.org y vuelve a abrir SharIA.", _
         vbCritical, "SharIA"
  WScript.Quit 1
End If

If ServerRunning() Then
  ' Ya se estaba iniciando: solo esperamos y abrimos.
  WaitForServer 20000
  If HealthOk() Then
    OpenApp
    WScript.Quit 0
  End If
  MsgBox "El servidor no responde." & vbCrLf & vbCrLf & LastLogLine(), vbExclamation, "SharIA"
  WScript.Quit 1
End If

shell.CurrentDirectory = root
shell.Run "cmd /c node src\server.mjs > server-live.log 2> server-live.err", 0, False

WaitForServer 25000

If HealthOk() Then
  OpenApp
  WScript.Quit 0
End If

MsgBox "SharIA no pudo arrancar." & vbCrLf & vbCrLf & _
       "Revisa este archivo:" & vbCrLf & root & "\server-live.err" & vbCrLf & vbCrLf & _
       LastLogLine(), vbCritical, "SharIA"
WScript.Quit 1
