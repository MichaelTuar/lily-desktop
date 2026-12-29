# ============================================================================
#  erase-lily-memories.ps1 - wipe Lily's mind, keep everything else
# ============================================================================
#  What it deletes (and ONLY these):
#    - data/memory.json         (the durable facts she's collected about you)
#    - data/chat-history.jsonl  (the saved conversation transcripts)
#    - data/session.log         (app debug log - can name your attachments)
#    - data/backend.out.log     (old backend console dumps - they contain
#    - data/backend.err.log      truncated message previews, i.e. fragments
#                                of past conversations)
#
#  What it NEVER touches:
#    - data/settings.json       (your desk arrangement: position, size, mode)
#    - voices/                  (your voice clips)
#    - models/, assets/, backend code, scripts, docs
#
#  If Lily is running she is stopped first (a live session would immediately
#  start rewriting her files, defeating the wipe). After the wipe, the next
#  launch is a genuine first meeting: no memories, no transcript, clean slate.
#
#  How to run: double-click "Erase Lily's Memories.bat" in the project folder, or:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\erase-lily-memories.ps1"
# ============================================================================

# This script lives in scripts\ - the project root is one folder up.
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { 'E:\Projects\lily-desktop' }
$dataDir = Join-Path $root 'data'
$memoryFile = Join-Path $dataDir 'memory.json'
$historyFile = Join-Path $dataDir 'chat-history.jsonl'
# Log residue: these files can contain conversation fragments (message
# previews, attachment names), so a privacy wipe has to sweep them too.
$targets = @($memoryFile, $historyFile)
$targets += @('session.log', 'backend.out.log', 'backend.err.log') | ForEach-Object { Join-Path $dataDir $_ }

Write-Host ''
Write-Host '=== Erase Lily''s memories ===' -ForegroundColor Yellow
Write-Host 'This permanently deletes:' -ForegroundColor Yellow
Write-Host '  - data/memory.json         (everything she remembers about you)'
Write-Host '  - data/chat-history.jsonl  (the saved conversation transcripts)'
Write-Host '  - data/session.log + old backend logs (conversation fragments)'
Write-Host 'Settings, voice clips, models and code are NOT touched.'
Write-Host 'If Lily is running, she will be stopped first.' -ForegroundColor Yellow
Write-Host ''
$answer = Read-Host 'Type YES (all caps) to erase, anything else to cancel'
if ($answer.Trim() -cne 'YES') {
  Write-Host 'Cancelled - Lily keeps her memories.' -ForegroundColor Green
  Read-Host 'Press Enter to close' | Out-Null
  exit 0
}

# Stop Lily first so a live session can't rewrite the files mid-wipe.
$stop = Join-Path $PSScriptRoot 'stop-lily.ps1'
if (Test-Path $stop) {
  & $stop
} else {
  Write-Host '[!!] stop-lily.ps1 not found - stop Lily manually if she is running.' -ForegroundColor Yellow
}

$deleted = @()
foreach ($f in $targets) {
  if (Test-Path $f) {
    $size = (Get-Item $f).Length
    Remove-Item $f -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $f)) { $deleted += ('{0} ({1} bytes)' -f $f, $size) }
  }
}

Write-Host ''
if ($deleted.Count) {
  Write-Host 'Erased:' -ForegroundColor Green
  foreach ($d in $deleted) { Write-Host ('  - ' + $d) -ForegroundColor Green }
} else {
  Write-Host 'Nothing to erase - her memory files were already absent or empty.' -ForegroundColor Green
}
Write-Host ''
Write-Host 'Lily will wake up as a stranger.' -ForegroundColor Cyan
Write-Host 'The next time you say "hi, nice to meet you" - she will mean it.' -ForegroundColor Cyan
Read-Host 'Press Enter to close' | Out-Null