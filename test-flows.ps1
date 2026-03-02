param(
  [int]$Port = 3001
)
$ErrorActionPreference = 'Stop'
function Log([string]$m){ Write-Host "[test] $m" }

function PostJson($url, $obj){
  $json = $obj | ConvertTo-Json -Depth 6
  return Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $json
}

try {
  $base = "http://localhost:$Port"
  Log "Health check..."
  $health = Invoke-RestMethod -Uri "$base/api/health"
  Log ("Health OK (bins={0}, forklifts={1})" -f $health.bins, $health.forklifts)

  Log "Fetch forklifts..."
  $forklifts = Invoke-RestMethod -Uri "$base/api/forklifts"
  if (-not $forklifts -or $forklifts.Count -lt 2) { throw "Expected at least 2 forklifts" }
  $fk1 = $forklifts[0].id
  $fk2 = $forklifts[1].id
  Log ("Using forklifts: {0}, {1}" -f $fk1, $fk2)

  Log "Fetch zones..."
  $zones = Invoke-RestMethod -Uri "$base/api/zones"
  $recv = $zones.receivingDoors | Select-Object -First 1
  $door = $zones.outboundDoors | Select-Object -First 1
  if (-not $recv -or -not $door) { throw "Zones missing receiving or outbound doors" }
  Log ("Using receiving={0} and door={1}" -f $recv.id, $door.id)

  Log "Pick a storage bin..."
  $bins = Invoke-RestMethod -Uri "$base/api/bins"
  $storage = $bins | Where-Object { $_.status -ne 'door' -and $_.status -ne 'receiving' -and $_.status -ne 'production' } | Select-Object -First 1
  if (-not $storage) { throw "No storage bin found" }
  Log ("Using storage bin {0}" -f $storage.id)

  Log "Test Receiving -> Outbound..."
  $r1 = PostJson "$base/api/flow/receiveToOutbound" @{ forkliftId=$fk1; receivingId=$recv.id; doorId=$door.id }
  Log ("receiveToOutbound: {0}" -f ($r1 | ConvertTo-Json -Depth 5))

  Start-Sleep -Milliseconds 300
  Log "Test Receiving -> Storage..."
  $r2 = PostJson "$base/api/flow/receiveToStorage" @{ forkliftId=$fk2; receivingId=$recv.id; destBinId=$storage.id }
  Log ("receiveToStorage: {0}" -f ($r2 | ConvertTo-Json -Depth 5))

  Start-Sleep -Milliseconds 300
  $dbg = Invoke-RestMethod -Uri "$base/api/debug/forklifts"
  Log ("Forklift snapshot: {0}" -f ($dbg | ConvertTo-Json -Depth 5))
  Log "Done"
} catch {
  Write-Error $_
  exit 1
}
