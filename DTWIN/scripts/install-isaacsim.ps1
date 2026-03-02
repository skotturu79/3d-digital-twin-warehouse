param()
$ErrorActionPreference = 'Stop'

function Log($m){ Write-Host "[isaac-install] $m" }

try {
  Log "Opening NVIDIA Omniverse Launcher download page in your browser..."
  $url = 'https://www.nvidia.com/en-us/omniverse/download/'
  Start-Process $url | Out-Null
  Log "In the Omniverse Launcher, go to Exchange → search 'Isaac Sim' → Install."
  exit 0
} catch {
  Write-Error "Failed to open download page: $_"
  exit 2
}