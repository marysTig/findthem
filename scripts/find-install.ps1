$shortcut = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\FindThem.lnk"
if (Test-Path $shortcut) {
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($shortcut)
  Write-Output ("SHORTCUT_TARGET: " + $link.TargetPath)
  Write-Output ("SHORTCUT_WORKDIR: " + $link.WorkingDirectory)
}
$roots = @($env:TEMP, "$env:USERPROFILE\Desktop", "C:\Windows\System32")
foreach ($root in $roots) {
  Get-ChildItem -Path $root -Filter 'Uninstall FindThem.exe' -Recurse -Depth 3 -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Output ("UNINSTALLER: " + $_.FullName) }
}
