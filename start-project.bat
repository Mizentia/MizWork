@echo off
chcp 65001 >nul
title MizWork - Visual Workflow ^& Project Diagram Studio
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo.
    echo   [ERROR] Node.js was not found in your system PATH.
    echo   Please install Node.js LTS from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

node "%~dp0scripts\start-dev.mjs"
if errorlevel 1 (
    echo.
    echo   [ERROR] MizWork server stopped unexpectedly.
    pause
)
