param(
  [string]$ForkliftId = 'FL-001',
  [string]$ProductionId = 'production-1',
  [string]$DestBinId = 'PROD-P01',
  [string]$BaseUrl = 'http://127.0.0.1:3001'
)
$ErrorActionPreference = 'Stop'
try {
  $body = @{ forkliftId = $ForkliftId; productionId = $ProductionId; destBinId = $DestBinId } | ConvertTo-Json -Compress
  $res = Invoke-RestMethod -Uri ("$BaseUrl/api/flow/productionToBin") -Method Post -ContentType 'application/json' -Body $body
  $res | ConvertTo-Json -Compress
} catch {
  Write-Error $_
  exit 1
}
