@echo off
setlocal
cd /d "%~dp0server"
echo Starting backend on http://localhost:3001
node index.js
pause