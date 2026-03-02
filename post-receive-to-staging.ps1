param(
  [string]$ForkliftId = 'FL-001',
  [string]$ReceivingId = 'recv-1',
  [string]$DestStagingBinId = 'STG-RECV-1-P01',
  [string]$Server = 'http://localhost:3001'
)
$payload = @{ forkliftId = $ForkliftId; receivingId = $ReceivingId; destStagingBinId = $DestStagingBinId } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "$Server/api/flow/receiveToStaging" -Method Post -ContentType 'application/json' -Body $payload
