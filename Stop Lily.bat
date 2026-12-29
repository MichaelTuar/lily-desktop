@echo off
setlocal
title Lily Desktop - Stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-lily.ps1" %*
if errorlevel 1 (
  echo.
  echo [!!] Lily did not shut down cleanly. Read the message above.
  pause
)
endlocal
