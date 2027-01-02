@echo off
setlocal
title Lily Desktop - Start Phone Mode
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-lily-phone.ps1" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [!!] Lily phone mode did not start cleanly. Read the message above.
  pause
)
exit /b %RC%
