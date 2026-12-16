; Instalador de SharIA para Windows.
; Compilar con: scripts\build-installer.ps1
; Genera: dist\SharIA-Setup.exe

#define AppName "SharIA"
#ifndef AppVersion
  #define AppVersion "2.1.2"
#endif
#define AppPublisher "angelmoonblosson-max"
#define AppURL "https://github.com/angelmoonblosson-max/sharia"
#define AppExe "SharIA.exe"
#define SourceDir "..\dist\public\SharIA"

[Setup]
AppId=SharIA
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL=https://github.com/angelmoonblosson-max/sharia/issues
AppUpdatesURL=https://github.com/angelmoonblosson-max/sharia/releases
AppCopyright=Â© 2026 {#AppPublisher}
VersionInfoVersion={#AppVersion}.0
VersionInfoDescription=Instalador de SharIA
VersionInfoProductName={#AppName}
VersionInfoCompany={#AppPublisher}

DefaultDirName={localappdata}\Programs\SharIA
DefaultGroupName=SharIA
DisableProgramGroupPage=yes
UsePreviousAppDir=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog

OutputDir=..\dist
OutputBaseFilename=SharIA-Setup
SetupIconFile=..\assets\ia.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardImageFile=..\assets\wizard.png
WizardSmallImageFile=..\assets\wizard-small.png
WizardSizePercent=110
InfoBeforeFile=installer-readme.txt
LicenseFile=..\LICENSE
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=yes
RestartApplications=no
SetupLogging=yes
DisableWelcomePage=no
AllowNoIcons=yes

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el Escritorio"; GroupDescription: "Accesos directos:"
Name: "startup"; Description: "Iniciar SharIA con Windows (conexiÃ³n automÃ¡tica, sin ventanas)"; GroupDescription: "Inicio automÃ¡tico:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "LEEME PRIMERO.txt"; Flags: ignoreversion recursesubdirs createallsubdirs

; Limpieza al actualizar desde 1.9.0 o anterior: el acceso del mÃ³vil y los
; archivos que ya no existen en la versiÃ³n solo para ordenadores.
[InstallDelete]
Type: files; Name: "{autoprograms}\SharIA\Usar en el mÃ³vil.lnk"
Type: files; Name: "{app}\public\movil.html"
Type: filesandordirs; Name: "{app}\public\vendor"
Type: files; Name: "{app}\scripts\mobile-on.bat"
Type: files; Name: "{app}\assets\phone.webp"
Type: files; Name: "{app}\assets\apple-touch-icon.png"

[Icons]
Name: "{autoprograms}\SharIA\SharIA"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Ver mi clave"; Filename: "{app}\{#AppExe}"; Parameters: "--key"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Abrir en otro PC"; Filename: "{app}\{#AppExe}"; Parameters: "--lan"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Modo solo PC"; Filename: "{app}\{#AppExe}"; Parameters: "--local"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Acceso remoto"; Filename: "{app}\{#AppExe}"; Parameters: "--remote"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Detener SharIA"; Filename: "{app}\{#AppExe}"; Parameters: "--stop"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Configurar clave"; Filename: "{app}\CONFIGURAR.bat"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"
Name: "{autoprograms}\SharIA\Desinstalar SharIA"; Filename: "{uninstallexe}"
Name: "{autodesktop}\SharIA"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"; Tasks: desktopicon
Name: "{userstartup}\SharIA"; Filename: "{app}\{#AppExe}"; Parameters: "--startup"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExe}"; Tasks: startup

[Run]
Filename: "{app}\{#AppExe}"; Description: "Abrir SharIA ahora"; Flags: nowait postinstall skipifsilent
; ActualizaciÃ³n automÃ¡tica: el instalador se ejecuta en silencio y, al terminar,
; vuelve a arrancar SharIA en segundo plano respetando el modo red local recordado.
Filename: "{app}\{#AppExe}"; Parameters: "--startup"; Flags: nowait runhidden; Check: WizardSilent
; Quita la regla de firewall del modo mÃ³vil que creaban las versiones antiguas.
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""SharIA (celular)"""; Flags: runhidden

[UninstallRun]
Filename: "{app}\{#AppExe}"; Parameters: "--stop"; Flags: runhidden; RunOnceId: "SharIAStop"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""SharIA (celular)"""; Flags: runhidden; RunOnceId: "SharIAFirewall"

[UninstallDelete]
Type: filesandordirs; Name: "{group}"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  { Detiene el servidor anterior para poder actualizar los archivos. }
  if FileExists(ExpandConstant('{app}\{#AppExe}')) then
    Exec(ExpandConstant('{app}\{#AppExe}'), '--stop', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;
