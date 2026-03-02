param()
$ErrorActionPreference = 'Stop'

function Log($m){ Write-Host "[gpu-check] $m" }

try {
  $nvidiaSmi = (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
  if (-not $nvidiaSmi) {
    Log "nvidia-smi not found in PATH. If you have an NVIDIA GPU, install the NVIDIA driver." 
    Log "Download: https://www.nvidia.com/Download/index.aspx"
    exit 1
  }
  Log "Found nvidia-smi at: $($nvidiaSmi.Source)"
  & $nvidiaSmi.Source | Select-Object -First 10 | Out-Host
  exit 0
} catch {
  Write-Error "GPU check failed: $_"
  exit 2
}