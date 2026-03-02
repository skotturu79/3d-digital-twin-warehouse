param(
  [string]$Server = "http://127.0.0.1:3001",
  [string]$ForkliftId = "FL-001"
)
$ErrorActionPreference = 'Stop'
$zones = Invoke-RestMethod "$Server/api/zones"
$binsResp = Invoke-RestMethod "$Server/api/bins"
$bins = if($binsResp.PSObject.Properties.Name -contains 'value') { $binsResp.value } else { $binsResp }
$src = $bins | Where-Object { $_.aisle -match '^RACK' -and $_.status -eq 'occupied' } | Select-Object -First 1
if(-not $src) { $src = $bins | Where-Object { $_.aisle -match '^(A|RACK)' -and $_.status -eq 'occupied' } | Select-Object -First 1 }
$door = $zones.outboundDoors | Select-Object -First 1
if(-not $src) { throw 'No occupied rack/storage bin found' }
$body = @{ forkliftId=$ForkliftId; sourceRackBinId=$src.id; doorId=$door.id } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -ContentType 'application/json' -Uri "$Server/api/flow/rackToOutbound" -Body $body