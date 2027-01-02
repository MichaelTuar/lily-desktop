@echo off
setlocal
title Lily Desktop - Erase Memories
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\erase-lily-memories.ps1" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [!!] Erase did not finish cleanly. Read the message above.
  pause
)
exit /b %RC%
