@echo off
setlocal enabledelayedexpansion
title MizWork - Workflow Diagram Studio

cd /d "%~dp0"

:: Detect active local network IPv4 address (ignoring loopback and 169.254.x.x APIPA)
set "LOCAL_IP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } | Sort-Object InterfaceMetric | Select-Object -First 1 -ExpandProperty IPAddress)"`) do (
    set "LOCAL_IP=%%i"
)

if "%LOCAL_IP%"=="" (
    set "TARGET_URL=http://localhost:5173"
) else (
    set "TARGET_URL=http://%LOCAL_IP%:5173"
)

echo ========================================================
echo   Starting MizWork - Workflow Diagram Studio...
echo   Localhost : http://localhost:5173
if not "%LOCAL_IP%"=="" (
echo   Network   : http://%LOCAL_IP%:5173
)
echo   Opening browser at: %TARGET_URL%
echo ========================================================
echo.

:: Wait briefly for Vite dev server to start, then open default browser on the Local Network URL
start "" /b cmd /c "timeout /t 3 /nobreak >nul && start "" "%TARGET_URL%""

:: Start Vite on both localhost and local network
npm run dev -- --host --port 5173

pause
