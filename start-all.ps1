param(
  [int]$Port = 3001,
  [switch]$SkipFrontendBuild,
  [switch]$SkipInstall,
  [switch]$NoBrowser,
  [switch]$Tail,
  [switch]$TailOnFail,
  [int]$HealthTimeoutSeconds = 48,
  [int]$MaxLogKB = 1024
)
$ErrorActionPreference = "Continue"

function Log([string]$m){ Write-Host "[start-all] $m" }
function Warn([string]$m){ Write-Warning "[start-all] $m" }
function Fail([string]$m){ Write-Error "[start-all] $m" }

# Begin transcript (log to file for troubleshooting)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$logPath = Join-Path $root "start-all.log"
try { Start-Transcript -Path $logPath -Append -ErrorAction SilentlyContinue | Out-Null } catch {}

function Test-CommandExists([string]$cmd) {
  try { return $null -ne (Get-Command $cmd -ErrorAction Stop) } catch { return $false }
}

function Test-NodeAndNpm {
  if (-not (Test-CommandExists 'node')) { Fail "Node.js not found in PATH. Install Node 18+ and retry."; return $false }
  if (-not (Test-CommandExists 'npm')) { Fail "npm not found in PATH. Install Node.js (includes npm) and retry."; return $false }
  try {
    $ver = (node -v) -replace "^v", ""
    $major = [int]($ver.Split('.')[0])
    Log "Detected Node v$ver"
    if ($major -lt 18) { Fail "Node $ver detected; require v18 or newer."; return $false }
  } catch {
    Warn "Unable to parse Node version. Proceeding..."
  }
  return $true
}

if (-not (Test-NodeAndNpm)) {
  Warn "Aborting startup due to missing prerequisites. See $logPath"
  try { Stop-Transcript | Out-Null } catch {}
  exit 1
}

# Stop Windows service if present (ignore errors)
try { sc.exe stop DigitalTwinWarehouse | Out-Null } catch {}

# Free port
try {
  $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($conns) { Log "Killing PID $($conns.OwningProcess) on port $Port"; Stop-Process -Id $conns.OwningProcess -Force }
} catch { Warn ("Unable to query/stop process on port {0}: {1}" -f $Port, $_) }

$frontend = Join-Path $root "frontend"
$server = Join-Path $root "server"

# Choose package manager: prefer pnpm if available
$usePnpm = $false
try { if (Test-CommandExists 'pnpm') { $usePnpm = $true } } catch {}
$pm = if ($usePnpm) { 'pnpm' } else { 'npm' }
Log ("Using package manager: {0}" -f $pm)

if (-not $SkipFrontendBuild) {
  Push-Location $frontend
  try {
    if (-not $SkipInstall) {
      Log "Installing frontend deps..."
      if ($usePnpm) { pnpm install } else { npm install --no-audit --fund=false }
      if ($LASTEXITCODE -ne 0) { throw "npm install (frontend) failed with exit code $LASTEXITCODE" }
    } else { Log "Skipping frontend npm install (per flag)." }

    Log "Building frontend..."
    if ($usePnpm) { pnpm run build } else { npm run build }
    if ($LASTEXITCODE -ne 0) { throw "npm run build (frontend) failed with exit code $LASTEXITCODE" }
  } catch {
    Fail $_
    Pop-Location
    try { Stop-Transcript | Out-Null } catch {}
    exit 1
  }
  Pop-Location
} else {
  Log "Skipping frontend build (per flag)." }

# Start backend using node directly with log redirection
# Rotate existing server-output.log if too large
$serverLog = Join-Path $root "server-output.log"
if (Test-Path $serverLog) {
  try {
    $lenKB = [math]::Round((Get-Item $serverLog).Length / 1KB)
    if ($lenKB -gt $MaxLogKB) {
      $arch = Join-Path $root ("server-output_{0:yyyyMMdd_HHmmss}.log" -f (Get-Date))
      Move-Item $serverLog $arch -Force
      Log "Rotated large log ($lenKB KB) -> $(Split-Path $arch -Leaf)"
    } else {
      Remove-Item $serverLog -Force -ErrorAction SilentlyContinue
    }
  } catch { Warn "Log rotation failed: $_" }
}

# Ensure log file exists before starting background writers (makes tail reliable)
try {
  if (-not (Test-Path $serverLog)) { New-Item -Path $serverLog -ItemType File -Force | Out-Null }
  Add-Content -Path $serverLog -Value ("--- server start {0} ---" -f (Get-Date))
} catch { Warn "Unable to pre-create server log: $_" }

Push-Location $server
try {
  if (-not $SkipInstall) {
    Log "Installing backend deps..."
    if ($usePnpm) { pnpm install } else { npm install --no-audit --fund=false }
    if ($LASTEXITCODE -ne 0) { throw "npm install (server) failed with exit code $LASTEXITCODE" }
  } else { Log "Skipping backend npm install (per flag)." }

  Log "Starting backend (node index.js)..."
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = "node"
  $startInfo.Arguments = "index.js"
  $startInfo.WorkingDirectory = $server
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  # Pass PORT to backend explicitly (allows overriding -Port)
  try { $startInfo.Environment['PORT'] = "$Port" } catch {}
  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $startInfo
  $null = $proc.Start()
  # Async log write
  $stdOutWriter = {
    param($p,$logFile)
    try {
      while (-not $p.HasExited) {
        if (!$p.StandardOutput.EndOfStream) {
          $line = $p.StandardOutput.ReadLine()
          if ($line) { Add-Content -Path $logFile -Value $line }
        } else { Start-Sleep -Milliseconds 100 }
      }
      while (!$p.StandardOutput.EndOfStream) { Add-Content -Path $logFile -Value $p.StandardOutput.ReadLine() }
    } catch {}
  }
  $stdErrWriter = {
    param($p,$logFile)
    try {
      while (-not $p.HasExited) {
        if (!$p.StandardError.EndOfStream) {
          $line = $p.StandardError.ReadLine()
          if ($line) { Add-Content -Path $logFile -Value "[ERR] $line" }
        } else { Start-Sleep -Milliseconds 120 }
      }
      while (!$p.StandardError.EndOfStream) { Add-Content -Path $logFile -Value "[ERR] $($p.StandardError.ReadLine())" }
    } catch {}
  }
  Start-Job -ScriptBlock $stdOutWriter -ArgumentList $proc,$serverLog | Out-Null
  Start-Job -ScriptBlock $stdErrWriter -ArgumentList $proc,$serverLog | Out-Null
  Log "Backend PID: $($proc.Id) logging to $serverLog"
  # Write PID file
  try { Set-Content -Path (Join-Path $root 'backend.pid') -Value $proc.Id -Encoding ascii } catch { Warn "Failed writing backend.pid: $_" }
} catch {
  Fail $_
  Pop-Location
  try { Stop-Transcript | Out-Null } catch {}
  exit 1
}
Pop-Location

 # Wait for health then open browser
 $health = "http://localhost:$Port/api/health"
 $ok = $false
 $attempts = [math]::Ceiling(($HealthTimeoutSeconds*1000)/800)
 for ($i=0; $i -lt $attempts; $i++){
   try {
     $res = Invoke-WebRequest -Uri $health -TimeoutSec 3 -ErrorAction Stop
     if ($res.StatusCode -eq 200) { $ok = $true; break } else { Log "Health attempt $i returned status $($res.StatusCode)" }
   } catch {}
   Start-Sleep -Milliseconds 800
 }
 if ($ok) {
   Log "Backend healthy."
   if (-not $NoBrowser) {
     Log "Opening browser..."
     try { Start-Process "http://localhost:$Port" } catch { Warn "Couldn't open browser automatically. Open http://localhost:$Port manually." }
   } else { Log "NoBrowser flag set; not opening browser." }
 } else {
   Warn "Health timed out after $HealthTimeoutSeconds s. Check server console and $logPath"
   if ($Tail -or $TailOnFail) { Log "Tailing server-output.log due to health failure..." }
 }

if ($Tail -or ($TailOnFail -and -not $ok)) {
  $serverLog = Join-Path $root "server-output.log"
  # Wait briefly for log file to appear (race: async writers)
  $waitElapsed = 0
  while (-not (Test-Path $serverLog) -and $waitElapsed -lt 2000) {
    Start-Sleep -Milliseconds 150
    $waitElapsed += 150
  }
  if (Test-Path $serverLog) {
    Log "--- Tailing $serverLog (Ctrl+C to stop) ---"
    Get-Content -Path $serverLog -Wait -Tail 40
  } else {
    Warn "Tail requested but log not found after initial wait: $serverLog"
    # Secondary retry: sometimes writer threads start a bit later
    $retryElapsed = 0
    while (-not (Test-Path $serverLog) -and $retryElapsed -lt 3000) {
      Start-Sleep -Milliseconds 200
      $retryElapsed += 200
    }
    if (Test-Path $serverLog) {
      Log "Log appeared after retry (${retryElapsed}ms). Beginning tail..."
      Get-Content -Path $serverLog -Wait -Tail 40
    } else {
      Warn "Still no log file. You can manually inspect process output via: Get-Process -Id $($proc.Id) or restart without -Tail."
    }
  }
}

try { Stop-Transcript | Out-Null } catch {}