$ErrorActionPreference = 'Stop'
$base = 'http://localhost:3001'
Write-Host '=== Fetching forklifts & bins ==='
$forklifts = Invoke-RestMethod "$base/api/forklifts"
$bins = Invoke-RestMethod "$base/api/bins"
if(-not $forklifts){ throw 'No forklifts returned' }
$fk = $forklifts[0]
$nonDoor = $bins | Where-Object { $_.status -ne 'door' }
if($nonDoor.Count -lt 2){ throw 'Not enough non-door bins' }
$src = $nonDoor | Select-Object -First 1
$dst = $nonDoor | Select-Object -Last 1
Write-Host "Trip: $($fk.id) $($src.id) -> $($dst.id)"
$body = @{ forkliftId = $fk.id; sourceBinId = $src.id; destBinId = $dst.id } | ConvertTo-Json
$assign = Invoke-RestMethod "$base/api/assignTrip" -Method Post -ContentType 'application/json' -Body $body
Write-Host 'AssignTrip response:' ($assign | ConvertTo-Json -Depth 4)

function DumpSnap {
  param(
    [string]$label,
    [int]$delayMs = 0
  )
  if($delayMs -gt 0){ Start-Sleep -Milliseconds $delayMs }
  $snapForks = Invoke-RestMethod "$base/api/debug/forklifts"
  $detail = Invoke-RestMethod "$base/api/debug/forklift/$($fk.id)"
  Write-Host "-- $label --"
  Write-Host 'Forklifts:' ($snapForks | ConvertTo-Json -Depth 6)
  Write-Host 'Detail:' ($detail | ConvertTo-Json -Depth 6)
}

DumpSnap 'Snapshot 1 (200ms)' 200
DumpSnap 'Snapshot 2 (800ms)' 600
DumpSnap 'Snapshot 3 (1400ms)' 600

Write-Host 'Recent logs:'
$logs = Invoke-RestMethod "$base/api/debug/logs?limit=60"
$logs | ConvertTo-Json -Depth 6
