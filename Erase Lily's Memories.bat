@echo off
setlocal
title Lily Desktop - Erase Lily's Memories
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0erase-lily-memories.ps1" %*
if errorlevel 1 (
  echo.
  echo [!!] Erase did not finish cleanly. Read the message above.
  pause
)
endlocal
