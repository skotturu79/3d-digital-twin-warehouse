param(
  [string]$Server = "http://127.0.0.1:3001",
  [string]$ForkliftId = "FL-001",
  [int]$TimeoutSec = 120,
  [string]$OutputPath = ".\smoke-results.json"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = 'SilentlyContinue'

function Get-Json($url) { Invoke-RestMethod $url }
function Post-Json($url, $obj) { Invoke-RestMethod -Method Post -ContentType 'application/json' -Uri $url -Body ($obj | ConvertTo-Json -Compress) }
function Wait-UntilIdle([string]$forkliftId, [int]$timeoutSec) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  do {
    Start-Sleep -Milliseconds 500
    $fk = Get-Json "$Server/api/debug/forklift/$forkliftId"
  } while ($sw.Elapsed.TotalSeconds -lt $timeoutSec -and $fk.status -ne 'idle' -and -not $fk.atTarget)
  return $fk
}

# Normalize forklifts before starting to avoid leftover tasks
try { Post-Json "$Server/api/normalizeForklifts" @{ hard=$true } | Out-Null } catch {}

# Gather inventory
$zones = Get-Json "$Server/api/zones"
$binsResp = Get-Json "$Server/api/bins"
$bins = if($binsResp.PSObject.Properties.Name -contains 'value') { $binsResp.value } else { $binsResp }
$forklifts = (Get-Json "$Server/api/forklifts").value

# Candidates
$receiving = $zones.receivingDoors | Select-Object -First 1
$outbound = $zones.outboundDoors | Select-Object -First 1
$prodZone = $zones.production | Select-Object -First 1
$prodBins = $bins | Where-Object { $_.aisle -eq 'PROD-BIN' -or $_.id -match '^PROD-BIN' }
$anEmptyBin = $bins | Where-Object { $_.status -eq 'empty' -and $_.aisle -match '^(A|RACK)' } | Select-Object -First 1
$rackBin = $bins | Where-Object { $_.aisle -match '^RACK' -and $_.status -eq 'empty' } | Select-Object -First 1
if(-not $rackBin) { $rackBin = $anEmptyBin }
$staging = $bins | Where-Object { $_.aisle -match '^STG-RECV' } | Select-Object -First 1

if(-not $receiving) { throw 'No receiving door found' }
if(-not $outbound) { throw 'No outbound door found' }
if(-not $anEmptyBin) { throw 'No empty storage bin found' }
if(-not $staging) { throw 'No staging bin found' }

$results = @()
function Record($name, $ok, $data) { $results += [pscustomobject]@{ flow=$name; ok=$ok; data=$data } }

# 1) Receiving -> Staging
try {
  $resp = Post-Json "$Server/api/flow/receiveToStaging" @{ forkliftId=$ForkliftId; receivingId=$receiving.id; destStagingBinId=$staging.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'receiveToStaging' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'receiveToStaging' $false $_.Exception.Message }

# 2) Receiving -> Rack
try {
  $resp = Post-Json "$Server/api/flow/receiveToRack" @{ forkliftId=$ForkliftId; receivingId=$receiving.id; destRackBinId=$rackBin.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'receiveToRack' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'receiveToRack' $false $_.Exception.Message }

# 3) Receiving -> Outbound
try {
  $resp = Post-Json "$Server/api/flow/receiveToOutbound" @{ forkliftId=$ForkliftId; receivingId=$receiving.id; doorId=$outbound.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'receiveToOutbound' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'receiveToOutbound' $false $_.Exception.Message }

# 4) Bin -> Production (if prod bins exist or using closest bin)
try {
  $srcBin = if($prodBins -and $prodBins.Count -gt 0) { $prodBins | Select-Object -First 1 } else { $anEmptyBin }
  $resp = Post-Json "$Server/api/flow/binToProduction" @{ forkliftId=$ForkliftId; sourceBinId=$srcBin.id; productionId=$prodZone.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'binToProduction' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'binToProduction' $false $_.Exception.Message }

# 5) Production -> Bin
try {
  $resp = Post-Json "$Server/api/flow/productionToBin" @{ forkliftId=$ForkliftId; productionId=$prodZone.id; destBinId=$anEmptyBin.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'productionToBin' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'productionToBin' $false $_.Exception.Message }

# 6) Rack -> Outbound
try {
  $rackSrc = $bins | Where-Object { $_.aisle -match '^RACK' -and $_.status -eq 'occupied' } | Select-Object -First 1
  if(-not $rackSrc) { $rackSrc = $bins | Where-Object { $_.aisle -match '^(A|RACK)' -and $_.status -eq 'occupied' } | Select-Object -First 1 }
  if($rackSrc) {
    $resp = Post-Json "$Server/api/flow/rackToOutbound" @{ forkliftId=$ForkliftId; sourceRackBinId=$rackSrc.id; doorId=$outbound.id }
    $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
    Record 'rackToOutbound' ($fk.atTarget -or $fk.status -eq 'idle') $resp
    Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
  } else {
    Record 'rackToOutbound' $false 'No occupied rack/storage bin found'
  }
} catch { Record 'rackToOutbound' $false $_.Exception.Message }

# 7) Source(any) -> Door (generic)
try {
  $anySrc = $staging
  $resp = Post-Json "$Server/api/flow/sourceToDoor" @{ forkliftId=$ForkliftId; sourceBinId=$anySrc.id; doorId=$outbound.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'sourceToDoor' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'sourceToDoor' $false $_.Exception.Message }

# 8) Source(any) -> Production (generic)
try {
  $anySrc = $staging
  $resp = Post-Json "$Server/api/flow/sourceToProduction" @{ forkliftId=$ForkliftId; sourceBinId=$anySrc.id; productionId=$prodZone.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'sourceToProduction' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'sourceToProduction' $false $_.Exception.Message }

# 9) Production -> Outbound
try {
  $resp = Post-Json "$Server/api/flow/productionToOutbound" @{ forkliftId=$ForkliftId; productionId=$prodZone.id; doorId=$outbound.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'productionToOutbound' ($fk.atTarget -or $fk.status -eq 'idle') $resp
  Post-Json "$Server/api/normalizeForklifts" @{ hard=$false } | Out-Null
} catch { Record 'productionToOutbound' $false $_.Exception.Message }

# 10) Door->Door (move between doors)
try {
  $doorB = ($zones.outboundDoors | Select-Object -Last 1)
  $resp = Post-Json "$Server/api/flow/doorToDoor" @{ forkliftId=$ForkliftId; sourceDoorId=$outbound.id; destDoorId=$doorB.id }
  $fk = Wait-UntilIdle $ForkliftId $TimeoutSec
  Record 'doorToDoor' ($fk.atTarget -or $fk.status -eq 'idle') $resp
} catch { Record 'doorToDoor' $false $_.Exception.Message }

# Output summary to file and stdout
$json = $results | ConvertTo-Json -Depth 6
Set-Content -LiteralPath $OutputPath -Value $json -Encoding UTF8
$json
