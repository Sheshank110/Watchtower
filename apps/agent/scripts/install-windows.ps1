param(
  [Parameter(Mandatory = $true)][string]$EnrollmentToken,
  [Parameter(Mandatory = $false)][string]$ApiUrl = "https://api.watchtower.example.com/api/v1",
  [Parameter(Mandatory = $false)][string]$AgentDistDir = "$PSScriptRoot\..\dist"
)

$ErrorActionPreference = "Stop"
$InstallRoot = "$env:ProgramFiles\Watchtower\Agent"
$DataDir = "$env:ProgramData\Watchtower\Agent"

Write-Host "Installing Watchtower Agent to $InstallRoot..."
New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

Copy-Item -Recurse -Force "$AgentDistDir\*" $InstallRoot

$env:WATCHTOWER_API_URL = $ApiUrl
$env:WATCHTOWER_AGENT_DATA_DIR = $DataDir

& node "$InstallRoot\cli\index.js" enroll --token $EnrollmentToken --api $ApiUrl --data-dir $DataDir

$TaskAction = New-ScheduledTaskAction -Execute "node.exe" -Argument "`"$InstallRoot\cli\index.js`" start --data-dir `"$DataDir`""
$TaskTrigger = New-ScheduledTaskTrigger -AtStartup
$TaskPrincipal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\LOCAL SERVICE" -LogonType ServiceAccount -RunLevel Limited

Register-ScheduledTask -TaskName "WatchtowerAgent" -Action $TaskAction -Trigger $TaskTrigger -Principal $TaskPrincipal -Force | Out-Null
Start-ScheduledTask -TaskName "WatchtowerAgent"
Write-Host "Watchtower Agent enrolled and scheduled as a Windows background task (NT AUTHORITY\LOCAL SERVICE)."
