$ErrorActionPreference = "Stop"
$InstallRoot = "$env:ProgramFiles\Watchtower\Agent"
$DataDir = "$env:ProgramData\Watchtower\Agent"

if (Get-ScheduledTask -TaskName "WatchtowerAgent" -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName "WatchtowerAgent" -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName "WatchtowerAgent" -Confirm:$false
}

if (Test-Path "$InstallRoot\cli\index.js") {
  & node "$InstallRoot\cli\index.js" uninstall-cleanup --data-dir $DataDir
}

Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $InstallRoot
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $DataDir
Write-Host "Watchtower Agent cleanly stopped and uninstalled."
