@echo off
cd /d "%~dp0server"
echo Installing Windows service 'DigitalTwinWarehouse'...
npm run -s svc:install
pause
