@echo off
setlocal
REM Wrapper to stop and start the full stack
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restart-all.ps1" %*
endlocal
