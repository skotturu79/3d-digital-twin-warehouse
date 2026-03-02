@echo off
setlocal
REM Build frontend and start backend serving production build
call "%~dp0build-frontend.cmd" || goto :error
cd /d "%~dp0server"
echo Starting backend on http://localhost:3001
start "backend" node index.js
echo Done. Open http://localhost:3001
exit /b 0

:error
echo start-all failed
exit /b 1
