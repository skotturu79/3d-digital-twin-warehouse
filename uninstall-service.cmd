@echo off
cd /d "%~dp0server"
echo Uninstalling Windows service 'DigitalTwinWarehouse'...
npm run -s svc:uninstall
pause
