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
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { 'E:\Projects\lily-desktop' }
$backendDir = Join-Path $root 'backend'
$healthUrl = 'http://127.0.0.1:3001/api/health'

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
  else { Write-Host '[!!] Backend did not answer within 60s - launching the app anyway (voice needs it).' -ForegroundColor Yellow }
}

# --- 3. Lily app -------------------------------------------------------------
$electronRoot = Join-Path $root 'node_modules'
$already = Get-Process electron -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path.StartsWith($electronRoot) }
if ($already) {
  Write-Host '[ok] Lily is already running - skipping app launch.' -ForegroundColor Green
} else {
  $lnk = Join-Path $root 'Lily.lnk'
  if (Test-Path $lnk) { Start-Process $lnk }
  else { Start-Process (Join-Path $root 'node_modules\electron\dist\electron.exe') -WorkingDirectory $root -ArgumentList '.' }
  Write-Host '[ok] Lily launched.' -ForegroundColor Green
}

Write-Host '=== Done. Quit order: Quit Lily -> Ctrl+C in the backend window (wait for the prompt) -> close window ===' -ForegroundColor Cyan