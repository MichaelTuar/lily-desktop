# ============================================================================
#  setup-chatterbox.ps1 - optional GPU voice engine (Chatterbox Turbo)
# ============================================================================
#  Creates tts-env-chatterbox (Python 3.11 preferred, 3.12 next, then whatever
#  `python` is on PATH) from requirements\tts-chatterbox.txt and checks that
#  chatterbox + torch import. Large one-time download (PyTorch CUDA + model
#  packages). Skips quickly when the environment is already installed. Run by
#  setup-lily.bat or by hand:
#    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts/setup-chatterbox.ps1"
#  Once tts-env-chatterbox exists Lily always uses its own python.exe, so
#  installing a newer Python on Windows later never changes what Lily runs.
#
#  Note: antivirus heuristics (e.g. Norton) sometimes flag this script because
#  it downloads and installs Python packages (PyTorch etc.). It is a plain,
#  readable script that only runs pip against python.org / pytorch.org / PyPI.
#  If it gets quarantined: restore / allow this one file only (or the project
#  folder), but only if you trust where the folder came from.
# ============================================================================
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venvDir = Join-Path $root 'tts-env-chatterbox'
$py = Join-Path $venvDir 'Scripts\python.exe'
$req = Join-Path $root 'requirements\tts-chatterbox.txt'

# Windows PowerShell 5.1 turns a native exe's stderr into a TERMINATING error
# when $ErrorActionPreference is 'Stop' and the call redirects output
# (*> / 2>&1). On a fresh PC that fired immediately: the "is it installed?"
# import probe prints a ModuleNotFoundError traceback to stderr before the
# packages exist, and `py -3.11 --version` writes to stderr when that Python
# version is not installed. Every exe call goes through Invoke-Native, which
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

# Create the venv without separate Python version probes: try the known-good
# interpreters newest-first (pinned torch cu124 wheels exist for 3.11/3.12,
# not always for newer Pythons), then whatever `python` is on PATH.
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

function Test-ChatterboxReady {
  param([string]$exe)
  if (-not (Test-Path -LiteralPath $exe)) { return $false }
  Invoke-Native -Exe $exe -Arguments @('-c', 'import chatterbox, torch') -Quiet
  return ($LASTEXITCODE -eq 0)
}

if (-not $Force -and (Test-ChatterboxReady $py)) {
  Write-Host '[ok] GPU voice engine (Chatterbox Turbo) is already installed.' -ForegroundColor Green
  exit 0
}

if (-not (Test-Path -LiteralPath $py)) {
  if (-not (New-LilyVenv -Path $venvDir -Versions @('3.11', '3.12'))) {
    Write-Host '[!!] Python 3.11 (or 3.12) was not found, or the environment could not be created.' -ForegroundColor Yellow
    Write-Host '     Install Python 3.11 from https://www.python.org (tick "Add python.exe to PATH"),' -ForegroundColor Yellow
    Write-Host '     or run:  winget install --id Python.Python.3.11 -e  and accept its prompts,' -ForegroundColor Yellow
    Write-Host '     then run setup-lily.bat again. (PocketTTS CPU fallback still works without this.)' -ForegroundColor Yellow
    exit 1
  }
}

Write-Host '[..] Installing CUDA PyTorch (large download, several GB; needs internet once)...'
Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '--upgrade', 'pip') -Quiet
# The pinned torch/torchaudio builds (+cu124) live on the official PyTorch index,
# not on PyPI, so that index has to be named explicitly.
Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', 'torch==2.6.0+cu124', 'torchaudio==2.6.0+cu124', '--index-url', 'https://download.pytorch.org/whl/cu124')
if ($LASTEXITCODE -ne 0) {
  Write-Host '[!!] PyTorch (CUDA) did not install.' -ForegroundColor Yellow
  Write-Host '     Check the messages above and your internet connection, then re-run setup-lily.bat.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[..] Installing Chatterbox Turbo packages (needs internet once)...'
Invoke-Native -Exe $py -Arguments @('-m', 'pip', 'install', '-r', $req, '--extra-index-url', 'https://download.pytorch.org/whl/cu124')
$pkgCode = $LASTEXITCODE
if ($pkgCode -ne 0 -or -not (Test-ChatterboxReady $py)) {
  Write-Host '[!!] Chatterbox Turbo install did not finish.' -ForegroundColor Yellow
  Write-Host '     If the messages mention Python version or missing packages, install Python 3.11' -ForegroundColor Yellow
  Write-Host '     (winget install --id Python.Python.3.11 -e) and run setup-lily.bat again.' -ForegroundColor Yellow
  Write-Host '     Lily still speaks with the CPU voice (PocketTTS) without this step.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[ok] GPU voice engine (Chatterbox Turbo) ready.' -ForegroundColor Green
exit 0
