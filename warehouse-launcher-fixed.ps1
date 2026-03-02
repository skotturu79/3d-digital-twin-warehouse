param(
    [int]$Port = 3001,
    [int]$MaxRetries = 10,
    [int]$RetryDelaySeconds = 3,
    [int]$HealthTimeoutSeconds = 60
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

# Colors for console output
function Write-Info([string]$message) { 
    Write-Host "[INFO] $message" -ForegroundColor Green 
}
function Write-Warn([string]$message) { 
    Write-Host "[WARN] $message" -ForegroundColor Yellow 
}
function Write-Error-Custom([string]$message) { 
    Write-Host "[ERROR] $message" -ForegroundColor Red 
}

# Get script directory
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$stopScript = Join-Path $scriptDir 'stop-all.ps1'
$startScript = Join-Path $scriptDir 'start-all.ps1'

Write-Info "=== Warehouse Digital Twin Launcher ==="
Write-Info "Port: $Port | Max Retries: $MaxRetries | Retry Delay: $RetryDelaySeconds seconds"

# Function to test HTTP endpoint
function Test-HttpEndpoint {
    param([string]$url, [int]$timeoutSec = 5)
    try {
        $response = Invoke-WebRequest -Uri $url -TimeoutSec $timeoutSec -UseBasicParsing -ErrorAction Stop
        return @{ Success = $true; StatusCode = $response.StatusCode; Error = $null }
    } catch {
        return @{ Success = $false; StatusCode = 0; Error = $_.Exception.Message }
    }
}

# Function to force stop all warehouse processes
function Stop-WarehouseServices {
    Write-Info "Stopping all warehouse services..."
    try {
        if (Test-Path $stopScript) {
            $stopArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $stopScript, '-Port', $Port, '-Force')
            $stopProcess = Start-Process -FilePath 'powershell' -ArgumentList $stopArgs -Wait -PassThru -WindowStyle Hidden
            Write-Info "Stop script completed with exit code: $($stopProcess.ExitCode)"
        } else {
            Write-Warn "Stop script not found at: $stopScript"
        }
        
        # Additional cleanup - kill any remaining node processes on the port
        $processes = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue | 
                    ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue }
        
        if ($processes) {
            Write-Info "Force killing remaining processes on port $Port..."
            $processes | ForEach-Object { 
                Write-Info "Killing process: $($_.ProcessName) (PID: $($_.Id))"
                Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue 
            }
        }
        
        Start-Sleep -Seconds 2
        return $true
    } catch {
        Write-Error-Custom "Error stopping services: $_"
        return $false
    }
}

# Function to start warehouse services
function Start-WarehouseServices {
    Write-Info "Starting warehouse services..."
    try {
        if (-not (Test-Path $startScript)) {
            Write-Error-Custom "Start script not found at: $startScript"
            return $false
        }
        
        $startArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $startScript, 
                      '-Port', $Port, '-NoBrowser', '-HealthTimeoutSeconds', $HealthTimeoutSeconds)
        
        $startProcess = Start-Process -FilePath 'powershell' -ArgumentList $startArgs -Wait -PassThru -WindowStyle Hidden
        $exitCode = $startProcess.ExitCode
        
        Write-Info "Start script completed with exit code: $exitCode"
        return ($exitCode -eq 0)
    } catch {
        Write-Error-Custom "Error starting services: $_"
        return $false
    }
}

# Function to wait for services to be healthy
function Wait-ForHealthyServices {
    param([int]$maxAttempts = $MaxRetries)
    
    $healthUrl = "http://localhost:$Port/api/health"
    $ui5Url = "http://localhost:$Port/ui5app/"
    $mainUrl = "http://localhost:$Port/"
    
    Write-Info "Waiting for services to become healthy..."
    
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        Write-Info "Health check attempt $attempt of $maxAttempts..."
        
        # Check backend health endpoint
        $healthCheck = Test-HttpEndpoint -url $healthUrl -timeoutSec 5
        if ($healthCheck.Success) {
            Write-Info "Backend health check passed (Status: $($healthCheck.StatusCode))"
            
            # Check UI5 app
            $ui5Check = Test-HttpEndpoint -url $ui5Url -timeoutSec 5
            if ($ui5Check.Success) {
                Write-Info "UI5 app accessible (Status: $($ui5Check.StatusCode))"
            } else {
                Write-Warn "UI5 app not yet accessible: $($ui5Check.Error)"
            }
            
            # Check main app
            $mainCheck = Test-HttpEndpoint -url $mainUrl -timeoutSec 5
            if ($mainCheck.Success) {
                Write-Info "3D Scene accessible (Status: $($mainCheck.StatusCode))"
            } else {
                Write-Warn "3D Scene not yet accessible: $($mainCheck.Error)"
            }
            
            # If health check passes, consider it successful
            Write-Info "Services are healthy! Backend is responding."
            return $true
        } else {
            Write-Warn "Health check failed: $($healthCheck.Error)"
        }
        
        if ($attempt -lt $maxAttempts) {
            Write-Info "Waiting $RetryDelaySeconds seconds before retry..."
            Start-Sleep -Seconds $RetryDelaySeconds
        }
    }
    
    Write-Error-Custom "Services failed to become healthy after $maxAttempts attempts"
    return $false
}

# Function to open browsers
function Open-WarehouseBrowsers {
    Write-Info "Opening warehouse applications in browser..."
    
    $ui5Url = "http://localhost:$Port/ui5app/"
    $sceneUrl = "http://localhost:$Port/"
    
    try {
        # Open UI5 Fiori app
        Write-Info "Opening UI5 Warehouse App: $ui5Url"
        Start-Process $ui5Url
        Start-Sleep -Seconds 1
        
        # Open 3D Scene
        Write-Info "Opening 3D Warehouse Scene: $sceneUrl"
        Start-Process $sceneUrl
        
        Write-Info "Both applications opened in browser"
    } catch {
        Write-Error-Custom "Error opening browsers: $_"
        Write-Info "Manual URLs:"
        Write-Info "  UI5 App: $ui5Url"
        Write-Info "  3D Scene: $sceneUrl"
    }
}

# Main execution flow
try {
    Write-Info "Starting clean restart process..."
    
    # Step 1: Stop all services
    $stopResult = Stop-WarehouseServices
    if (-not $stopResult) {
        Write-Warn "Stop operation had issues, but continuing..."
    }
    
    # Step 2: Start services with retry logic
    $attempt = 1
    $startSuccessful = $false
    
    while ($attempt -le $MaxRetries -and -not $startSuccessful) {
        Write-Info "=== Start Attempt $attempt of $MaxRetries ==="
        
        $startResult = Start-WarehouseServices
        if ($startResult) {
            # Wait for services to be healthy
            $healthResult = Wait-ForHealthyServices -maxAttempts 5
            if ($healthResult) {
                $startSuccessful = $true
                Write-Info "Services started successfully!"
                break
            } else {
                Write-Warn "Services started but failed health check"
            }
        } else {
            Write-Warn "Failed to start services"
        }
        
        if ($attempt -lt $MaxRetries) {
            Write-Info "Retrying in $RetryDelaySeconds seconds..."
            Start-Sleep -Seconds $RetryDelaySeconds
            
            # Stop services before retry
            Write-Info "Stopping services before retry..."
            Stop-WarehouseServices | Out-Null
        }
        
        $attempt++
    }
    
    if (-not $startSuccessful) {
        Write-Error-Custom "Failed to start services after $MaxRetries attempts"
        Write-Info "Press any key to exit..."
        $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
        exit 1
    }
    
    # Step 3: Open browsers
    Open-WarehouseBrowsers
    
    Write-Info "=== Launch Complete! ==="
    Write-Info "Services are running on port $Port"
    Write-Info "Press any key to exit launcher..."
    $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    
} catch {
    Write-Error-Custom "Unexpected error: $_"
    Write-Info "Press any key to exit..."
    $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    exit 1
}