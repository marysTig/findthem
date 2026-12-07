# Installs the built Windows installer into a normal per-user location and fixes
# the shortcut / uninstall registration, so the desktop icon never points at a
# temporary or deleted folder (the "error launching" symptom).
#
# Usage (from the project folder):
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install-local.ps1
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\install-local.ps1 -Uninstall

param(
  [string]$Installer = "",
  [string]$TargetDir = "",
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$appGuid = '6a45f468-92cc-5335-b8fc-a4e9689a574e'
$regKey = "HKCU:\Software\$appGuid"

if (-not $TargetDir) { $TargetDir = Join-Path $env:LOCALAPPDATA 'Programs\FindThem' }
if (-not $Installer) {
  $Installer = Get-ChildItem (Join-Path $root 'release') -Filter 'FindThem-Setup-*.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Installer -or -not (Test-Path $Installer)) { throw "Installer introuvable dans release/." }

$shortcuts = @(
  (Join-Path $env:USERPROFILE 'Desktop\FindThem.lnk'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\FindThem.lnk')
)

if ($Uninstall) {
  $uninstaller = Join-Path $TargetDir 'Uninstall FindThem.exe'
  if (Test-Path $uninstaller) {
    Start-Process -FilePath $uninstaller -ArgumentList '/currentuser', '/S' -Wait
    Write-Output "UNINSTALLED $TargetDir"
  } else {
    Write-Output "NO_UNINSTALLER $TargetDir"
  }
  return
}

# The previous test install left this value pointing at a deleted folder; NSIS
# reuses it on the next silent run, which is exactly how the shortcut broke.
if (-not (Test-Path $regKey)) { New-Item -Path $regKey -Force | Out-Null }
Set-ItemProperty -Path $regKey -Name InstallLocation -Value $TargetDir
Write-Output "INSTALL_LOCATION $TargetDir"

Write-Output "RUNNING $Installer"
$proc = Start-Process -FilePath $Installer -ArgumentList '/S', "/D=$TargetDir" -Wait -PassThru
Write-Output ("INSTALLER_EXIT " + $proc.ExitCode)

$exe = Join-Path $TargetDir 'FindThem.exe'
if (-not (Test-Path $exe)) { throw "Echec : $exe absent apres installation." }
Write-Output ("INSTALLED " + $exe + " (" + (Get-Item $exe).Length + " octets)")

$shell = New-Object -ComObject WScript.Shell
foreach ($lnk in $shortcuts) {
  if (Test-Path $lnk) {
    $link = $shell.CreateShortcut($lnk)
    $ok = Test-Path $link.TargetPath
    Write-Output ("SHORTCUT " + $lnk + " -> " + $link.TargetPath + " (existe=" + $ok + ")")
    if (-not $ok) {
      $link.TargetPath = $exe
      $link.WorkingDirectory = $TargetDir
      $link.IconLocation = "$exe,0"
      $link.Save()
      Write-Output ("SHORTCUT_FIXED " + $lnk)
    }
  } else {
    Write-Output ("SHORTCUT_ABSENT " + $lnk)
  }
}

$props = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$appGuid" -ErrorAction SilentlyContinue
if ($props) { Write-Output ("UNINSTALL_KEY " + $props.DisplayName + " | " + $props.UninstallString) }
