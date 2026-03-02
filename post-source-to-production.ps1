param(
  [string]$Server = "http://127.0.0.1:3001",
  [string]$ForkliftId = "FL-001"
)
$ErrorActionPreference = 'Stop'
$zones = Invoke-RestMethod "$Server/api/zones"
$binsResp = Invoke-RestMethod "$Server/api/bins"
$bins = if($binsResp.PSObject.Properties.Name -contains 'value') { $binsResp.value } else { $binsResp }
$src = $bins | Where-Object { $_.aisle -match '^STG-RECV' } | Select-Object -First 1
$prod = $zones.production | Select-Object -First 1
$body = @{ forkliftId=$ForkliftId; sourceBinId=$src.id; productionId=$prod.id } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -ContentType 'application/json' -Uri "$Server/api/flow/sourceToProduction" -Body $body