param(
  [int]$Port = 3001,
  [string]$ForkliftId,
  [string]$ReceivingId,
  [string]$DoorId,
  [int]$PollMs = 500,
  [int]$TimeoutSec = 180
)
$ErrorActionPreference = 'Stop'
function Log([string]$m){ Write-Host "[watch] $m" }
function PostJson($url, $obj){
  $json = $obj | ConvertTo-Json -Depth 6
  return Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $json
}

try {
  $base = "http://127.0.0.1:$Port"
  Log "Health check..."
  $health = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 5
  Log ("Health OK (bins={0}, forklifts={1})" -f $health.bins, $health.forklifts)

  Log "Fetch zones & forklifts..."
  $zones = Invoke-RestMethod -Uri "$base/api/zones" -TimeoutSec 5
  $forklifts = Invoke-RestMethod -Uri "$base/api/forklifts" -TimeoutSec 5

  if (-not $ForkliftId) { $ForkliftId = $forklifts[0].id }
  if (-not $ReceivingId) { $ReceivingId = ($zones.receivingDoors | Select-Object -First 1).id }
  if (-not $DoorId) { $DoorId = ($zones.outboundDoors | Select-Object -First 1).id }

  if (-not $ForkliftId -or -not $ReceivingId -or -not $DoorId) { throw "Missing required ids (forklift=$ForkliftId, receiving=$ReceivingId, door=$DoorId)" }
  Log ("Using forklift={0}, receiving={1}, door={2}" -f $ForkliftId, $ReceivingId, $DoorId)

  Log "Trigger Receiving -> Outbound..."
  $resp = PostJson "$base/api/flow/receiveToOutbound" @{ forkliftId=$ForkliftId; receivingId=$ReceivingId; doorId=$DoorId }
  Log ("Flow response: {0}" -f ($resp | ConvertTo-Json -Depth 5))

  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $lastIdx = -1
  $printedHeader = $false
  do {
    Start-Sleep -Milliseconds $PollMs
    $dbg = Invoke-RestMethod -Uri "$base/api/debug/forklifts" -TimeoutSec 5
    $fk = ($dbg.forklifts | Where-Object { $_.id -eq $ForkliftId })
    if (-not $fk) { continue }
    if (-not $printedHeader) { Log "step/len  x    y    status  atTarget"; $printedHeader = $true }
    $line = ("{0,3}/{1,-3}  {2,5:N1} {3,5:N1}  {4,-6}  {5}" -f ($fk.currentStepIndex), ($fk.pathLength), ($fk.x), ($fk.y), ($fk.status), ($fk.atTarget))
    Write-Host $line
    if ($fk.atTarget -and $fk.status -eq 'idle') { break }
  } while ((Get-Date) -lt $deadline)

  if (-not ($fk.atTarget -and $fk.status -eq 'idle')) { throw "Timed out waiting for forklift $ForkliftId to reach $DoorId" }
  Log ("Arrived at target. id={0}, door={1}, steps={2}" -f $ForkliftId, $DoorId, $fk.pathLength)
  exit 0
} catch {
  Write-Error $_
  exit 1
}