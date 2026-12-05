$keys = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($key in $keys) {
  Get-Item $key -ErrorAction SilentlyContinue | ForEach-Object {
    $props = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
    if ($props.DisplayName -like '*FindThem*') {
      $uninstall = [string]$props.UninstallString
      $target = ($uninstall -replace '"', '') -replace ' /currentuser.*', ''
      if (-not (Test-Path $target)) {
        Remove-Item $_.PSPath -Recurse -Force -ErrorAction SilentlyContinue
        Write-Output ("REMOVED_STALE_KEY: " + $_.PSChildName + " -> " + $uninstall)
      } else {
        Write-Output ("KEPT_KEY: " + $_.PSChildName + " -> " + $target)
      }
    }
  }
}
$leftovers = @(
  "$env:TEMP\FindThemInstall",
  "C:\UsersmarysAppDataLocalTempFindThemInstall",
  "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\FindThem.lnk"
)
foreach ($path in $leftovers) {
  if (Test-Path $path) {
    Remove-Item $path -Recurse -Force -ErrorAction SilentlyContinue
    Write-Output ("REMOVED: " + $path)
  }
}
