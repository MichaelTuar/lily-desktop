# ============================================================================
#  add-firewall-rule.ps1 - allow Lily's HTTPS phone door on the PRIVATE network
# ============================================================================
#  Decision D19: the phone reaches the PC over HTTPS on TCP 3443. This script
#  adds one inbound Windows Firewall rule for that port, scoped to the
#  Private profile ONLY (never Domain/Public), by asking for Administrator
#  through the normal UAC prompt. It never prints or touches the pairing token
#  or the TLS private key.
#
#  Called by ..\setup-lily.bat, or run directly:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\add-firewall-rule.ps1"
#
#  Idempotent: if the rule already exists it does nothing and exits 0.
# ============================================================================
param([switch]$Elevated)

$ErrorActionPreference = 'Stop'
$ruleName = 'Lily phone door (HTTPS 3443)'

function Test-LilyRule {
  # netsh writes "No rules match..." / errors to stderr on a fresh PC; with
  # $ErrorActionPreference = 'Stop' + redirection Windows PowerShell 5.1 would
  # turn that into a terminating NativeCommandError. Relax it for this call.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & netsh advfirewall firewall show rule name="$ruleName" *> $null }
  finally { $ErrorActionPreference = $previous }
  return ($LASTEXITCODE -eq 0)
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (Test-LilyRule) {
  Write-Host "[ok] Firewall rule already present: $ruleName (Private profile, TCP 3443)" -ForegroundColor Green
  exit 0
}

if (-not (Test-IsAdmin)) {
  Write-Host '[..] Windows will ask for permission (UAC) to add one Private-network firewall rule.' -ForegroundColor Cyan
  Write-Host '     It allows TCP 3443 so your phone can reach Lily on your own Wi-Fi. Nothing else changes.' -ForegroundColor Cyan
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated')
  try {
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList $argList
  } catch {
    Write-Host '[!!] UAC prompt was cancelled or blocked - the firewall rule was NOT added.' -ForegroundColor Red
    Write-Host "     You can add it later from an Administrator terminal: netsh advfirewall firewall add rule name=`"$ruleName`" dir=in action=allow protocol=TCP localport=3443 profile=private enable=yes" -ForegroundColor Yellow
    exit 1
  }
  if (Test-LilyRule) {
    Write-Host "[ok] Firewall rule added: $ruleName (Private profile, TCP 3443)" -ForegroundColor Green
    exit 0
  }
  Write-Host '[!!] The firewall rule is still missing after the UAC step.' -ForegroundColor Red
  Write-Host '     Add it manually from an Administrator terminal (see README / SECURITY-REVIEW).' -ForegroundColor Yellow
  exit 1
}

# Elevated path: actually add the rule.
& netsh advfirewall firewall add rule name="$ruleName" dir=in action=allow protocol=TCP localport=3443 profile=private enable=yes | Out-Null
if (Test-LilyRule) {
  Write-Host "[ok] Firewall rule added: $ruleName (Private profile, TCP 3443)" -ForegroundColor Green
  exit 0
}
Write-Host '[!!] netsh did not create the firewall rule.' -ForegroundColor Red
exit 1
