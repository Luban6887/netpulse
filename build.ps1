<#
.SYNOPSIS
  Builds NetPulse Map (stripped, no console window) and optionally the Lively wallpaper package.
.EXAMPLE
  .\build.ps1
  .\build.ps1 -Package          # also assembles dist\NetPulseMap and a .zip
  .\build.ps1 -Console          # keep the console (for debugging; run with -debug)
#>
param(
  [string]$Version = "1.0.0",
  [switch]$Package,
  [switch]$Console
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
  throw "Go is not installed or not on PATH. Get it from https://go.dev/dl/"
}

Write-Host "go mod tidy..." -ForegroundColor Green
go mod tidy
if ($LASTEXITCODE -ne 0) { throw "go mod tidy failed" }

$ld = "-s -w -X main.version=$Version"
if (-not $Console) { $ld += " -H windowsgui" }

New-Item -ItemType Directory -Force -Path bin | Out-Null
$env:GOOS = "windows"
$env:GOARCH = "amd64"
$env:CGO_ENABLED = "0"

Write-Host "building bin\netpulse.exe..." -ForegroundColor Green
go build -trimpath -ldflags $ld -o bin\netpulse.exe .
if ($LASTEXITCODE -ne 0) { throw "go build failed" }

$size = [math]::Round((Get-Item bin\netpulse.exe).Length / 1MB, 1)
Write-Host "OK: bin\netpulse.exe ($size MB)" -ForegroundColor Green

if ($Package) {
  $out = "dist\NetPulseMap"
  if (Test-Path $out) { Remove-Item -Recurse -Force $out }
  New-Item -ItemType Directory -Force -Path $out | Out-Null
  Copy-Item bin\netpulse.exe $out
  Copy-Item wallpaper\* $out
  Copy-Item README.md $out
  $zip = "dist\NetPulseMap-$Version.zip"
  if (Test-Path $zip) { Remove-Item -Force $zip }
  Compress-Archive -Path "$out\*" -DestinationPath $zip
  Write-Host "package: $zip" -ForegroundColor Green
}
