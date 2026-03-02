@echo off
title Warehouse Digital Twin Launcher
color 0A
echo ============================================
echo    Warehouse Digital Twin Launcher v1.0
echo ============================================
echo.
echo [INFO] Starting warehouse services...
echo.

rem Change to script directory
cd /d "%~dp0"

rem Check if PowerShell script exists
if not exist "warehouse-launcher.ps1" (
    echo [ERROR] warehouse-launcher.ps1 not found!
    echo Make sure this file is in the same directory as warehouse-launcher.ps1
    echo.
    echo Press any key to exit...
    pause >nul
    exit /b 1
)

rem Run the PowerShell launcher with default settings
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0warehouse-launcher.ps1"

rem Check exit code
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Launcher failed with exit code %ERRORLEVEL%
    echo.
    echo Common solutions:
    echo - Ensure port 3001 is not in use by another application
    echo - Check if Node.js is installed and accessible
    echo - Verify stop-all.ps1 and start-all.ps1 exist in this directory
    echo.
    echo Press any key to exit...
    pause >nul
    exit /b %ERRORLEVEL%
)

echo.
echo [SUCCESS] Warehouse launcher completed successfully!
echo Both UI5 and 3D applications should now be open in your browser.
echo.
timeout /t 3 /nobreak >nul