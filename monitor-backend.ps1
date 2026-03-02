param(
  [int]$Port = 3001,
  [int]$CheckIntervalSec = 10
)

$ErrorActionPreference = 'Stop'

function Log([string]$m) {
  Write-Host "[monitor] $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'): $m"
}

Log "Starting backend monitor on port $Port, checking every $CheckIntervalSec seconds"

while ($true) {
  try {
    $response = Invoke-WebRequest -Uri "http://localhost:$Port/health" -UseBasicParsing -TimeoutSec 5
    if ($response.StatusCode -eq 200) {
      # Backend is healthy
      Start-Sleep -Seconds $CheckIntervalSec
      continue
    }
  } catch {
    Log "Backend not accessible: $_"
  }

  # Backend is down, try to restart
  Log "Attempting to restart backend..."

  try {
    # Kill any existing node processes
    Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force

    # Start backend
    Start-Job -ScriptBlock {
      param($serverPath)
      Set-Location $serverPath
      npm start
    } -ArgumentList (Join-Path $PSScriptRoot "server") | Out-Null

    Start-Sleep -Seconds 5

    # Check if it started
    $response = Invoke-WebRequest -Uri "http://localhost:$Port/health" -UseBasicParsing -TimeoutSec 5
    if ($response.StatusCode -eq 200) {
      Log "Backend restarted successfully"
    } else {
      Log "Backend restart failed - status code: $($response.StatusCode)"
    }
  } catch {
    Log "Failed to restart backend: $_"
  }

  Start-Sleep -Seconds $CheckIntervalSec
}