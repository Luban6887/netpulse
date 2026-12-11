param(
  [int]$CheckSeconds = 5,
  [int]$GraceSeconds = 30,
  [int]$StartupDelaySeconds = 3
)

$ErrorActionPreference = 'SilentlyContinue'

$root     = Split-Path -Parent $MyInvocation.MyCommand.Path
$exe      = Join-Path $root 'bin\netpulse.exe'
$cfg      = Join-Path $env:APPDATA 'NetPulseMap'
$log      = Join-Path $cfg 'launcher.log'
$appLog   = Join-Path $cfg 'netpulse.log'
$pidFile  = Join-Path $cfg 'watchdog.pid'
$stopFlag = Join-Path $cfg 'watchdog.stop'

New-Item -ItemType Directory -Force -Path $cfg | Out-Null

# Only one watchdog per session.
$mutex = New-Object System.Threading.Mutex($false, 'NetPulseMapWatchdog')
if (-not $mutex.WaitOne(0)) { exit 0 }

# A stop flag left over from a previous login/session must not prevent startup.
Remove-Item $stopFlag -Force -ErrorAction SilentlyContinue

function Write-Log($msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $log -Value $line
  if ((Get-Item $log -ErrorAction SilentlyContinue).Length -gt 65536) {
    Get-Content $log -Tail 200 | Set-Content $log
  }
}

function Get-AppUrl {
  for ($port = 8765; $port -le 8775; $port++) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/ping" `
        -TimeoutSec 1 -UseBasicParsing -ErrorAction Stop
      if ($r.Content -match 'netpulse') { return "http://127.0.0.1:$port" }
    } catch { }
  }
  return $null
}

function Start-App {
  Write-Log "starting $exe --debug"
  Set-Content -Path $appLog -Value '' -ErrorAction SilentlyContinue
  Start-Process -FilePath $exe `
    -ArgumentList '--debug' `
    -WorkingDirectory $root `
    -RedirectStandardError $appLog `
    -RedirectStandardOutput "$appLog.out"
  Start-Sleep -Seconds 3
}

function Stop-App {
  Write-Log 'stopping netpulse'
  Get-Process netpulse -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 2
}

Set-Content -Path $pidFile -Value $PID
Write-Log "watchdog started (pid=$PID)"

try {
  if ($StartupDelaySeconds -gt 0) {
    Start-Sleep -Seconds $StartupDelaySeconds
  }

  $unhealthySince = $null

  while ($true) {
    if (Test-Path $stopFlag) {
      Remove-Item $stopFlag -Force -ErrorAction SilentlyContinue
      Write-Log 'exit requested from tray; watchdog stopping'
      break
    }

    $proc = @(Get-Process netpulse -ErrorAction SilentlyContinue)
    $url = Get-AppUrl

    if ($proc.Count -eq 0) {
      if ($url) {
        Write-Log 'netpulse process missing but API is alive; waiting'
      } else {
        Write-Log 'netpulse is not running; launching it'
        Start-App
        $unhealthySince = $null
      }
    } elseif (-not $url) {
      if (-not $unhealthySince) {
        $unhealthySince = Get-Date
        Write-Log 'API not answering yet; waiting'
      } elseif (((Get-Date) - $unhealthySince).TotalSeconds -ge $GraceSeconds) {
        Write-Log 'API still down after grace period; restarting app'
        Stop-App
        Start-App
        $unhealthySince = $null
      }
    } else {
      if ($unhealthySince) { Write-Log 'API is back' }
      $unhealthySince = $null
    }

    Start-Sleep -Seconds $CheckSeconds
  }
}
finally {
  Remove-Item $pidFile -ErrorAction SilentlyContinue
  $mutex.ReleaseMutex() | Out-Null
  $mutex.Dispose()
}
