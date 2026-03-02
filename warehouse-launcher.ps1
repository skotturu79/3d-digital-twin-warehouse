param(
  [switch]$Fast,
  [switch]$OpenUI5,
  [switch]$Open3D,
  [ValidateSet(2,5)]
  [int]$NormalizeForklifts,
  [int]$Port = 3001,
  [int]$HealthTimeoutSeconds = 60,
  [int]$RetryDelaySeconds = 2
)

function Log([string]$m){ Write-Host "[launcher] $m" }
function Warn([string]$m){ Write-Warning "[launcher] $m" }
function Fail([string]$m){ Write-Error "[launcher] $m" }

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Defaults for switches: if not explicitly provided, enable Fast and OpenUI5 by default
if (-not $PSBoundParameters.ContainsKey('Fast')) { $Fast = $true }
if (-not $PSBoundParameters.ContainsKey('OpenUI5')) { $OpenUI5 = $true }
if (-not $PSBoundParameters.ContainsKey('Open3D')) { $Open3D = $false }

try {
  $root = Split-Path -Parent $MyInvocation.MyCommand.Path
  Push-Location $root

  $stopScript = Join-Path $root 'stop-all.ps1'
  $startScript = Join-Path $root 'start-all.ps1'

  if (-not (Test-Path $startScript)) { Fail "start-all.ps1 not found at $startScript"; exit 1 }
  if (-not (Test-Path $stopScript)) { Warn "stop-all.ps1 not found at $stopScript" }

  # 1) Ensure clean state
  try {
    if (Test-Path $stopScript) {
      Log "Stopping any previous processes..."
      powershell -NoProfile -ExecutionPolicy Bypass -File $stopScript -Force | Out-Host
    }
  } catch { Warn "Stop-all failed: $_" }

  # 2) Start system (fast path optional)
  $startArgs = @()
  if ($Fast) {
    $startArgs += @('-SkipFrontendBuild','-SkipInstall','-NoBrowser')
    Log "Starting stack (fast, no browser)..."
  } else {
    Log "Starting stack..."
  }
  powershell -NoProfile -ExecutionPolicy Bypass -File $startScript @startArgs | Out-Host

  # 3) Wait for backend health
  $healthUrl = "http://localhost:$Port/api/health"
  $deadline = (Get-Date).AddSeconds($HealthTimeoutSeconds)
  $healthy = $false
  do {
    try {
      $resp = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 5
      if ($resp -and $resp.status -eq 'OK') { $healthy = $true; break }
    } catch { Start-Sleep -Seconds $RetryDelaySeconds }
  } while ((Get-Date) -lt $deadline)

  if (-not $healthy) { Fail "Backend health timed out at $healthUrl"; exit 2 }
  Log "Backend healthy on port $Port"

  # 4) Optional: normalize forklifts
  if ($PSBoundParameters.ContainsKey('NormalizeForklifts')) {
    try {
      $body = @{ count = $NormalizeForklifts } | ConvertTo-Json -Compress
      $norm = Invoke-RestMethod -Method Post -Uri "http://localhost:$Port/api/normalizeForklifts" -ContentType 'application/json' -Body $body -TimeoutSec 10
      if ($norm.status -ne 'success') { Warn "Normalize returned non-success: $($norm | ConvertTo-Json -Depth 4)" } else { Log "Normalized forklifts to $NormalizeForklifts" }
    } catch { Warn "Normalize request failed: $_" }
  }

  # 5) Optionally open UI pages
  if ($OpenUI5) {
    $ui5Url = "http://localhost:$Port/ui5app/"
    Log "Opening UI5: $ui5Url"
    Start-Process $ui5Url | Out-Null
  }
  if ($Open3D) {
    $sceneUrl = "http://localhost:$Port/"
    Log "Opening 3D scene: $sceneUrl"
    Start-Process $sceneUrl | Out-Null
  }

  Log "Launcher complete."
  exit 0
} catch {
  Fail "Launcher error: $_"
  exit 99
} finally {
  Pop-Location | Out-Null
}