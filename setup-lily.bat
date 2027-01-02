@echo off
setlocal EnableExtensions
title Lily Desktop - one-time setup
cd /d "%~dp0"

echo ============================================================================
echo  Lily Desktop - one-time setup
echo ============================================================================
echo.
echo  This guided script does the one-time setup on this PC:
echo    1. Checks Node.js and Ollama (offers the winget install command if missing)
echo    2. Installs Lily's Node dependencies (npm install)
echo    3. Builds her persona model (ollama create lily-qwen35 - first time downloads it)
echo       and creates your private phone pairing token (tunnel\pairing-token.txt)
echo    4. Installs the Python pieces: CPU voice (PocketTTS), speech-to-text
echo       (faster-whisper + base.en model download), optional GPU voice (Chatterbox)
echo    5. Runs Lily's 97-check security self-test (npm test)
echo    6. Optional phone mode: makes the HTTPS certificate + Private-profile
echo       firewall rule for Lily Pocket (port 3443)
echo.
echo  Honest notes before you start:
echo    - You do NOT need to run this as Administrator. Windows asks (UAC) only
echo      for the optional firewall rule, and only if you choose phone mode.
echo    - Some antivirus tools (e.g. Norton) may flag the launcher .ps1 files or
echo      backend-err.log, because they start background programs and log to a
echo      file. That is a known false positive for this project. Only if you
echo      trust where you got this folder, add a scan exclusion for it.
echo    - Norton has been known to quarantine scripts\setup-stt.ps1 (speech-to-text)
echo      or scripts\setup-chatterbox.ps1 (optional GPU voice) as a false positive - they
echo      download Python packages/model files, which looks like "downloading an installer".
echo      If Norton blocks one: open Norton -^> Security -^> Quarantine, restore that file
echo      (or allow that one file), then run setup-lily.bat again. Skipping it is safe:
echo      text chat and CPU voice still work without speech-to-text. Never disable your
echo      antivirus globally and only restore files if you trust where this folder came from.
echo    - Lily is fully offline after setup. Downloads happen only for npm
echo      packages, the Ollama base model, and the Python packages + models
echo      this script installs (speech-to-text ~140 MB, GPU voice several GB).
echo    - NEVER share tunnel\tls (TLS key), tunnel\wireguard (tunnel keys), or the token.
echo.
pause

rem ---------------------------------------------------------------------------
rem  1. Node.js
rem ---------------------------------------------------------------------------
echo.
echo === [1/6] Checking Node.js ===
where node >nul 2>nul
if errorlevel 1 goto :no_node
set "NODE_VER="
for /f "delims=" %%v in ('node --version 2^>nul') do set "NODE_VER=%%v"
echo [ok] Node.js %NODE_VER% found.
goto :check_ollama

:no_node
echo [!!] Node.js is not installed, or it is not on PATH.
echo      Option A: install "Node.js LTS" from https://nodejs.org
echo      Option B: use winget (run this from a normal terminal):
echo                winget install --id OpenJS.NodeJS.LTS -e
echo      Then close this window and double-click setup-lily.bat again.
pause
exit /b 1

rem ---------------------------------------------------------------------------
rem  2. Ollama
rem ---------------------------------------------------------------------------
:check_ollama
echo.
echo === [2/6] Checking Ollama ===
where ollama >nul 2>nul
if errorlevel 1 goto :no_ollama
ollama list >nul 2>nul
if errorlevel 1 goto :ollama_not_running
echo [ok] Ollama is installed and running.
goto :npm_install

:no_ollama
echo [!!] Ollama is not installed, or it is not on PATH.
echo      Install "Ollama" from https://ollama.com/download
echo      or use winget:  winget install --id Ollama.Ollama -e
echo      Start Ollama once from the Start menu, then double-click setup-lily.bat again.
pause
exit /b 1

:ollama_not_running
echo [!!] Ollama is installed but not answering.
echo      Open Ollama from the Start menu and wait for its icon in the system tray,
echo      then double-click setup-lily.bat again.
pause
exit /b 1

rem ---------------------------------------------------------------------------
rem  3. npm install + persona model
rem ---------------------------------------------------------------------------
:npm_install
echo.
echo === [3/6] Installing Lily's Node dependencies ===
call npm install --no-fund --no-audit
if errorlevel 1 goto :npm_failed
echo [ok] npm install finished.

echo.
echo [..] Checking for the persona model "lily-qwen35" ...
ollama list 2>nul | findstr /I /C:"lily-qwen35" >nul
if not errorlevel 1 goto :model_ok
echo [..] Building "lily-qwen35" from Modelfile.lily-qwen35.
echo      The first time, Ollama downloads the ~3 GB base model - this can take a while.
ollama create lily-qwen35 -f "Modelfile.lily-qwen35"
if errorlevel 1 goto :model_failed
echo [ok] Persona model built.
goto :token_create

:model_ok
echo [ok] Persona model "lily-qwen35" is already built.
goto :token_create

:npm_failed
echo [!!] npm install failed. Check your internet connection and run setup-lily.bat again.
pause
exit /b 1

:model_failed
echo [!!] Could not build the persona model. Is Ollama running? Run setup-lily.bat again.
pause
exit /b 1

:token_create
echo.
echo [..] Checking your private phone pairing token (tunnel\pairing-token.txt)...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\ensure-pairing-token.ps1"
if errorlevel 1 echo [!!] Could not create the pairing token - phone mode needs it. See the message above.

rem ---------------------------------------------------------------------------
rem  4. Python pieces: CPU voice, speech-to-text, optional GPU voice
rem ---------------------------------------------------------------------------
:python_features
echo.
echo === [4/6] Voice + speech-to-text (Python) ===
python --version >nul 2>nul
if errorlevel 1 goto :no_python
echo [ok] Python found.

echo.
echo [..] Installing the CPU voice packages (sherpa-onnx, numpy)...
python -m pip install sherpa-onnx numpy
if errorlevel 1 echo [!!] CPU voice packages did not install. Lily still runs - she falls back to text. You can re-run setup-lily.bat later.
if not errorlevel 1 echo [ok] CPU voice packages ready.

echo.
echo [..] Setting up speech-to-text (faster-whisper + Whisper base.en model, ~140 MB)...
if not exist "scripts\setup-stt.ps1" goto :stt_missing
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\setup-stt.ps1"
if errorlevel 1 echo [!!] Speech-to-text setup did not finish (if Norton quarantined setup-stt.ps1, restore/allow that file in Norton Quarantine, then re-run setup-lily.bat). Text chat and CPU voice still work without it.
if not errorlevel 1 echo [ok] Speech-to-text ready.
goto :stt_done
:stt_missing
echo [!!] scripts\setup-stt.ps1 is missing - your antivirus (Norton sometimes flags it as a false positive) may have quarantined it.
echo      Text chat and the rest of Lily still work. To enable speech-to-text later: restore/allow setup-stt.ps1 in Norton, then re-run setup-lily.bat.
:stt_done

echo.
echo  Optional GPU voice (Chatterbox Turbo): richer cloned voice, needs an NVIDIA
echo  GPU and downloads several GB once (PyTorch CUDA + model packages). It skips
echo  quickly if already installed. Choose N to keep the CPU voice only.
choice /C YN /M "Install the optional GPU voice engine (Chatterbox Turbo) now"
if errorlevel 2 goto :selftest
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\setup-chatterbox.ps1"
if errorlevel 1 echo [!!] GPU voice setup did not finish. Lily still speaks with the CPU voice (PocketTTS).
if not errorlevel 1 echo [ok] GPU voice engine ready.
goto :selftest

:no_python
echo [--] Python was not found. The voice and speech-to-text features need Python 3.
choice /C YN /M "Install Python 3.12 with winget now (then run setup-lily.bat again)"
if errorlevel 2 goto :python_missing_help
winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto :python_missing_help
echo.
echo [ok] Python 3.12 installed. Close this window and run setup-lily.bat again so the
echo      voice and speech-to-text steps can finish. (Lily still chats without them.)
goto :selftest

:python_missing_help
echo.
echo [--] Skipping voice and speech-to-text for now. To enable them later, install
echo      Python 3 from https://www.python.org (tick "Add python.exe to PATH") and
echo      run setup-lily.bat again. Lily still runs and chats without Python.

rem ---------------------------------------------------------------------------
rem  5. Security self-test
rem ---------------------------------------------------------------------------
:selftest
echo.
echo === [5/6] Security self-test (97 checks, disposable test backend) ===
echo      This never touches your real data or logs.
choice /C YN /M "Run the 97-check security self-test now (about 1-2 minutes)"
if errorlevel 2 goto :phone_optional
call npm test
if errorlevel 1 goto :selftest_failed
echo [ok] Security self-test passed.
goto :phone_optional

:selftest_failed
echo [!!] The security self-test did not pass. Read the red lines above before continuing.
pause

rem ---------------------------------------------------------------------------
rem  6. Optional phone mode: HTTPS certificate + Private firewall rule
rem ---------------------------------------------------------------------------
:phone_optional
echo.
echo === [6/6] Optional: Lily Pocket (phone) ===
echo  Phone mode opens an HTTPS door on port 3443 for your phone - encrypted with
echo  a certificate only your phone trusts (decision D19). It works over a
echo  WireGuard tunnel (preferred) or your home Wi-Fi. It needs:
echo    - a certificate in tunnel\tls (this step makes one for this PC)
echo    - a Private-profile firewall rule for TCP 3443 (Windows asks UAC)
echo  Skip this if you only want Lily on the PC. You can run setup-lily.bat again.
choice /C YN /M "Set up the HTTPS certificate and firewall rule for the phone app now"
if errorlevel 2 goto :done

echo.
if exist "tunnel\tls\lily-server.pfx" if exist "tunnel\tls\passphrase.txt" goto :cert_exists
echo [..] Generating this PC's self-signed certificate (10 years, names your LAN IP and the WireGuard IP)...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\generate-tls-cert.ps1"
if errorlevel 1 echo [!!] Certificate generation failed - see the message above.
goto :firewall

:cert_exists
echo [ok] Certificate already exists in tunnel\tls - keeping it.
echo      Re-run with -Force only if your PC's LAN IP changed or the cert expired:
echo      powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\generate-tls-cert.ps1" -Force

:firewall
echo.
echo [..] Checking the Private-profile firewall rule for TCP 3443...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\add-firewall-rule.ps1"
if errorlevel 1 echo [!!] Firewall rule was not added - phone mode will not be reachable until it is.

echo.
echo Phone checklist:
echo   1. Your pairing token is in tunnel\pairing-token.txt (created in step 3; kept
echo      if it already exists). Treat it like a house key - never share it.
echo   2. Install Lily Pocket on the phone (the APK from the GitHub Releases page, or
echo      build it yourself: in lily-pocket run  gradle :app:assembleDebug  with
echo      Gradle 8.x + JDK 17+). No personal token or certificate is inside the APK.
echo   3. Open Lily Pocket and pair: enter this PC's home-Wi-Fi IP (LAN IP), the pairing
echo      token from tunnel\pairing-token.txt, and pick the public certificate file
echo      tunnel\tls\lily-cert.pem (copy it to the phone first). Tap Connect.
echo   4. If the LAN IP changes later, re-run generate-tls-cert.ps1 -Force and pick the
echo      new certificate in Lily Pocket (menu -^> Connection -^> Pairing...).
echo   5. Start phone mode with "Start Lily Phone.bat" (scripts\start-lily-phone.ps1).
echo      Light on the phone: green = WireGuard tunnel + HTTPS, yellow = home Wi-Fi + HTTPS.
echo   6. Optional green-light tunnel (works on cellular too): run wireguard-setup.bat
echo      and scan its QR codes with the WireGuard phone app (guide: WIREGUARD-SETUP.md
echo      in the lily-pocket folder).

rem ---------------------------------------------------------------------------
rem  Done
rem ---------------------------------------------------------------------------
:done
echo.
echo ============================================================================
echo  Setup finished.
echo ============================================================================
echo  Start Lily on the PC : double-click "Start Lily.bat" (runs scripts\start-lily.ps1)
echo  Start phone mode     : double-click "Start Lily Phone.bat" (runs scripts\start-lily-phone.ps1)
echo  WireGuard tunnel     : wireguard-setup.bat (QR codes + PC tunnel; guide in lily-pocket)
echo  Read more            : README.md, INSTALL.md, docs\usage-guide.md
echo  Security details     : lily-pocket\SECURITY-REVIEW.md + SECURITY-DECISIONS.md
echo  Re-run the self-test : npm test   (or  npm run test:security:quick  for a fast pass)
echo.
echo  Reminder: do not publish tunnel\, data\, or your live pairing token.
echo ============================================================================
pause
exit /b 0
