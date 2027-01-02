@echo off
setlocal
title Lily - Fix PC Network
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\fix-pc-network.ps1"
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" echo [!!] Fix PC Network did not finish cleanly. Read the message above.
pause
exit /b %RC%
