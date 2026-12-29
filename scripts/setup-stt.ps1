# ============================================================================
#  setup-stt.ps1 - local speech-to-text (faster-whisper + base.en model)
# ============================================================================
#  1) Creates tts-env (Python 3.12 preferred, 3.11 next, then whatever
#     `python` is on PATH) from requirements\stt-whisper.txt if the packages
#     are not already importable.
#  2) Downloads the faster-whisper base.en model files (~141 MB total) from
#     Hugging Face into assets\whisper\base.en (gitignored; GitHub rejects the
#     138 MB model.bin, so it is downloaded here instead of committed).
#  Safe to re-run: installed packages and verified model files are kept.
#  Once tts-env exists Lily always uses tts-env\Scripts\python.exe, so
#  installing a newer Python on Windows later never changes what Lily runs.
#    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts/setup-stt.ps1"
# ============================================================================
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venvDir = Join-Path $root 'tts-env'
$py = Join-Path $venvDir 'Scripts\python.exe'
$req = Join-Path $root 'requirements\stt-whisper.txt'
$whisperRoot = Join-Path $root 'assets\whisper'
$whisperDir = Join-Path $whisperRoot 'base.en'

# Windows PowerShell 5.1 turns a native exe's stderr into a TERMINATING error
# when $ErrorActionPreference is 'Stop' and the call redirects output
# (*> / 2>&1). On a fresh PC that fired immediately: the "is it installed?"
# import probe prints a ModuleNotFoundError traceback to stderr before the
# packages exist. Every exe call below goes through Invoke-Native, which
# relaxes the preference for the length of the call and returns the exit code.
function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [string[]]$Arguments = @(),
    [switch]$Quiet
  )
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($Quiet) {
      & $Exe @Arguments *> $null
    } else {
      # Out-Host keeps pip's live output on screen without mixing it into the
      # function's return value. Callers read $LASTEXITCODE right afterwards.
      & $Exe @Arguments | Out-Host
    }
  } finally {
    $ErrorActionPreference = $previous
  }
}

# Create the venv without separate Python version probes (a missing version
# makes `py -3.x` write to stderr, which used to abort the script too). Try
# the known-good interpreters newest-first - pinned torch/cu124 and
# ctranslate2 wheels exist for 3.11/3.12, not always for newer Pythons - then
# fall back to whatever `python` is on PATH.
function New-LilyVenv {
  param([string]$Path, [string[]]$Versions)
  $candidates = @()
  if (Get-Command py -ErrorAction SilentlyContinue) {
    foreach ($v in $Versions) { $candidates += ,@('py', @("-$v")) }
  }
  if (Get-Command python -ErrorAction SilentlyContinue) { $candidates += ,@('python', @()) }
  $newPy = Join-Path $Path 'Scripts\python.exe'
  foreach ($c in $candidates) {
    $exe = $c[0]
    $baseArgs = @($c[1])
    if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host ("[..] Creating the Python environment at " + (Split-Path -Leaf $Path) + " (trying " + $exe + " " + ($baseArgs -join ' ') + ")...")
    Invoke-Native -Exe $exe -Arguments ($baseArgs + @('-m', 'venv', $Path)) -Quiet
    if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $newPy)) { return $true }
  }
  return $false
}

function Test-SttReady {
  param([string]$exe)
  if (-not (Test-Path -LiteralPath $exe)) { return $false }
  Invoke-Native -Exe $exe -Arguments @('-c', 'import faster_whisper, ctranslate2, soundfile, av') -Quiet
  return ($LASTEXITCODE -eq 0)
}

function Test-ModelReady {
  $needed = @(
    @{ Name = 'model.bin'; Min = 100MB },
    @{ Name = 'config.json'; Min = 1000 },
    @{ Name = 'tokenizer.json'; Min = 100000 },
    @{ Name = 'vocabulary.txt'; Min = 100000 }
  )
  foreach ($n in $needed) {
    $f = Join-Path $whisperDir $n.Name
    if (-not (Test-Path -LiteralPath $f)) { return $false }
    $len = (Get-Item -LiteralPath $f).Length
    if ($len -lt $n.Min) { return $false }
  }
  return $true
}

# --- 1) Python environment ---------------------------------------------------
if ((Test-Path -LiteralPath $py) -and -not (Test-SttReady $py)) {
  # Existing venv is missing packages - try installing into it first.
  Write-Host '[..] Installing speech-to-text packages into tts-env (needs internet once)...'
  Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '--upgrade', 'pip') -Quiet
  Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '-r', $req)
} elseif (-not (Test-SttReady $py)) {
  if (-not (New-LilyVenv -Path $venvDir -Versions @('3.12', '3.11'))) {
    Write-Host '[!!] Python 3.12 (or 3.11) was not found, or the environment could not be created.' -ForegroundColor Yellow
    Write-Host '     Install Python from https://www.python.org (tick "Add python.exe to PATH"),' -ForegroundColor Yellow
    Write-Host '     or run:  winget install --id Python.Python.3.12 -e  and accept its prompts,' -ForegroundColor Yellow
    Write-Host '     then run setup-lily.bat again. (Text chat still works without speech-to-text.)' -ForegroundColor Yellow
    exit 1
  }
  Write-Host '[..] Installing speech-to-text packages into tts-env (needs internet once)...'
  Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '--upgrade', 'pip') -Quiet
  Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '-r', $req)
}
if (-not (Test-SttReady $py)) {
  Write-Host '[!!] Speech-to-text package install did not finish.' -ForegroundColor Yellow
  Write-Host '     If the messages mention Python version or missing packages, install Python 3.12' -ForegroundColor Yellow
  Write-Host '     (winget install --id Python.Python.3.12 -e) and run setup-lily.bat again.' -ForegroundColor Yellow
  Write-Host '     Check your internet connection too. Text chat still works without this step.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[ok] Speech-to-text Python packages ready.' -ForegroundColor Green

# --- 2) Whisper base.en model files ------------------------------------------
$existingSnapshot = $false
$snapRoot = Join-Path $whisperRoot 'models--Systran--faster-whisper-base.en\snapshots'
if (Test-Path -LiteralPath $snapRoot) {
  foreach ($d in (Get-ChildItem -LiteralPath $snapRoot -Directory -ErrorAction SilentlyContinue)) {
    if (Test-Path -LiteralPath (Join-Path $d.FullName 'model.bin')) { $existingSnapshot = $true; break }
  }
}
if (-not $Force -and ((Test-ModelReady) -or $existingSnapshot)) {
  Write-Host '[ok] Whisper speech model already present in assets\whisper.' -ForegroundColor Green
  exit 0
}

[void][System.IO.Directory]::CreateDirectory($whisperDir)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$baseUrl = 'https://huggingface.co/Systran/faster-whisper-base.en/resolve/main/'
$files = @(
  @{ Name = 'model.bin'; Min = 100MB },
  @{ Name = 'config.json'; Min = 1000 },
  @{ Name = 'tokenizer.json'; Min = 100000 },
  @{ Name = 'vocabulary.txt'; Min = 100000 }
)
foreach ($f in $files) {
  $dest = Join-Path $whisperDir $f.Name
  if (-not $Force -and (Test-Path -LiteralPath $dest) -and ((Get-Item -LiteralPath $dest).Length -ge $f.Min)) { continue }
  $tmp = "$dest.part"
  $url = $baseUrl + $f.Name + '?download=true'
  Write-Host "[..] Downloading Whisper model file $($f.Name) ..."
  try {
    Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing
  } catch {
    Write-Host "[!!] Download failed for $($f.Name): $($_.Exception.Message)" -ForegroundColor Yellow
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    exit 1
  }
  if (-not (Test-Path -LiteralPath $tmp) -or ((Get-Item -LiteralPath $tmp).Length -lt $f.Min)) {
    Write-Host "[!!] Downloaded $($f.Name) looks incomplete." -ForegroundColor Yellow
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    exit 1
  }
  Move-Item -LiteralPath $tmp -Destination $dest -Force
}
if (-not (Test-ModelReady)) {
  Write-Host '[!!] Whisper model files are incomplete.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[ok] Whisper speech model downloaded to assets\whisper\base.en.' -ForegroundColor Green
exit 0
