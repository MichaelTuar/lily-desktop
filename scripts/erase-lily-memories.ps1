# ============================================================================
#  erase-lily-memories.ps1 - wipe memories for ONE friend, or ALL of them
# ============================================================================
#  Since the cast update every friend is a contact with their own folder:
#    data/characters/<id>/  chat-history.jsonl, memory.json, diary.md,
#                           spontaneous.json, study.json   <- memories
#    data/custom-characters/<id>/character.json             <- user-added friend
#
#  What it deletes (for the chosen friend(s), and ONLY these):
#    - data/characters/<id>/chat-history.jsonl   (saved conversation transcripts)
#    - data/characters/<id>/memory.json          (durable facts they remember about you)
#    - data/characters/<id>/diary.md             (their diary)
#    - data/characters/<id>/spontaneous.json     (musings / follow-up state)
#    - data/characters/<id>/study.json           (focus-mode history)
#    - data/characters/<id>/trash/               (archived old threads, if any)
#    - old single files in data/ (memory.json, chat-history.jsonl) when present
#    - data/session.log + backend.out.log + backend.err.log (conversation fragments)
#
#  What it NEVER touches:
#    - data/settings.json        (desk arrangement, active friend, window positions)
#    - data/characters/<id>/persona.json (your add-on box for that friend)
#    - voices/, assets/, models/, backend code, scripts, docs
#    - custom friends themselves (their avatar, voice and character.json stay)
#
#  If Lily is running she is stopped first (a live session would immediately
#  start rewriting her files, defeating the wipe).
#
#  How to run: double-click "Erase Lily's Memories.bat" in the project folder, or:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\erase-lily-memories.ps1"
#  Then type a friend's name (lily, noah, violet, iris, ren, oren, assistant, or a
#  custom friend's name), or type ALL to erase every friend's memories.
#
#  Script parameters (used by the automated tests; interactive use needs none):
#    -Who <name|all>  -Yes (skip the YES confirm)  -DataDir <path> (test data folder)
# ============================================================================
param(
  [string]$Who = '',
  [switch]$Yes,
  [string]$DataDir = ''
)

$isTest = [bool]$DataDir
if ($isTest) {
  $dataDir = $DataDir
  $scriptDir = $PSScriptRoot
} else {
  # This script lives in scripts\ - the project root is one folder up.
  $root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { 'E:\Projects\lily-desktop' }
  $dataDir = Join-Path $root 'data'
  $scriptDir = $PSScriptRoot
}

$BUILTIN = @(
  @{ id = 'lily'; name = 'Lily' },
  @{ id = 'noah'; name = 'Noah' },
  @{ id = 'violet'; name = 'Violet' },
  @{ id = 'iris'; name = 'Iris' },
  @{ id = 'ren'; name = 'Ren' },
  @{ id = 'oren'; name = 'Oren' },
  @{ id = 'assistant'; name = 'The Assistant' }
)
$MEMORY_FILES = @('chat-history.jsonl', 'memory.json', 'diary.md', 'spontaneous.json', 'study.json')
$LOG_FILES = @('session.log', 'backend.out.log', 'backend.err.log')
$LEGACY_FILES = @('chat-history.jsonl', 'memory.json', 'diary.md', 'spontaneous.json', 'study.json')

# ---- discover everyone: built-in cast + custom friends ----------------------
$friends = @()
foreach ($b in $BUILTIN) { $friends += [pscustomobject]@{ id = $b.id; name = $b.name; custom = $false } }
$customDir = Join-Path $dataDir 'custom-characters'
if (Test-Path $customDir) {
  Get-ChildItem -LiteralPath $customDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $rec = Join-Path $_.FullName 'character.json'
    $nm = $_.Name
    if (Test-Path $rec) {
      try { $j = Get-Content -LiteralPath $rec -Raw -Encoding UTF8 | ConvertFrom-Json; if ($j.name) { $nm = [string]$j.name } } catch { }
    }
    $friends += [pscustomobject]@{ id = $_.Name.ToLower(); name = $nm; custom = $true }
  }
}

function Show-Friends {
  Write-Host 'Friends you can erase memories for:' -ForegroundColor Cyan
  foreach ($f in $friends) {
    $tag = if ($f.custom) { ' (custom)' } else { '' }
    Write-Host ("  - {0}{1}" -f $f.id, $tag)
  }
  Write-Host ""
}

function Resolve-Friend([string]$inputText) {
  $t = $inputText.Trim().ToLower()
  if (-not $t) { return $null }
  if ($t -eq 'the assistant' -or $t -eq 'assistant') { return ($friends | Where-Object { $_.id -eq 'assistant' } | Select-Object -First 1) }
  foreach ($f in $friends) {
    if ($f.id -eq $t -or ($f.name.ToLower() -eq $t)) { return $f }
  }
  return $null
}

# ---- who? ---------------------------------------------------------------------
Write-Host ""
Write-Host "=== Erase memories ===" -ForegroundColor Yellow
Show-Friends
$whoRaw = $Who
if (-not $whoRaw) {
  $whoRaw = Read-Host "Who? Type a friend's name (e.g. lily), or ALL for everyone"
}
if (-not $whoRaw -or -not $whoRaw.Trim()) {
  Write-Host 'Cancelled - nobody was erased.' -ForegroundColor Green
  if (-not $isTest) { Read-Host 'Press Enter to close' | Out-Null }
  exit 0
}
$whoT = $whoRaw.Trim().ToLower()
$eraseAll = ($whoT -eq 'all')

$targets = @()
if ($eraseAll) {
  foreach ($f in $friends) { $targets += $f }
} else {
  $hit = Resolve-Friend $whoRaw
  if (-not $hit) {
    Write-Host ("[!!] Unknown friend '" + $whoRaw.Trim() + "'. Nothing was erased.") -ForegroundColor Red
    Write-Host '     Type one of the names above, or ALL.' -ForegroundColor Yellow
    if (-not $isTest) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
  }
  $targets += $hit
}

# Build the exact list of files for the chosen friend(s).
$filesToDelete = @()
foreach ($f in $targets) {
  $dir = Join-Path (Join-Path $dataDir 'characters') $f.id
  foreach ($fn in $MEMORY_FILES) {
    $p = Join-Path $dir $fn
    if (Test-Path -LiteralPath $p) { $filesToDelete += $p }
  }
  $trash = Join-Path $dir 'trash'
  if (Test-Path -LiteralPath $trash) { $filesToDelete += $trash }
}
# Legacy single files (pre-cast layout) belong to Lily (or everybody).
if ($eraseAll -or ($targets | Where-Object { $_.id -eq 'lily' })) {
  foreach ($fn in $LEGACY_FILES) {
    $p = Join-Path $dataDir $fn
    if (Test-Path -LiteralPath $p) { $filesToDelete += $p }
  }
}
# Log residue: can contain conversation fragments (message previews, attachment names).
foreach ($fn in $LOG_FILES) {
  $p = Join-Path $dataDir $fn
  if (Test-Path -LiteralPath $p) { $filesToDelete += $p }
}

# ---- confirm ------------------------------------------------------------------
Write-Host ""
if ($eraseAll) {
  Write-Host 'About to erase memories for EVERY friend:' -ForegroundColor Yellow
  Write-Host ('  ' + (($targets | ForEach-Object { $_.name }) -join ', '))
} else {
  Write-Host ('About to erase memories for: ' + $targets[0].name) -ForegroundColor Yellow
}
Write-Host 'This deletes their chat transcripts, remembered facts, diary, musings and focus history.'
Write-Host 'Settings, add-ons (your prompt box), voices, avatars and custom friends are NOT touched.'
if (-not $isTest) { Write-Host 'If Lily is running, she will be stopped first.' -ForegroundColor Yellow }
Write-Host ""
if (-not $Yes) {
  $answer = Read-Host 'Type YES (all caps) to erase, anything else to cancel'
  if ($answer.Trim() -cne 'YES') {
    Write-Host 'Cancelled - memories kept.' -ForegroundColor Green
    if (-not $isTest) { Read-Host 'Press Enter to close' | Out-Null }
    exit 0
  }
}

# Stop Lily first so a live session can't rewrite the files mid-wipe (skipped in test mode).
if (-not $isTest) {
  $stop = Join-Path $PSScriptRoot 'stop-lily.ps1'
  if (Test-Path $stop) { & $stop } else { Write-Host '[!!] stop-lily.ps1 not found - stop Lily manually if she is running.' -ForegroundColor Yellow }
}

$deleted = @()
foreach ($f in $filesToDelete) {
  if (Test-Path -LiteralPath $f) {
    try {
      $size = 0
      $item = Get-Item -LiteralPath $f -ErrorAction SilentlyContinue
      if ($item -and -not $item.PSIsContainer) { $size = $item.Length } else {
        $size = (Get-ChildItem -LiteralPath $f -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
      }
      Remove-Item -LiteralPath $f -Recurse -Force -ErrorAction SilentlyContinue
      if (-not (Test-Path -LiteralPath $f)) { $deleted += ('{0} ({1} bytes)' -f $f, [int]$size) }
    } catch { }
  }
}

Write-Host ""
if ($deleted.Count) {
  Write-Host 'Erased:' -ForegroundColor Green
  foreach ($d in $deleted) { Write-Host ('  - ' + $d) -ForegroundColor Green }
  Write-Host ""
  if ($eraseAll) { Write-Host 'Everyone wakes up as a stranger.' -ForegroundColor Cyan }
  else { Write-Host ($targets[0].name + ' wakes up as a stranger - the other friends keep their memories.') -ForegroundColor Cyan }
} else {
  Write-Host 'Nothing to erase - those memory files were already absent or empty.' -ForegroundColor Green
}
if (-not $isTest) { Read-Host 'Press Enter to close' | Out-Null }
exit 0
