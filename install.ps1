<#
.SYNOPSIS
  One-click setup for NetPulse Map on Windows: installs Go and Lively if missing, builds,
  installs to %LOCALAPPDATA%\NetPulseMap, enables auto-start, starts it and applies the wallpaper.
.EXAMPLE
  .\install.ps1             # everything
  .\install.ps1 -NoLively   # skip Lively (app + auto-start only)
  .\install.ps1 -Uninstall  # stop, remove auto-start and delete the install folder
#>
param(
  [switch]$NoLively,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA "NetPulseMap"
$exe  = Join-Path $dest "netpulse.exe"
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"

function Step($m) { Write-Host "==> $m" -ForegroundColor Green }
function Warn($m) { Write-Host "!!  $m" -ForegroundColor Yellow }
function Has($c)  { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
              [Environment]::GetEnvironmentVariable("Path", "User")
}
function Winget-Install($id) {
  winget install -e --id $id --silent --accept-package-agreements --accept-source-agreements
  Refresh-Path
}

if ($Uninstall) {
  Step "Stopping and removing NetPulse Map"
  Get-Process netpulse -ErrorAction SilentlyContinue | Stop-Process -Force
  Remove-ItemProperty -Path $runKey -Name NetPulseMap -ErrorAction SilentlyContinue
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Write-Host "Done. If Lively still lists the NetPulse Map wallpaper, delete it there."
  return
}

# 1. Go ------------------------------------------------------------------
if (-not (Has go)) {
  if (-not (Has winget)) {
    throw "Go is missing and winget isn't available. Install Go from https://go.dev/dl/ and run this again."
  }
  Step "Installing Go (one time)"
  Winget-Install "GoLang.Go"
  if (-not (Has go)) { throw "Go installed but isn't on PATH yet. Close this window, open a new one and run again." }
}

# 2. Build -----------------------------------------------------------------
Step "Stopping any running copy"
Get-Process netpulse -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500

New-Item -ItemType Directory -Force -Path $dest | Out-Null
Step "Building netpulse.exe (downloads dependencies on first run)"
Push-Location $root
try {
  $env:CGO_ENABLED = "0"
  go mod tidy
  if ($LASTEXITCODE -ne 0) { throw "go mod tidy failed" }
  go build -trimpath -ldflags "-s -w -H windowsgui" -o $exe .
  if ($LASTEXITCODE -ne 0) { throw "go build failed" }
} finally { Pop-Location }
Copy-Item -Force (Join-Path $root "wallpaper\*") $dest

# 3. Auto-start + launch ---------------------------------------------------
Step "Enabling start at login"
New-Item -Path $runKey -Force | Out-Null
New-ItemProperty -Path $runKey -Name NetPulseMap -Value ('"{0}"' -f $exe) -PropertyType String -Force | Out-Null

Step "Starting NetPulse Map"
Start-Process -FilePath $exe
$up = $false
for ($i = 0; $i -lt 20 -and -not $up; $i++) {
  Start-Sleep -Milliseconds 750
  try { $up = (Invoke-RestMethod -Uri "http://127.0.0.1:8765/api/ping" -TimeoutSec 2).app -eq "netpulse" } catch { }
}
if (-not $up) { Warn "Started, but the server didn't answer on port 8765 (it may have picked another port)." }

# 4. Wallpaper via Lively --------------------------------------------------
$page = Join-Path $dest "index.html"
if ($NoLively) {
  Write-Host "Skipped Lively. Preview: http://127.0.0.1:8765/"
  return
}

function Find-LivelyCu {
  $c = Get-Command Livelycu.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $dirs = @("$env:ProgramFiles\Lively Wallpaper", "${env:ProgramFiles(x86)}\Lively Wallpaper",
            "$env:LOCALAPPDATA\Programs\Lively Wallpaper", "$env:LOCALAPPDATA\Microsoft\WindowsApps")
  foreach ($d in $dirs) {
    if (Test-Path $d) {
      $f = Get-ChildItem $d -Filter "Livelycu.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($f) { return $f.FullName }
    }
  }
  return $null
}

$cu = Find-LivelyCu
if (-not $cu) {
  if (Has winget) {
    Step "Installing Lively Wallpaper (one time)"
    Winget-Install "rocksdanister.LivelyWallpaper"
    Start-Sleep -Seconds 3
    $cu = Find-LivelyCu
  }
}

$applied = $false
if ($cu) {
  Step "Applying wallpaper in Lively"
  try {
    & $cu app --startup true | Out-Null
    # Lively must be running to accept commands; give it time on first launch.
    for ($i = 0; $i -lt 10 -and -not $applied; $i++) {
      & $cu setwp --file $page 2>&1 | Out-Null
      if ($LASTEXITCODE -eq 0) { $applied = $true } else { Start-Sleep -Seconds 2 }
    }
  } catch { }
}

if ($applied) {
  Write-Host "`nAll set. NetPulse Map is your wallpaper and will start with Windows." -ForegroundColor Green
} else {
  Warn "NetPulse Map is installed and running, but I couldn't apply the wallpaper automatically."
  Write-Host "Open Lively, click '+', Browse, and choose:`n  $page"
}
