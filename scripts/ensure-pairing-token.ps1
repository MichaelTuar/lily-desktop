# ============================================================================
#  ensure-pairing-token.ps1 - makes sure tunnel\pairing-token.txt exists
# ============================================================================
#  The phone pairing token lives ONLY in the gitignored
#  tunnel\pairing-token.txt (SECURITY-REVIEW F1 / D21). A fresh clone has no
#  token file, so phone mode would silently stay closed and the APK build would
#  fall back to a placeholder. This script creates a random 24-hex token once
#  and never prints it; safe to re-run (an existing valid token is kept).
# ============================================================================
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'tunnel'
$file = Join-Path $dir 'pairing-token.txt'

$existing = ''
if (Test-Path -LiteralPath $file) {
  try { $existing = (Get-Content -LiteralPath $file -Raw -ErrorAction Stop).Trim() } catch { $existing = '' }
}
if ($existing -match '^[0-9a-fA-F]{24}$' -and $existing -notmatch '(?i)REPLACE|CHANGEME|PLACEHOLDER') {
  Write-Host '[ok] Pairing token file already exists: tunnel\pairing-token.txt (kept as-is).' -ForegroundColor Green
  exit 0
}

[void][System.IO.Directory]::CreateDirectory($dir)
$bytes = New-Object byte[] 12
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
[System.IO.File]::WriteAllText($file, $token + [Environment]::NewLine, [System.Text.Encoding]::ASCII)
Write-Host '[ok] Created a new pairing token in tunnel\pairing-token.txt (never share this file).' -ForegroundColor Green
exit 0
