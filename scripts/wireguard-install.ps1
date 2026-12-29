# ============================================================================
#  wireguard-install.ps1 - admin step for wireguard-setup.ps1
# ============================================================================
#  Runs elevated (Windows asks through the normal UAC prompt). It:
#    1. checks the PC tunnel config and never clobbers a "lily-pc" tunnel
#       service that was installed from a different folder - unless the caller
#       passes -ReplaceExisting, which means the user explicitly chose to switch
#       that old tunnel over to this new config (the setup helper asks first)
#    2. adds the Private-profile firewall rules:
#         - TCP 3443  ("Lily phone door (HTTPS 3443)", via add-firewall-rule.ps1)
#         - UDP 51820 ("Lily WireGuard door (UDP 51820)", wireguard.exe only)
#    3. installs + starts the WireGuard tunnel service for the config
#    4. marks the tunnel adapter Private so the TCP 3443 rule admits the phone
#  Results are written to -ResultPath (plain status lines only - never keys)
#  so the non-elevated setup script can show a summary after this window closes.
# ============================================================================
param(
  [Parameter(Mandatory = $true)][string]$ConfPath,
  [Parameter(Mandatory = $true)][string]$ResultPath,
  [switch]$ReplaceExisting
)

$ErrorActionPreference = 'Stop'
$script:Messages = New-Object System.Collections.Generic.List[string]
$script:ExitCode = 0
$wireGuardExe = 'C:\Program Files\WireGuard\wireguard.exe'

function Say {
  param([string]$Text, [string]$Color = 'Gray')
  Write-Host $Text -ForegroundColor $Color
  $script:Messages.Add($Text)
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

try {
  if (-not (Test-IsAdmin)) { throw 'This helper must run as Administrator.' }
  if (-not (Test-Path -LiteralPath $ConfPath)) { throw "Tunnel config not found: $ConfPath" }
  if (-not (Test-Path -LiteralPath $wireGuardExe)) {
    throw 'WireGuard for Windows is not installed (missing C:\Program Files\WireGuard\wireguard.exe).'
  }

  $confFull = (Resolve-Path -LiteralPath $ConfPath).Path
  $confNorm = $confFull.Replace('/', '\').ToLowerInvariant()
  $tunnelName = [System.IO.Path]::GetFileNameWithoutExtension($confFull)
  if ($tunnelName -notmatch '^[A-Za-z0-9_-]+$') { throw "Unexpected tunnel config name: $tunnelName" }
  $serviceName = "WireGuardTunnel`$$tunnelName"

  # --- 1. Existing service guard --------------------------------------------
  $existing = Get-CimInstance Win32_Service -Filter "Name='$serviceName'" -ErrorAction SilentlyContinue
  if ($existing) {
    $sameConfig = $false
    if ($existing.PathName) {
      $sameConfig = $existing.PathName.Replace('/', '\').ToLowerInvariant().Contains($confNorm)
    }
    if (-not $sameConfig -and -not $ReplaceExisting) {
      throw "A WireGuard tunnel named '$tunnelName' is already installed from a different config folder. It was left untouched. Remove it in WireGuard first (or rename this PC config) and try again."
    }
    if (-not $sameConfig) {
      # Only the named WireGuard tunnel service may be removed here; refuse
      # anything else that happens to share the name.
      if (-not $existing.PathName -or $existing.PathName -notmatch '(?i)wireguard\.exe') {
        throw "The existing '$serviceName' service is not a WireGuard tunnel - it was left untouched."
      }
      Say "[..] Switching the PC tunnel to the new config (removing the old '$tunnelName' tunnel service from its previous folder)..." Cyan
    } else {
      Say "[..] Replacing the existing '$tunnelName' tunnel service with the new config..." Cyan
    }
    # wireguard.exe logs to stderr; with $ErrorActionPreference = 'Stop' +
    # redirection Windows PowerShell 5.1 would abort on that output.
    $previousEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $wireGuardExe /uninstalltunnelservice $tunnelName 2>&1 | Out-Null }
    finally { $ErrorActionPreference = $previousEap }
    $gone = $false
    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Seconds 1
      if (-not (Get-Service -Name $serviceName -ErrorAction SilentlyContinue)) { $gone = $true; break }
    }
    if (-not $gone) {
      throw "The old '$serviceName' service did not stop. Restart Windows or remove the tunnel in WireGuard, then run wireguard-setup.bat again."
    }
  }

  # --- 2. Firewall rules ------------------------------------------------------
  $fwHelper = Join-Path $PSScriptRoot 'add-firewall-rule.ps1'
  $fwArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$fwHelper`"", '-Elevated')
  & powershell.exe @fwArgs
  if ($LASTEXITCODE -ne 0) {
    Say '[!!] Could not add the TCP 3443 firewall rule (phone mode needs it).' Yellow
  } else {
    Say '[ok] Firewall: HTTPS phone door 3443 (Private profile).' Green
  }

  $udpRule = 'Lily WireGuard door (UDP 51820)'
  if (-not (Get-NetFirewallRule -DisplayName $udpRule -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $udpRule -Direction Inbound -Action Allow -Protocol UDP -LocalPort 51820 -Program $wireGuardExe -Profile Private -Enabled True -Description 'Lily WireGuard tunnel - Private networks only' | Out-Null
  }
  if (Get-NetFirewallRule -DisplayName $udpRule -ErrorAction SilentlyContinue) {
    Say '[ok] Firewall: WireGuard UDP 51820 (Private profile, wireguard.exe only).' Green
  } else {
    Say '[!!] The UDP 51820 firewall rule was not created - the Away QR may not connect.' Yellow
  }

  # --- 3. Install + start the tunnel service ----------------------------------
  Say "[..] Installing the PC tunnel service ($serviceName)..." Cyan
  $previousEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $wireGuardExe /installtunnelservice $confFull 2>&1 | Out-Null }
  finally { $ErrorActionPreference = $previousEap }
  $adapterName = $null
  $adapterIp = $null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 2
    $svc = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -eq 'Running') {
      # WireGuard 1.1.x names the adapter after the config (e.g. 'lily-pc').
      $candidates = @($tunnelName)
      $byDesc = Get-NetAdapter -ErrorAction SilentlyContinue |
        Where-Object { $_.InterfaceDescription -eq 'WireGuard Tunnel' -and $_.Status -eq 'Up' } |
        Select-Object -ExpandProperty Name
      foreach ($n in $byDesc) { if ($candidates -notcontains $n) { $candidates += $n } }
      foreach ($name in $candidates) {
        $ip = Get-NetIPAddress -InterfaceAlias $name -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($ip) { $adapterName = $name; $adapterIp = $ip.IPAddress; break }
      }
      if ($adapterName) { break }
    }
  }
  $svc = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
  if (-not ($svc -and $svc.Status -eq 'Running')) {
    throw "The '$serviceName' service did not start. Open WireGuard on the PC once (it finishes its driver setup), then run wireguard-setup.bat again. Nothing is broken."
  }
  Say "[ok] PC tunnel service running: $serviceName (starts automatically at boot)." Green

  # --- 4. Mark the tunnel adapter Private -------------------------------------
  if (-not $adapterName) {
    Say '[!!] Tunnel service is running but its adapter IP is not visible yet. If the phone cannot reach the tunnel, set the WireGuard adapter to Private in Windows network settings.' Yellow
  } else {
    Say "[ok] Tunnel adapter: $adapterName -> $adapterIp" Green
    try {
      $profile = Get-NetConnectionProfile -InterfaceAlias $adapterName -ErrorAction Stop
      if ($profile.NetworkCategory -ne 'Private') {
        Set-NetConnectionProfile -InterfaceAlias $adapterName -NetworkCategory Private -ErrorAction Stop
      }
      Say "[ok] Network profile for '$adapterName' is Private (needed for the 3443 firewall rule)." Green
    } catch {
      Say "[!!] Could not mark '$adapterName' as Private automatically: $($_.Exception.Message)" Yellow
      Say '     Set it by hand: Settings > Network & internet > the WireGuard adapter > Private network.' Yellow
    }
  }
} catch {
  Say "[!!] $($_.Exception.Message)" Red
  $script:ExitCode = 1
}

try {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($ResultPath, $script:Messages.ToArray(), $enc)
} catch {}
exit $script:ExitCode
