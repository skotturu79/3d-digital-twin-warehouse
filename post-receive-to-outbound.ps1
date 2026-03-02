param(
  [string]$Server = "http://127.0.0.1:3001",
  [string]$ForkliftId = "FL-001"
)
$ErrorActionPreference = 'Stop'
$zones = Invoke-RestMethod "$Server/api/zones"
$receiving = $zones.receivingDoors | Select-Object -First 1
$outbound = $zones.outboundDoors | Select-Object -First 1
if(-not $receiving) { throw 'No receiving door found' }
if(-not $outbound) { throw 'No outbound door found' }
$body = @{ forkliftId=$ForkliftId; receivingId=$receiving.id; doorId=$outbound.id } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -ContentType 'application/json' -Uri "$Server/api/flow/receiveToOutbound" -Body $body