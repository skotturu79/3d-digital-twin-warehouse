param(
  [int]$Port = 3001,
  [switch]$Force,
  [switch]$SkipFrontendBuild,
  [switch]$SkipInstall,
  [switch]$NoBrowser,
  [switch]$Tail,
  [switch]$TailOnFail,
  [int]$HealthTimeoutSeconds = 48,
  [int]$MaxLogKB = 1024
)

$ErrorActionPreference = 'Continue'
function Log([string]$m){ Write-Host "[restart-all] $m" }
function Warn([string]$m){ Write-Warning "[restart-all] $m" }
function Fail([string]$m){ Write-Error "[restart-all] $m" }

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$stopScript = Join-Path $root 'stop-all.ps1'
$startScript = Join-Path $root 'start-all.ps1'
$frontendDir = Join-Path $root 'frontend'
$serverLog = Join-Path $root 'server-output.log'
$pidFile = Join-Path $root 'backend.pid'

function Test-Http($url, $timeoutSec=5) {
  try {
    $res = Invoke-WebRequest -Uri $url -TimeoutSec $timeoutSec -ErrorAction Stop
    return @{ ok=$true; status=$res.StatusCode; url=$url }
  } catch {
    return @{ ok=$false; status=0; url=$url; error=(($_.Exception.Message) -replace "`r|`n", ' ') }
  }
}

function Invoke-FrontendBuild {
  param([switch]$RespectSkip)
  try {
    $distPath = Join-Path $frontendDir 'dist/index.html'
    if (Test-Path $distPath) { Log "Frontend dist present: $distPath"; return $true }
    if ($RespectSkip -and $SkipFrontendBuild) { Warn "SkipFrontendBuild set, but dist missing. Proceeding to build anyway (auto-fix)." }
    $usePnpm = $false
    try { if ($null -ne (Get-Command 'pnpm' -ErrorAction Stop)) { $usePnpm = $true } } catch {}
    Push-Location $frontendDir
    try {
      if (-not $SkipInstall) {
        Log 'Installing frontend deps (auto-fix)...'
        if ($usePnpm) { pnpm install | Out-Null } else { npm install --no-audit --fund=false | Out-Null }
      } else { Log 'Skipping frontend npm install per flag.' }
      Log 'Building frontend (auto-fix)...'
      if ($usePnpm) { pnpm run build | Out-Null } else { npm run build | Out-Null }
    } finally { Pop-Location }
    if (Test-Path $distPath) { Log 'Frontend build complete.'; return $true }
    Fail 'Frontend build failed: dist/index.html not found after build.'
    return $false
  } catch {
    Fail "Invoke-FrontendBuild error: $_"
    return $false
  }
}

if (-not (Test-Path $stopScript)) { Fail "stop-all.ps1 not found at $stopScript"; exit 1 }
if (-not (Test-Path $startScript)) { Fail "start-all.ps1 not found at $startScript"; exit 1 }

try {
  Log "Stopping backend on port $Port..."
  # Use a child PowerShell process to avoid affecting current session state
  $stopArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File', $stopScript, '-Port', "$Port")
  if ($Force) { $stopArgs += '-Force' }
  $stopProc = Start-Process -FilePath 'powershell' -ArgumentList $stopArgs -Wait -PassThru -WindowStyle Hidden
  Log ("Stop script exited with code {0}" -f ($stopProc.ExitCode))
} catch {
  Warn "Stop script raised an exception: $_"
}

try {
  Log "Starting stack..."
  $startArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File', $startScript, '-Port', "$Port")
  if ($SkipFrontendBuild) { $startArgs += '-SkipFrontendBuild' }
  if ($SkipInstall) { $startArgs += '-SkipInstall' }
  if ($NoBrowser) { $startArgs += '-NoBrowser' }
  if ($Tail) { $startArgs += '-Tail' }
  if ($TailOnFail) { $startArgs += '-TailOnFail' }
  $startArgs += @('-HealthTimeoutSeconds', "$HealthTimeoutSeconds", '-MaxLogKB', "$MaxLogKB")

  $startProc = Start-Process -FilePath 'powershell' -ArgumentList $startArgs -Wait -PassThru
  $code = $startProc.ExitCode
  Log ("Start script exited with code {0}" -f $code)
  if ($code -ne 0) { exit $code }
} catch {
  Fail "Start script raised an exception: $_"
  exit 1
}

# Post-start automatic checks and auto-fixes
try {
  # Confirm backend PID is running
  if (Test-Path $pidFile) {
    $backendPidVal = Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($backendPidVal) {
      $p = Get-Process -Id $backendPidVal -ErrorAction SilentlyContinue
      if ($null -eq $p) { Warn ("Backend PID {0} not running after start." -f $backendPidVal) }
      else { Log ("Backend running. PID {0}, started {1}" -f $p.Id, $p.StartTime) }
    } else { Warn 'backend.pid is empty or unreadable.' }
  } else { Warn 'backend.pid not found after start.' }

  # Health check (fast)
  $healthUrl = "http://localhost:$Port/api/health"
  $health = Test-Http $healthUrl 5
  if (-not $health.ok) {
    Warn ("Health check failed: {0} ({1})" -f $health.url, $health.error)
    if ($Tail -or $TailOnFail) {
      if (Test-Path $serverLog) {
        Log '--- Last 60 lines of server-output.log ---'
        Get-Content -Path $serverLog -Tail 60
      } else { Warn "Server log not found at $serverLog" }
    }
    exit 1
  } else {
    Log ("Health OK: status {0}" -f $health.status)
  }

  # Ensure frontend dist exists and root is served
  $rootUrl = "http://localhost:$Port/"
  $indexUrl = "http://localhost:$Port/index.html"
  $rootRes = Test-Http $rootUrl 5
  $idxRes = Test-Http $indexUrl 5
  if ((-not $rootRes.ok) -or (-not $idxRes.ok)) {
    $rootIssue = if ($rootRes.ok) { 'ok' } else { ('fail: ' + ($rootRes.error | Out-String).Trim()) }
    $idxIssue = if ($idxRes.ok) { 'ok' } else { ('fail: ' + ($idxRes.error | Out-String).Trim()) }
    Warn ("Root/index not serving correctly (root={0}; index={1}). Attempting auto-build of frontend..." -f $rootIssue, $idxIssue)
    if (-not (Invoke-FrontendBuild -RespectSkip)) { exit 1 }
    # Re-test
    Start-Sleep -Milliseconds 500
    $idxRes = Test-Http $indexUrl 6
    if (-not $idxRes.ok) {
      Warn ("/index.html still not reachable: {0}" -f $idxRes.error)
    } else { Log 'Frontend index now reachable.' }
  } else {
    Log ("Root and index reachable (root={0}; index={1})" -f $rootRes.status, $idxRes.status)
  }
} catch {
  Warn "Post-start checks encountered an error: $_"
}

Log 'Restart complete.'
exit 0
