@echo off
setlocal
cd /d "%~dp0frontend"
if not exist node_modules (
  echo Installing frontend dependencies...
  npm ci || goto :error
)
echo Building frontend...
npm run -s build || goto :error
echo Frontend build completed.
exit /b 0

:error
echo Frontend build failed. See errors above.
exit /b 1
