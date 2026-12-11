$ErrorActionPreference = 'SilentlyContinue'

$cfg = Join-Path $env:APPDATA 'NetPulseMap'
$pidFile = Join-Path $cfg 'watchdog.pid'
$stopFlag = Join-Path $cfg 'watchdog.stop'
Remove-Item $stopFlag -Force -ErrorAction SilentlyContinue

if (Test-Path $pidFile) {
  $watchdogPid = Get-Content $pidFile
  if ($watchdogPid) {
    Stop-Process -Id $watchdogPid -Force
    Remove-Item $pidFile -Force
  }
}

Get-Process netpulse -ErrorAction SilentlyContinue | Stop-Process -Force
