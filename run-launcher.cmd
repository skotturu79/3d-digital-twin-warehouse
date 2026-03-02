@echo off
setlocal
set ROOT=%~dp0
set EXE=%ROOT%DigitalTwinWarehouseLauncher.exe
set PSFALLBACK=%ROOT%warehouse-launcher.ps1

if not exist "%EXE%" (
  echo [run-launcher] EXE not found. Using PowerShell launcher...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%PSFALLBACK%" -Fast -OpenUI5 -NormalizeForklifts 5
  goto :eof
)

echo [run-launcher] Starting EXE...
start "" "%EXE%"
endlocal