@echo off
setlocal
title Lily Desktop - Stop
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-lily.ps1" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [!!] Lily did not shut down cleanly. Read the message above.
  pause
)
exit /b %RC%
