@echo off
setlocal
title Lily Desktop - Start
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-lily.ps1" %*
if errorlevel 1 (
  echo.
  echo [!!] Lily did not start cleanly. Read the message above.
  pause
)
endlocal
