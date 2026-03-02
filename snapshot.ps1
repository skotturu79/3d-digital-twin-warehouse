param(
  [string]$OutputDir = (Join-Path $PSScriptRoot 'snapshots'),
  [string]$NamePrefix = 'backup',
  [switch]$IncludeNodeModules
)
$ErrorActionPreference = 'Stop'
function Log([string]$m){ Write-Host "[snapshot] $m" }

try {
  $root = $PSScriptRoot
  if (-not (Test-Path $OutputDir)) { New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null }
  $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
  $zipName = "$NamePrefix-$stamp.zip"
  $zipPath = Join-Path $OutputDir $zipName

  Log "Creating snapshot at $zipPath"

  $temp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("snapshot_" + [guid]::NewGuid().ToString('n'))) -Force
  try {
    $copyFilter = @('data','frontend','server','*.ps1','*.cmd','README.md','server-output.log','start-all.ps1','stop-all.ps1','restart-all.ps1','test-flows.ps1','watch-receiving-outbound.ps1','PROJECT_COMPLETION_SUMMARY.md')

    foreach ($item in $copyFilter) {
      $src = Join-Path $root $item
      if (Test-Path $src) {
        $dest = Join-Path $temp (Split-Path $src -Leaf)
        if ((Get-Item $src).PSIsContainer) {
          # Directory copy with optional excludes
          $robocopyArgs = @("""$src""", """$dest""", '/E', '/NFL','/NDL','/NJH','/NJS','/NC','/NS')
          if (-not $IncludeNodeModules) {
            $robocopyArgs += @('/XD','node_modules','.vite','.git')
          }
          # Exclude large build artifacts
          $robocopyArgs += @('/XD','dist')
          Start-Process -FilePath robocopy -ArgumentList $robocopyArgs -Wait -NoNewWindow | Out-Null
        } else {
          Copy-Item -Path $src -Destination $dest -Force
        }
      }
    }

    # Always include server/package.json and lock for reproducibility
    $serverDir = Join-Path $root 'server'
    foreach ($f in @('package.json','package-lock.json')){
      $p = Join-Path $serverDir $f
      if (Test-Path $p) { Copy-Item $p -Destination (Join-Path $temp 'server') -Force -ErrorAction SilentlyContinue }
    }

    # Create ZIP
    Add-Type -AssemblyName 'System.IO.Compression.FileSystem'
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($temp.FullName, $zipPath)
  } finally {
    try { Remove-Item $temp.FullName -Recurse -Force -ErrorAction SilentlyContinue } catch {}
  }

  if (-not (Test-Path $zipPath)) { throw "Snapshot failed to create $zipPath" }
  Log "Snapshot complete: $zipPath"
  Log "Restore: unzip to a new folder and run start-all.ps1 (or npm install inside server/frontend if needed)."
  exit 0
} catch {
  Write-Error $_
  exit 1
}