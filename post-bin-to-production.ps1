param(
  [string]$Server = "http://127.0.0.1:3001",
  [string]$ForkliftId = "FL-001"
)
$ErrorActionPreference = 'Stop'
$zones = Invoke-RestMethod "$Server/api/zones"
$binsResp = Invoke-RestMethod "$Server/api/bins"
$bins = if($binsResp.PSObject.Properties.Name -contains 'value') { $binsResp.value } else { $binsResp }
$prod = $zones.production | Select-Object -First 1
$src = $bins | Where-Object { $_.status -eq 'occupied' -and $_.aisle -match '^(A|RACK)' } | Select-Object -First 1
if(-not $src) { $src = $bins | Where-Object { $_.status -eq 'occupied' } | Select-Object -First 1 }
if(-not $src) { throw 'No occupied bin found' }
$body = @{ forkliftId=$ForkliftId; sourceBinId=$src.id; productionId=$prod.id } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -ContentType 'application/json' -Uri "$Server/api/flow/binToProduction" -Body $body