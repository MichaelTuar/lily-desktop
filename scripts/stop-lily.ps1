# ============================================================================
#  stop-lily.ps1 - clean shutdown for Lily Desktop
# ============================================================================
#  Stops everything in the right order so nothing is orphaned:
#    1. The Lily app (Electron) - closed directly. The app's own "Quit Lily"
#       menu item runs a save-settings handler that cannot be triggered from
#       outside, so this step is a direct close. Settings are saved
#       continuously during use, so at worst the last few seconds of window
#       nudges do not persist.
#    2. The backend (the node process that owns port 3001) and its cmd window.
#    3. Any leftover Lily Python workers (TTS/STT appliances).
#    4. Ollama's loaded models - frees VRAM immediately instead of waiting
#       ~5 minutes for the keep-alive to expire.
#
#  How to run:
#    double-click "Stop Lily.bat" in the project folder (it runs this script), or:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\stop-lily.ps1"
#
#  Safe to run repeatedly; does nothing when nothing is running. It only
#  touches: electron processes from this project, the port-3001 listener,
#  python workers referencing lily-desktop, and ollama models.
# ============================================================================

# This script lives in scripts\ - the project root is one folder up.
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { 'E:\Projects\lily-desktop' }
$electronRoot = Join-Path $root 'node_modules'

Write-Host '=== Lily Desktop shutdown ===' -ForegroundColor Cyan

# --- 1. The app --------------------------------------------------------------
$app = Get-Process electron -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path.StartsWith($electronRoot) }
if ($app) {
  foreach ($p in $app) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  Write-Host '[ok] Lily app closed.' -ForegroundColor Green
} else {
  Write-Host '[ok] Lily app was not running.' -ForegroundColor Green
}

# --- 2. The backend (owner of port 3001) + its cmd window ---------------------
$backendPid = $null
try {
  $conn = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction Stop |
    Select-Object -First 1
  if ($conn) { $backendPid = $conn.OwningProcess }
} catch { }
if ($backendPid) {
  # start-lily.ps1 starts the backend as `cmd.exe /k node server.js`, so the
  # cmd window is the PARENT of the node process (it stays open with a prompt
  # after node exits unless we close it too). Also catch a cmd child just in case.
  $backendProc = Get-CimInstance Win32_Process -Filter "ProcessId=$backendPid" -ErrorAction SilentlyContinue
  if ($backendProc -and $backendProc.ParentProcessId) {
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($backendProc.ParentProcessId)" -ErrorAction SilentlyContinue
    if ($parent -and $parent.Name -ieq 'cmd.exe' -and $parent.CommandLine -match 'node(\.exe)?\s+server\.js') {
      Stop-Process -Id $parent.ProcessId -Force -ErrorAction SilentlyContinue
    }
  }
  $cmds = Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" |
    Where-Object { $_.ParentProcessId -eq $backendPid }
  foreach ($c in $cmds) { Stop-Process -Id $c.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $backendPid -Force -ErrorAction SilentlyContinue
  Write-Host "[ok] Backend stopped (PID $backendPid) and its window closed." -ForegroundColor Green
} else {
  Write-Host '[ok] Backend was not running.' -ForegroundColor Green
}

# --- 3. Leftover workers -------------------------------------------------------
$strays = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -match 'lily-desktop' -and $_.CommandLine -match 'tts_|stt_' }
if ($strays) {
  foreach ($w in $strays) {
    Stop-Process -Id $w.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "[clean] Killed worker PID $($w.ProcessId)." -ForegroundColor Yellow
  }
} else {
  Write-Host '[ok] No stray workers.' -ForegroundColor Green
}

# --- 4. Free Ollama's VRAM ------------------------------------------------------
try {
  $rows = ollama ps 2>$null | Select-Object -Skip 1
  foreach ($row in $rows) {
    $name = ($row -split '\s{2,}')[0]
    if ($name -match '^.+:') {
      ollama stop $name *> $null
      Write-Host "[ok] Freed VRAM from model: $name" -ForegroundColor Green
    }
  }
} catch { }

# --- Final state ---------------------------------------------------------------
$used = (nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>$null)
if ($used) { Write-Host "[ok] GPU memory in use now: $used MiB." -ForegroundColor Green }
Write-Host '=== All clear. Start again anytime with Start Lily.bat ===' -ForegroundColor Cyan