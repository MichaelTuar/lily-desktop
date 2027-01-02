@echo off
setlocal
title Lily Desktop - Start
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-lily.ps1" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [!!] Lily did not start cleanly. Read the message above.
  pause
)
exit /b %RC%
