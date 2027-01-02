# ============================================================================
#  start-lily.ps1 - one-command launch for Lily Desktop
# ============================================================================
#  What it does, in order:
#    1. Checks Ollama is reachable (warns only - never blocks).
#    2. Checks whether the backend is already running on port 3001.
#       - If yes: skips it (no duplicate instances - duplicates were the
#         VRAM-starvation bug where Chatterbox went silent).
#       - If no: kills stray Lily Python workers (orphans left behind when a
#         backend window was closed without Ctrl+C), then opens a new cmd
#         window running "node server.js" and waits until /api/health
#         responds (max ~60s) before launching the app.
#    3. Launches Lily via Lily.lnk (same as double-clicking it) - or skips
#       with a note if an instance is already running.
#
#  How to run it:
#    double-click "Start Lily.bat" in the project folder (it runs this script), or:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\start-lily.ps1"
#    (The local "Start Lily.lnk" shortcut does the same when present.)
#
#  When you're done, quit in this order (details: docs/usage-guide.md):
#    Quit Lily (right-click her) -> Ctrl+C in the backend window and WAIT
#    for the prompt to come back -> then close the window.
# ============================================================================

# This script lives in scripts\ - the project root is one folder up.
$root = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $root 'backend'
$healthUrl = 'http://127.0.0.1:3001/api/health'

# --- 0. Preflight: Node + backend files (clear message on a fresh PC) --------
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[!!] Node.js is not installed or not on PATH.' -ForegroundColor Red
  Write-Host '     Run setup-lily.bat once first (it installs the Node.js pieces and Lily''s app files).' -ForegroundColor Yellow
  exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $backendDir 'server.js'))) {
  Write-Host ('[!!] Missing backend\server.js in this folder: ' + $root) -ForegroundColor Red
  Write-Host '     Re-download/extract the full Lily Desktop ZIP (keep the backend folder beside the .bat files).' -ForegroundColor Yellow
  exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules'))) {
  Write-Host '[!!] node_modules is missing - run setup-lily.bat once (or npm install) before starting Lily.' -ForegroundColor Red
  Write-Host '     setup-lily.bat installs the Node dependencies and Lily''s app files.' -ForegroundColor Yellow
  exit 1
}

function Test-BackendUp {
  try { Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true }
  catch { return $false }
}

Write-Host '=== Lily Desktop launcher ===' -ForegroundColor Cyan

# --- 1. Ollama (warn only, never blocks) ------------------------------------
$ollamaUp = $false
try { ollama list *> $null; if ($LASTEXITCODE -eq 0) { $ollamaUp = $true } } catch { }
if ($ollamaUp) { Write-Host '[ok] Ollama is running.' -ForegroundColor Green }
else { Write-Host '[!!] Ollama is not reachable - chat will not work until you start it (ollama serve).' -ForegroundColor Yellow }

# --- 2. Backend --------------------------------------------------------------
if (Test-BackendUp) {
  Write-Host '[ok] Backend already running on port 3001 - skipping launch (no duplicates).' -ForegroundColor Green
} else {
  # Backend is down => any Lily python workers still alive are orphans.
  $strays = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.CommandLine -match 'lily-desktop' -and $_.CommandLine -match 'tts_|stt_' }
  foreach ($w in $strays) {
    Stop-Process -Id $w.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "[clean] Killed orphaned worker PID $($w.ProcessId)." -ForegroundColor Yellow
  }
  Write-Host '[..] Starting backend in a new window (keep that window open while using Lily)...' -ForegroundColor Cyan
  Start-Process cmd.exe -ArgumentList '/k', 'node server.js' -WorkingDirectory $backendDir
  $ready = $false
  for ($i = 1; $i -le 60; $i++) {
    Start-Sleep -Seconds 1
    if (Test-BackendUp) { $ready = $true; break }
  }
  if ($ready) { Write-Host '[ok] Backend is ready.' -ForegroundColor Green }
  else {
    Write-Host '[!!] Backend did not answer within 60s - check the backend window.' -ForegroundColor Yellow
    $log = Join-Path $backendDir 'backend-err.log'
    if (Test-Path -LiteralPath $log) {
      $tail = Get-Content -LiteralPath $log -Tail 4 -ErrorAction SilentlyContinue
      foreach ($line in $tail) { Write-Host "     $line" -ForegroundColor DarkYellow }
    }
    Write-Host '     Fix the error above and run Start Lily.bat again (or run setup-lily.bat once).' -ForegroundColor Yellow
    exit 1
  }
}

# --- 3. Lily app -------------------------------------------------------------
# Launch the Electron app the same way `npm start` does, but verify it really
# started and fall back to `npm start` if not. On a fresh PC a bare
# Start-Process of electron.exe with a relative '.' argument could silently do
# nothing (antivirus / launcher quirks), which left the backend running with no
# avatar window and tricked a new user into opening a terminal for `npm start`.
#   1. start node_modules\electron\dist\electron.exe with the ABSOLUTE project
#      folder as the app path (no dependency on the caller's current folder),
#   2. wait a few seconds and check that an Electron process from THIS folder
#      is actually alive,
#   3. if not, fall back to `npm start` (package.json "start": "electron ."),
#   4. if that still produces nothing, print a clear message and exit 1 so
#      Start Lily.bat pauses instead of pretending everything worked.
$electronRoot = Join-Path $root 'node_modules'
$electronExe = Join-Path $electronRoot 'electron\dist\electron.exe'

function Get-LilyElectron {
  Get-Process electron -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($electronRoot, [System.StringComparison]::OrdinalIgnoreCase) }
}

if (Get-LilyElectron) {
  Write-Host '[ok] Lily is already running - skipping app launch.' -ForegroundColor Green
} else {
  $started = $false
  if (Test-Path -LiteralPath $electronExe) {
    Write-Host '[..] Opening Lily (Electron)...' -ForegroundColor Cyan
    try {
      Start-Process -FilePath $electronExe -ArgumentList @("`"$root`"") -WorkingDirectory $root
    } catch {
      Write-Host ('[!!] Direct Electron launch failed: ' + $_.Exception.Message) -ForegroundColor Yellow
    }
    for ($i = 1; $i -le 8; $i++) {
      Start-Sleep -Milliseconds 500
      if (Get-LilyElectron) { $started = $true; break }
    }
  } else {
    Write-Host '[!!] node_modules\electron is missing - run setup-lily.bat (or npm install) once.' -ForegroundColor Yellow
  }
  if (-not $started) {
    # Fallback: the exact thing `npm start` runs.
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if ($npm) {
      Write-Host '[..] Direct launch did not catch - starting the app with "npm start"...' -ForegroundColor Cyan
      try {
        Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm start' -WorkingDirectory $root -WindowStyle Minimized
      } catch {
        Write-Host ('[!!] Could not run npm start: ' + $_.Exception.Message) -ForegroundColor Yellow
      }
      for ($i = 1; $i -le 24; $i++) {
        Start-Sleep -Milliseconds 500
        if (Get-LilyElectron) { $started = $true; break }
      }
    }
  }
  if ($started) {
    Write-Host '[ok] Lily launched.' -ForegroundColor Green
  } else {
    Write-Host '[!!] Lily backend is running, but the app window did not start.' -ForegroundColor Red
    Write-Host '     Try once by hand from this folder:  npm start' -ForegroundColor Yellow
    Write-Host '     If nothing opens: run setup-lily.bat again (installs the Electron app files) and check' -ForegroundColor Yellow
    Write-Host '     that your antivirus did not quarantine node_modules\electron.' -ForegroundColor Yellow
    exit 1
  }
}

Write-Host '=== Done. Quit order: Quit Lily -> Ctrl+C in the backend window (wait for the prompt) -> close window ===' -ForegroundColor Cyan