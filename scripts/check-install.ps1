$paths = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$found = $false
foreach ($path in $paths) {
  Get-ItemProperty $path -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like '*FindThem*' } |
    ForEach-Object {
      $found = $true
      Write-Output ("FOUND: " + $_.DisplayName + " | " + $_.DisplayVersion + " | " + $_.InstallLocation + " | " + $_.UninstallString)
    }
}
if (-not $found) { Write-Output 'NOT_INSTALLED' }

$candidates = @(
  "$env:LOCALAPPDATA\Programs\FindThem",
  "$env:ProgramFiles\FindThem",
  "$env:LOCALAPPDATA\findthem-updater"
)
foreach ($dir in $candidates) {
  if (Test-Path $dir) { Write-Output ("DIR: " + $dir + " files=" + (Get-ChildItem $dir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count) }
}
