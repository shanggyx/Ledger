[Setup]
AppId=io.github.shanggyx.Ledger
AppName=Ledger
AppVersion={#AppVersion}
AppPublisher=shanggyx
VersionInfoVersion={#AppVersion}.0
DefaultDirName={localappdata}\Programs\Ledger
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
DisableDirPage=no
WizardStyle=modern
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\Ledger.exe
SetupIconFile={#Stage}\Ledger.ico
OutputDir=dist
#ifdef Delta
OutputBaseFilename=Ledger-Update-{#AppVersion}-x64
#else
OutputBaseFilename=Ledger-Setup-{#AppVersion}-x64
#endif
Compression=lzma2/fast
DisableStartupPrompt=yes
SolidCompression=yes

[Languages]
Name: "zhcn"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Flags: unchecked; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
#ifdef Delta
Source: "{#Manifest}"; DestName: "runtime.sha256"; Flags: dontcopy
Source: "{#Stage}\resources\app\*"; DestDir: "{app}\resources\app"; Excludes: "\node_modules\*"; Flags: ignoreversion recursesubdirs
Source: "{#Stage}\Ledger.ico"; DestDir: "{app}"; Flags: ignoreversion
#else
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif

[INI]
Filename: "{app}\Ledger.install.ini"; Section: "Setup"; Key: "Installed"; String: "1"; Flags: uninsdeleteentry uninsdeletesectionifempty

[Icons]
Name: "{autoprograms}\拾账 Ledger"; Filename: "{app}\Ledger.exe"; WorkingDir: "{app}"; IconFilename: "{app}\Ledger.ico"; AppUserModelID: "io.github.shanggyx.Ledger"
Name: "{autodesktop}\拾账 Ledger"; Filename: "{app}\Ledger.exe"; WorkingDir: "{app}"; IconFilename: "{app}\Ledger.ico"; AppUserModelID: "io.github.shanggyx.Ledger"; Tasks: desktopicon

[Run]
Filename: "{app}\Ledger.exe"; WorkingDir: "{app}"; Flags: nowait skipifnotsilent; Check: ReopenRequested
Filename: "{app}\Ledger.exe"; Parameters: "--ledger-check --noerrdialogs"; WorkingDir: "{app}"; Flags: nowait skipifnotsilent runhidden; Check: CheckRequested

Filename: "{app}\Ledger.exe"; Description: "{cm:LaunchProgram,Ledger}"; Flags: nowait postinstall skipifsilent

[Code]
var
  LastProgress: Integer;

procedure WriteInstallProgress(Value: Integer);
var
  Folder, Job, Suffix: String;
  I: Integer;
begin
  if Value <= LastProgress then exit;
  LastProgress := Value;
  Job := GetEnv('LEDGER_PROGRESS_ID');
  Folder := GetEnv('LEDGER_PROGRESS_DIR');
  if Length(Job) <> 32 then exit;
  for I := 1 to Length(Job) do
    if Pos(Copy(Job,I,1),'0123456789abcdef')=0 then exit;
  Suffix := '\Temp\Updates\' + Job;
  if (Length(ExtractFileDrive(Folder))<>2) or (Copy(Folder,2,2)<>':\') or (Pos('..',Folder)>0) or
    (Length(Folder)<=Length(Suffix)) or
    (CompareText(Copy(Folder,Length(Folder)-Length(Suffix)+1,Length(Suffix)),Suffix)<>0) then exit;
  if DirExists(Folder) then
    SaveStringToFile(Folder+'\setup-progress.txt',IntToStr(Value),False);
end;

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
begin
  if MaxProgress>0 then WriteInstallProgress(59+Round(27.0*CurProgress/MaxProgress));
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep=ssInstall then WriteInstallProgress(59);
  if CurStep=ssPostInstall then WriteInstallProgress(87);
  if CurStep=ssDone then WriteInstallProgress(90);
end;

function ReopenRequested: Boolean;
begin
  Result := ExpandConstant('{param:LEDGERRESTART|0}') = '1';
end;
function CheckRequested: Boolean;
begin
  Result := ExpandConstant('{param:LEDGERCHECK|0}') = '1';
end;

#ifdef Delta
function Compatible(const Folder: String): Boolean;
var
  Lines: TArrayOfString;
  I: Integer;
  Item, Launcher, Version, Registered: String;
begin
  Result := False;
  WriteInstallProgress(36);
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.shanggyx.Ledger_is1', 'InstallLocation', Registered) then exit;
  if CompareText(AddBackslash(Registered), Folder) <> 0 then exit;
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.shanggyx.Ledger_is1', 'DisplayVersion', Version) then exit;
  if Version <> '{#FromVersion}' then exit;
  if GetIniString('Setup', 'Installed', '', Folder+'Ledger.install.ini') <> '1' then exit;
  if not FileExists(Folder+'Ledger.exe') then exit;
  WriteInstallProgress(38);
  Launcher := GetSHA256OfFile(Folder+'Ledger.exe');
  if Pos(',' + Lowercase(Launcher) + ',', ',{#LauncherHashes},') = 0 then exit;
  if not FileExists(ExpandConstant('{tmp}\runtime.sha256')) then ExtractTemporaryFile('runtime.sha256');
  if not LoadStringsFromFile(ExpandConstant('{tmp}\runtime.sha256'), Lines) or (GetArrayLength(Lines)<10) then exit;
  for I := 0 to GetArrayLength(Lines)-1 do begin
    WriteInstallProgress(42+(I*16 div GetArrayLength(Lines)));
    if Lines[I] = '' then continue;
    Item := Folder + Copy(Lines[I], 67, Length(Lines[I]));
    if not FileExists(Item) then exit;
    if CompareText(GetSHA256OfFile(Item),Copy(Lines[I],1,64)) <> 0 then begin
      Log('Runtime differs: '+Item);
      exit;
    end;
  end;
  Result := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not Compatible(AddBackslash(ExpandConstant('{app}'))) then
    Result := '未找到兼容的 Ledger 安装版或运行时文件已变更。请使用完整安装包 Ledger-Setup-{#AppVersion}-x64.exe。';
end;
#endif
