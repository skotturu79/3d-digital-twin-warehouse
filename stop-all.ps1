param(
  [switch]$Force,
  [int]$Port = 3001
)
$ErrorActionPreference = 'Continue'
function Log([string]$m){ Write-Host "[stop-all] $m" }
function Warn([string]$m){ Write-Warning "[stop-all] $m" }
function Fail([string]$m){ Write-Error "[stop-all] $m" }
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pidFile = Join-Path $root 'backend.pid'
$killed = $false
if (Test-Path $pidFile) {
  try {
    $backendPid = Get-Content $pidFile | Select-Object -First 1
    if ($backendPid -and (Get-Process -Id $backendPid -ErrorAction SilentlyContinue)) {
      Log "Stopping backend PID $backendPid"
      Stop-Process -Id $backendPid -Force:$Force
      $killed = $true
    } else { Warn "PID in file not running: $backendPid" }
  } catch { Warn "Failed stopping PID from file: $_" }
  if ($killed) { try { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue } catch {} }
}
if (-not $killed) {
  # Fallback: find process by port
  try {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($conn) {
      Log "Stopping process on port $Port (PID $($conn.OwningProcess))"
      Stop-Process -Id $conn.OwningProcess -Force:$Force
      $killed = $true
    }
  } catch { Warn "Port-based stop failed: $_" }
}
if ($killed) { Log 'Backend stopped.' } else { Warn 'No backend process found.' }
