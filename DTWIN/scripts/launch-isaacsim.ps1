param(
  [switch]$NoEditor,
  [switch]$LogConsole,
  [string]$ExtraArgs
)
$ErrorActionPreference = 'Stop'

function Log($m){ Write-Host "[isaac-launch] $m" }

function Find-IsaacSimBat {
  $candidates = @()
  $localPkg = Join-Path $env:LOCALAPPDATA 'ov\pkg'
  if (Test-Path $localPkg) {
    $candidates += Get-ChildItem -Path $localPkg -Filter 'isaac*' -Directory -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName 'isaac-sim.bat' }
  }
  $programFiles = Join-Path $env:ProgramFiles 'NVIDIA Omniverse'
  if (Test-Path $programFiles) {
    $candidates += Get-ChildItem -Path $programFiles -Recurse -Filter 'isaac-sim.bat' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
  }
  return $candidates | Where-Object { Test-Path $_ }
}

try {
  $bins = Find-IsaacSimBat
  if (-not $bins -or $bins.Count -eq 0) {
    Log "Isaac Sim not found. Please install via Omniverse Launcher."
    Log "Run: ./scripts/install-isaacsim.ps1"
    exit 1
  }
  $bat = $bins[0]
  Log "Using: $bat"

  $launchArgs = @()
  if ($NoEditor) { $launchArgs += '--noEditor' }
  if ($LogConsole) { $launchArgs += '--/app/window/consoleEnabled=true' }
  if ($ExtraArgs) { $launchArgs += $ExtraArgs }

  # Start the batch file; it sets up the Isaac Sim Python environment
  Start-Process -FilePath $bat -ArgumentList $launchArgs -WindowStyle Normal
  Log "Launched Isaac Sim."
  exit 0
} catch {
  Write-Error "Launch failed: $_"
  exit 2
}