param(
  [string]$StagingBinId = 'STG-RECV-1-P01',
  [string]$ItemId = '',
  [string]$Server = 'http://localhost:3001'
)
$payload = @{ stagingBinId = $StagingBinId }
if ($ItemId -and $ItemId.Length -gt 0) { $payload.itemId = $ItemId }
$body = $payload | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "$Server/api/staging/sendToConveyor" -Method Post -ContentType 'application/json' -Body $body
