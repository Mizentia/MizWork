@echo off
setlocal
chcp 65001 >nul
color 0F
title MizWork - Visual Workflow ^& Project Diagram Studio

cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    cls
    echo.
    echo   [ERROR] Node.js was not found in your system PATH.
    echo   Please install Node.js LTS from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

set "LOCAL_IP="
set "NET_IFACE="
set "APP_PORT=5173"

for /f "usebackq tokens=1,* delims==" %%a in (`node -e "const os=require('os'),net=require('net');const vkw=['virtual','vethernet','wsl','hyper-v','docker','vmware','virtualbox','loopback'];const c=[];for(const[n,l]of Object.entries(os.networkInterfaces())){for(const i of(l?l:[])){if(i.family==='IPv4'&&i.internal===false&&i.address.startsWith('169.254.')===false){const low=n.toLowerCase();const v=vkw.some(k=>low.includes(k))?1:0;const p=i.address.startsWith('192.168.')?0:i.address.startsWith('10.')?1:2;c.push({ip:i.address,n,s:v*10+p});}}}c.sort((a,b)=>a.s-b.s);const ip=c[0]?c[0].ip:'';const iface=c[0]?c[0].n:'';function t(p){const s=net.createServer();s.once('error',()=>t(p+1));s.once('listening',()=>s.close(()=>{console.log('LOCAL_IP='+ip);console.log('NET_IFACE='+iface);console.log('APP_PORT='+p);}));s.listen(p,'0.0.0.0');}t(5173);"`) do (
    set "%%a=%%b"
)

setlocal enabledelayedexpansion

if "!LOCAL_IP!"=="" (
    set "TARGET_URL=http://localhost:!APP_PORT!"
    set "NETWORK_DISPLAY=Unavailable (using Localhost)"
    set "ADAPTER_DISPLAY=Local Loopback"
) else (
    set "TARGET_URL=http://!LOCAL_IP!:!APP_PORT!"
    set "NETWORK_DISPLAY=http://!LOCAL_IP!:!APP_PORT!"
    if "!NET_IFACE!"=="" (
        set "ADAPTER_DISPLAY=Active LAN / Wi-Fi"
    ) else (
        set "ADAPTER_DISPLAY=!NET_IFACE!"
    )
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"

cls
echo.
echo   ╔══════════════════════════════════════════════════════════════════╗
echo   ║              MIZWORK  ·  WORKFLOW DIAGRAM STUDIO                 ║
echo   ║        Visual Flowcharts · Smart Routing · Kanban Board          ║
echo   ╚══════════════════════════════════════════════════════════════════╝
echo.
echo   [ PROJECT ^& ENVIRONMENT ]
echo     • Directory       : !CD!
echo     • Node Runtime    : !NODE_VER! (Direct Vite Engine)
echo     • Network Adapter : !ADAPTER_DISPLAY!
echo     • Server Port     : !APP_PORT!
echo.
echo   [ ACCESS URLS ]
echo     • Localhost       : http://localhost:!APP_PORT!
echo     • Local Network   : !NETWORK_DISPLAY!
echo     • Browser Target  : !TARGET_URL!
echo.
echo   [ LAUNCH ^& SHORTCUTS ]
echo     • Startup Mode    : Instant Open (Zero timer — launches on ready)
echo     • Re-open Browser : Press [o] + Enter
echo     • Restart Server  : Press [r] + Enter
echo     • Stop Server     : Press [Ctrl + C]
echo   ────────────────────────────────────────────────────────────────────
echo.

if not exist "node_modules\vite\bin\vite.js" (
    echo   [Setup] Installing dependencies for first launch...
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo   [ERROR] Dependency installation failed.
        pause
        exit /b 1
    )
    echo.
)

echo   [Status] Booting Vite and opening browser on !TARGET_URL! ...
echo.

node "%~dp0node_modules\vite\bin\vite.js" --host --port !APP_PORT! --open "!TARGET_URL!" --no-clearScreen

if errorlevel 1 (
    echo.
    echo   [ERROR] MizWork server exited unexpectedly.
    pause
)
