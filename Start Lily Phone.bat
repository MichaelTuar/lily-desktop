@echo off
setlocal
title Lily Desktop - Start Phone Mode
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-lily-phone.ps1" %*
if errorlevel 1 (
  echo.
  echo [!!] Lily phone mode did not start cleanly. Read the message above.
  pause
)
endlocal
