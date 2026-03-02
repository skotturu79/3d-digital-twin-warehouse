param(
  [int]$Port = 3001,
  [int]$PollMs = 400,
  [int]$TimeoutSec = 90
)

function Get-Json($url){
  try { return Invoke-RestMethod -Uri $url -TimeoutSec 6 -ErrorAction Stop } catch { return $null }
}
function Post-Json($url, $body){
  try { return Invoke-RestMethod -Method Post -Uri $url -Body ($body | ConvertTo-Json -Compress) -ContentType 'application/json' -TimeoutSec 10 -ErrorAction Stop } catch { return $null }
}

$base = "http://localhost:$Port"
$health = Get-Json "$base/api/health"
if (-not $health) { Write-Host "Backend not reachable at $base" -ForegroundColor Yellow; exit 1 }

$forklifts = Get-Json "$base/api/forklifts"
$bins = Get-Json "$base/api/bins"
if (-not $forklifts -or -not $bins) { Write-Host "Failed to fetch forklifts/bins" -ForegroundColor Yellow; exit 1 }

$fk = $forklifts | Select-Object -First 1
$recv = $bins | Where-Object { $_.status -eq 'receiving' } | Select-Object -First 1
$prod = $bins | Where-Object { $_.status -eq 'production' -and $_.id -eq 'production-1' } | Select-Object -First 1
$door = $bins | Where-Object { $_.status -eq 'door' } | Select-Object -First 1

if (-not $fk -or -not $recv -or -not $prod -or -not $door) {
  Write-Host "Missing a required zone (fk/recv/prod/door)" -ForegroundColor Yellow
  exit 1
}

Write-Host "1) Receiving -> Production ..." -ForegroundColor Cyan
$resp1 = Post-Json "$base/api/flow/receiveToProduction" @{ forkliftId = $fk.id; receivingId = $recv.id }
if (-not $resp1 -or $resp1.status -ne 'success') { Write-Host "receiveToProduction failed" -ForegroundColor Red; exit 1 }

$stopAt = (Get-Date).AddSeconds($TimeoutSec)
$atTarget = $false
while((Get-Date) -lt $stopAt){
  Start-Sleep -Milliseconds $PollMs
  $snap = Get-Json "$base/api/debug/forklifts"
  if ($snap -and $snap.forklifts) {
    $me = $snap.forklifts | Where-Object { $_.id -eq $fk.id }
    if ($me -and $me.atTarget) { $atTarget = $true; break }
  }
}
if (-not $atTarget) { Write-Host "Timed out waiting for arrival at production" -ForegroundColor Yellow; exit 1 }
Write-Host "Arrived at production." -ForegroundColor Green

Write-Host "2) Production -> Door ..." -ForegroundColor Cyan
$resp2 = Post-Json "$base/api/flow/productionToOutbound" @{ forkliftId = $fk.id; doorId = $door.id }
if (-not $resp2 -or $resp2.status -ne 'success') { Write-Host "productionToOutbound failed" -ForegroundColor Red; exit 1 }

$stopAt = (Get-Date).AddSeconds($TimeoutSec)
$atTarget = $false
while((Get-Date) -lt $stopAt){
  Start-Sleep -Milliseconds $PollMs
  $snap = Get-Json "$base/api/debug/forklifts"
  if ($snap -and $snap.forklifts) {
    $me = $snap.forklifts | Where-Object { $_.id -eq $fk.id }
    if ($me -and $me.atTarget) { $atTarget = $true; break }
  }
}
if (-not $atTarget) { Write-Host "Timed out waiting for arrival at door" -ForegroundColor Yellow; exit 1 }
Write-Host "Arrived at outbound door." -ForegroundColor Green

Write-Host "Production flows verified." -ForegroundColor Green
exit 0
