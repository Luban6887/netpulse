$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$exe  = Join-Path $root 'bin\netpulse.exe'
$vbs  = Join-Path $root 'start-hidden.vbs'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$taskName = 'NetPulseMap Server'

if (-not (Test-Path $exe)) { throw "Missing $exe" }
if (-not (Test-Path $vbs)) { throw "Missing $vbs" }

# Launch through wscript.exe explicitly so file associations cannot break login.
$launch = '"{0}\System32\wscript.exe" "{1}"' -f $env:WINDIR, $vbs

New-Item -Path $runKey -Force | Out-Null
New-ItemProperty -Path $runKey -Name 'NetPulseMap' -Value $launch -PropertyType String -Force | Out-Null
Write-Output "Run key registered: NetPulseMap = $launch"

# A scheduled task is a second, independent login trigger. The watchdog's named
# mutex makes sure both triggers cannot start two copies.
# Per-user Startup shortcut is a second trigger that needs no elevation.
$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
$shortcutPath = Join-Path $startupDir 'NetPulse Map.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = (Join-Path $env:WINDIR 'System32\wscript.exe')
$shortcut.Arguments = '"{0}"' -f $vbs
$shortcut.WorkingDirectory = $root
$shortcut.Description = 'NetPulse Map local server launcher'
$shortcut.Save()
Write-Output "Startup shortcut registered: $shortcutPath"

# A scheduled task is a third trigger when the account has permission.
& schtasks.exe /Create /TN $taskName /TR $launch /SC ONLOGON /F | Out-Null
if ($LASTEXITCODE -eq 0) {
  Write-Output "Scheduled task registered: $taskName"
} else {
  Write-Warning "Scheduled task not created (elevation required); Run key and Startup shortcut are active."
}
