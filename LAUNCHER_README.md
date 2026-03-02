# Warehouse Digital Twin Launcher

This package contains multiple launcher options for the Warehouse Digital Twin application.

## Available Launchers

### 1. WarehouseLauncher.cmd (Recommended)
- **File**: `WarehouseLauncher.cmd`
- **Type**: Windows Batch File
- **Usage**: Double-click to run
- **Features**: 
  - Clean restart with retry logic
  - Colorized console output
  - Error handling and helpful messages
  - Automatically opens both UI5 and 3D applications in browser

### 2. WarehouseLauncher.vbs
- **File**: `WarehouseLauncher.vbs`  
- **Type**: VBScript
- **Usage**: Double-click to run
- **Features**:
  - Silent operation with popup notifications
  - Good for users who prefer minimal console interaction

### 3. warehouse-launcher.ps1
- **File**: `warehouse-launcher.ps1`
- **Type**: PowerShell Script
- **Usage**: Run from PowerShell: `.\warehouse-launcher.ps1`
- **Features**:
  - Full featured with advanced retry logic
  - Configurable parameters (port, retries, timeouts)
  - Detailed logging and health checks
  - Force kills stuck processes

## How It Works

1. **Clean Stop**: Stops all warehouse services and kills any stuck processes
2. **Smart Start**: Starts backend and frontend with retry logic
3. **Health Checks**: Verifies services are responding before continuing
4. **Browser Launch**: Automatically opens both applications:
   - UI5 Warehouse App: `http://localhost:3001/ui5app/`
   - 3D Warehouse Scene: `http://localhost:3001/`

## Parameters (PowerShell only)

```powershell
.\warehouse-launcher.ps1 -Port 3001 -MaxRetries 10 -RetryDelaySeconds 3 -HealthTimeoutSeconds 60
```

- `-Port`: Backend server port (default: 3001)
- `-MaxRetries`: Maximum restart attempts (default: 10)
- `-RetryDelaySeconds`: Delay between retries (default: 3)
- `-HealthTimeoutSeconds`: Timeout for health checks (default: 60)

## Creating an EXE File

To convert the batch file to an EXE:

1. Use online batch-to-exe converters like:
   - Bat To Exe Converter
   - Advanced BAT to EXE Converter
   - IExpress (built into Windows)

2. Or use the provided C# source (`WarehouseLauncher.cs`) with Visual Studio

## Troubleshooting

- **Port 3001 in use**: The launcher will attempt to kill existing processes
- **Scripts not found**: Ensure `stop-all.ps1` and `start-all.ps1` exist in the same directory
- **Permission errors**: Run as Administrator if needed
- **PowerShell execution policy**: The launcher uses `-ExecutionPolicy Bypass`

## Directory Structure Required

```
warehouse-launcher.ps1
WarehouseLauncher.cmd
WarehouseLauncher.vbs
stop-all.ps1
start-all.ps1
frontend/
server/
...
```