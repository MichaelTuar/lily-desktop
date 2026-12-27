@echo off
setlocal EnableExtensions
title Lily Desktop - WireGuard tunnel + QR codes
cd /d "%~dp0"

rem ---------------------------------------------------------------------------
rem  Lily Desktop - WireGuard tunnel + QR code helper (front door)
rem  All the work happens in scripts\wireguard-setup.ps1. This .bat just keeps
rem  the window open at the end so you can read the summary.
rem ---------------------------------------------------------------------------
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\wireguard-setup.ps1" %*
set "RC=%ERRORLEVEL%"

echo.
if not "%RC%"=="0" (
  echo [!!] Setup ended with a message above - read it, fix it, and run wireguard-setup.bat again.
  echo      You can safely close this window.
)
pause
exit /b %RC%
