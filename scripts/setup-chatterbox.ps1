# ============================================================================
#  setup-chatterbox.ps1 - optional GPU voice engine (Chatterbox Turbo)
# ============================================================================
#  Creates tts-env-chatterbox (Python 3.11 preferred, 3.12 fallback) from
#  requirements\tts-chatterbox.txt and checks that chatterbox + torch import.
#  Large one-time download (PyTorch CUDA + model packages). Skips quickly when
#  the environment is already installed. Run by setup-lily.bat or by hand:
#    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\setup-chatterbox.ps1"
# ============================================================================
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venvDir = Join-Path $root 'tts-env-chatterbox'
$py = Join-Path $venvDir 'Scripts\python.exe'
$req = Join-Path $root 'requirements\tts-chatterbox.txt'

function Test-ChatterboxReady {
  param([string]$exe)
  if (-not (Test-Path -LiteralPath $exe)) { return $false }
  & $exe -c "import chatterbox, torch" *> $null
  return ($LASTEXITCODE -eq 0)
}

if (-not $Force -and (Test-ChatterboxReady $py)) {
  Write-Host '[ok] GPU voice engine (Chatterbox Turbo) is already installed.' -ForegroundColor Green
  exit 0
}

$foundExe = $null
$foundArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($ver in @('3.11', '3.12')) {
    & py "-$ver" --version *> $null
    if ($LASTEXITCODE -eq 0) { $foundExe = 'py'; $foundArgs = @("-$ver"); break }
  }
}
if (-not $foundExe -and (Get-Command python -ErrorAction SilentlyContinue)) {
  & python --version *> $null
  if ($LASTEXITCODE -eq 0) { $foundExe = 'python'; $foundArgs = @() }
}
if (-not $foundExe) {
  Write-Host '[!!] Python 3.11 (or 3.12) was not found.' -ForegroundColor Yellow
  Write-Host '     Install Python 3.11 from https://www.python.org (tick "Add python.exe to PATH"),' -ForegroundColor Yellow
  Write-Host '     then run setup-lily.bat again. (PocketTTS CPU fallback still works without this.)' -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Path -LiteralPath $py)) {
  Write-Host "[..] Creating the GPU voice Python environment at tts-env-chatterbox (using $foundExe $($foundArgs -join ' '))..."
  $pyArgs = @($foundArgs) + @('-m', 'venv', $venvDir)
  & $foundExe @pyArgs
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $py)) {
    Write-Host '[!!] Could not create tts-env-chatterbox.' -ForegroundColor Yellow
    exit 1
  }
}

Write-Host '[..] Installing CUDA PyTorch (large download, several GB; needs internet once)...'
& $py -m pip install --upgrade pip *> $null
# The pinned torch/torchaudio builds (+cu124) live on the official PyTorch index,
# not on PyPI, so that index has to be named explicitly.
& $py -m pip install torch==2.6.0+cu124 torchaudio==2.6.0+cu124 --index-url https://download.pytorch.org/whl/cu124
if ($LASTEXITCODE -ne 0) {
  Write-Host '[!!] PyTorch (CUDA) did not install.' -ForegroundColor Yellow
  Write-Host '     Check the messages above and your internet connection, then re-run setup-lily.bat.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[..] Installing Chatterbox Turbo packages (needs internet once)...'
& $py -m pip install -r $req --extra-index-url https://download.pytorch.org/whl/cu124
if ($LASTEXITCODE -ne 0 -or -not (Test-ChatterboxReady $py)) {
  Write-Host '[!!] Chatterbox Turbo install did not finish.' -ForegroundColor Yellow
  Write-Host '     If the messages mention Python version or missing packages, install Python 3.11' -ForegroundColor Yellow
  Write-Host '     (winget install --id Python.Python.3.11 -e) and run setup-lily.bat again.' -ForegroundColor Yellow
  Write-Host '     Lily still speaks with the CPU voice (PocketTTS) without this step.' -ForegroundColor Yellow
  exit 1
}
Write-Host '[ok] GPU voice engine (Chatterbox Turbo) ready.' -ForegroundColor Green
exit 0
