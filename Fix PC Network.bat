@echo off
setlocal
title Lily - Fix PC Network
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\fix-pc-network.ps1"
echo.
pause
endlocal
