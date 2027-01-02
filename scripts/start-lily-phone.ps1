# ============================================================================
#  start-lily-phone.ps1 - Lily Desktop launcher WITH the phone door open
# ============================================================================
#  Identical to start-lily.ps1, with one deliberate difference: the backend
#  starts with LILY_REMOTE_TOKEN set, so it opens the HTTPS phone door on
#  0.0.0.0:3443 for Lily Pocket (the phone app), using the self-signed
#  certificate from tunnel/tls (decision D19) plus the pairing token. Plain
#  HTTP stays on 127.0.0.1:3001 only - it is never exposed to the LAN.
#  The normal "Start Lily" launcher stays desktop-only (localhost, no token):
#  the remote door is opt-in per launch.
#
#  The phone reaches the door two ways, both HTTPS with the pinned cert:
#    WireGuard tunnel : https://10.66.0.1:3443   (preferred, wrapped in WireGuard)
#    Home Wi-Fi       : https://<this PC's LAN IP>:3443  (encrypted fallback)
#
#  How to run:
#    double-click "Start Lily Phone.bat" in the project folder (does exactly that), or:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\start-lily-phone.ps1"
#
#  Same quit order as always: Quit Lily -> Ctrl+C in the backend window and
#  WAIT for the prompt -> close window. "Stop Lily" works the same too.
# ============================================================================

# This script lives in scripts\ - the project root is one folder up.
$root = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $root 'backend'
$healthUrl = 'http://127.0.0.1:3001/api/health'
$httpsPort = 3443
$tlsDir = Join-Path $root 'tunnel\tls'
# The pairing token the user enters in the phone app's pairing screen (the
# backend's LILY_REMOTE_TOKEN). It lives ONLY in tunnel\pairing-token.txt (gitignored,
# never published): this launcher and the phone APK build both read it from
# there, so no source file hardcodes the token any more (SECURITY-REVIEW F1).
$tokenFile = Join-Path $root 'tunnel\pairing-token.txt'
$remoteToken = ''
if (Test-Path -LiteralPath $tokenFile) {
  try { $remoteToken = (Get-Content -LiteralPath $tokenFile -Raw -ErrorAction Stop).Trim() } catch { $remoteToken = '' }
}

function Test-BackendUp {
  try { Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true }
  catch { return $false }
}

function Get-LoopbackListen {
  # With or without a token, the desktop HTTP face is always 127.0.0.1:3001.
  $c = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.LocalAddress } else { return $null }
}

function Get-PhoneDoorListen {
  # Only phone mode opens the HTTPS phone door. Its presence on 3443 is what
  # tells us the running backend has the phone door open (D19).
  $c = Get-NetTCPConnection -LocalPort $httpsPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.LocalAddress } else { return $null }
}

$tunnelServiceName = 'WireGuardTunnel$lily-pc'
$helperTunnelConf = Join-Path $root 'tunnel\wireguard\lily-pc.conf'

function Get-TunnelServiceInfo {
  $svc = Get-CimInstance Win32_Service -Filter "Name='$tunnelServiceName'" -ErrorAction SilentlyContinue
  if (-not $svc) { return $null }
  $running = $false
  try { $running = ((Get-Service -Name $tunnelServiceName -ErrorAction Stop).Status -eq 'Running') } catch { }
  return [pscustomobject]@{
    Path = $svc.PathName
    ProcessId = $svc.ProcessId
    Running = $running
  }
}

function Show-PhoneLinkPreflight {
  # Friendly preflight for the green-light chain. It never blocks phone mode
  # (the encrypted home-Wi-Fi door still works without the tunnel) - it only
  # says plainly what to fix before opening the phone app.
  if (-not $remoteToken -or $remoteToken -match '(?i)REPLACE|CHANGEME|PLACEHOLDER|YOUR[_-]?TOKEN|<') {
    Write-Host '[!!] Pairing token: tunnel\pairing-token.txt is missing or empty.' -ForegroundColor Yellow
    Write-Host '     Save the phone app pairing token in that file, then restart phone mode.' -ForegroundColor Yellow
  }

  # 1. WireGuard tunnel: does the PC tunnel match tunnel\wireguard (the QR setup)?
  $svc = Get-TunnelServiceInfo
  $hasHelperSetup = Test-Path -LiteralPath $helperTunnelConf
  $helperNorm = $helperTunnelConf.Replace('/', '\').ToLowerInvariant()
  if ($svc) {
    $usesHelper = $false
    if ($hasHelperSetup -and $svc.Path) {
      $usesHelper = $svc.Path.Replace('/', '\').ToLowerInvariant().Contains($helperNorm)
    }
    if ($usesHelper) {
      if ($svc.Running) {
        $staleKeys = $false
        try {
          $confTime = (Get-Item -LiteralPath $helperTunnelConf).LastWriteTime
          # Get-Process StartTime is blank for the SYSTEM-owned tunnel; CIM works.
          $svcProc = Get-CimInstance Win32_Process -Filter "ProcessId=$($svc.ProcessId)" -ErrorAction Stop
          if ($svcProc.CreationDate -and $confTime -gt $svcProc.CreationDate.AddSeconds(5)) { $staleKeys = $true }
        } catch { }
        $tunnelIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
          Where-Object { $_.IPAddress -eq '10.66.0.1' } | Select-Object -First 1
        if ($staleKeys) {
          Write-Host '[!!] WireGuard tunnel: the PC service started before your latest setup in tunnel\wireguard.' -ForegroundColor Yellow
          Write-Host '     Run wireguard-setup.bat again and answer Yes (UAC) so the tunnel loads the new keys.' -ForegroundColor Yellow
        } elseif ($tunnelIp) {
          Write-Host '[ok] WireGuard tunnel: PC tunnel is running and matches the QR setup in tunnel\wireguard.' -ForegroundColor Green
        } else {
          Write-Host '[!!] WireGuard tunnel: the PC service is running but 10.66.0.1 is not up yet.' -ForegroundColor Yellow
          Write-Host '     Give it a few seconds; if it stays down, run wireguard-setup.bat again.' -ForegroundColor Yellow
        }
      } else {
        Write-Host '[!!] WireGuard tunnel: the PC tunnel is installed but not running.' -ForegroundColor Yellow
        Write-Host '     Run wireguard-setup.bat and answer Yes to the install question (UAC).' -ForegroundColor Yellow
      }
    } elseif ($hasHelperSetup) {
      Write-Host '[!!] WireGuard tunnel: the PC tunnel is using a DIFFERENT setup than tunnel\wireguard.' -ForegroundColor Yellow
      Write-Host '     The QR codes from tunnel\wireguard will not connect until you run wireguard-setup.bat' -ForegroundColor Yellow
      Write-Host '     and answer Yes to switch the PC tunnel to that setup.' -ForegroundColor Yellow
    } elseif ($svc.Running) {
      Write-Host '[ok] WireGuard tunnel: the PC tunnel service is running.' -ForegroundColor Green
    } else {
      Write-Host '[!!] WireGuard tunnel: the PC tunnel service is installed but not running.' -ForegroundColor Yellow
    }
  } elseif ($hasHelperSetup) {
    Write-Host '[!!] WireGuard tunnel: tunnel\wireguard has a setup, but the PC tunnel is not installed.' -ForegroundColor Yellow
    Write-Host '     Run wireguard-setup.bat and answer Yes to the install question (UAC) so your QR codes connect.' -ForegroundColor Yellow
  } else {
    Write-Host '[--] WireGuard tunnel: not set up yet. Run wireguard-setup.bat for the green light (optional - home Wi-Fi still works).' -ForegroundColor Gray
  }

  # 2. Firewall rule for the HTTPS phone door (netsh works without elevation;
  #    Get-NetFirewallRule silently returns nothing for a normal user)
  try {
    & netsh.exe advfirewall firewall show rule name="Lily phone door (HTTPS 3443)" *> $null
    if ($LASTEXITCODE -ne 0) {
      Write-Host '[!!] Firewall: the Private-profile rule for TCP 3443 is missing. Run setup-lily.bat and answer Yes to the phone step.' -ForegroundColor Yellow
    }
  } catch { }
}

Write-Host '=== Lily Desktop launcher (PHONE MODE) ===' -ForegroundColor Magenta
Write-Host ''
Show-PhoneLinkPreflight
Write-Host ''

# --- Docked (USB) mode preflight ----------------------------------------------
# If a USB-tethered phone adapter is up and Windows marked its network Public,
# the phone cannot reach HTTPS 3443 over the cable. docked-network.ps1 switches
# ONLY that adapter to Private (one UAC prompt). No adapter -> no-op, no prompt.
$dockedHelper = Join-Path $PSScriptRoot 'docked-network.ps1'
if (Test-Path -LiteralPath $dockedHelper) {
  try { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $dockedHelper } catch { }
  Write-Host ''
}

# --- 0. Ollama (warn only, never blocks) - same as the desktop launcher ------
$ollamaUp = $false
try { ollama list *> $null; if ($LASTEXITCODE -eq 0) { $ollamaUp = $true } } catch { }
if ($ollamaUp) { Write-Host '[ok] Ollama is running.' -ForegroundColor Green }
else { Write-Host '[!!] Ollama is not reachable - chat will not work until you start it (ollama serve).' -ForegroundColor Yellow }

# --- 1. Backend --------------------------------------------------------------
$phoneDoor = Get-PhoneDoorListen
if ($phoneDoor) {
  if ($phoneDoor -eq '0.0.0.0') {
    Write-Host "[ok] Backend already running WITH the phone door open (HTTPS on 0.0.0.0:$httpsPort, loopback HTTP stays local)." -ForegroundColor Green
  } else {
    Write-Host "[!!] Something is listening on port $httpsPort at $phoneDoor (not the usual 0.0.0.0). Check the backend window." -ForegroundColor Yellow
  }
} else {
  $loopbackListen = Get-LoopbackListen
  if ($loopbackListen) {
    Write-Host '[!!] Backend is running in DESKTOP-ONLY mode (HTTP on 127.0.0.1 only - the phone door is CLOSED).' -ForegroundColor Yellow
    Write-Host '     For phone mode: quit Lily (or Stop Lily), then run this launcher again.' -ForegroundColor Yellow
    Write-Host '     (Not killing a running backend for you - your desktop session stays untouched.)' -ForegroundColor Yellow
  } else {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
      Write-Host '[!!] Node.js is not installed or not on PATH.' -ForegroundColor Red
      Write-Host '     Run setup-lily.bat once first (it installs the Node.js pieces and Lily''s app files).' -ForegroundColor Yellow
      exit 1
    }
    if (-not (Test-Path -LiteralPath (Join-Path $backendDir 'server.js'))) {
      Write-Host ('[!!] Missing backend\server.js in this folder: ' + $root) -ForegroundColor Red
      Write-Host '     Re-download/extract the full Lily Desktop ZIP (keep the backend folder beside the .bat files).' -ForegroundColor Yellow
      exit 1
    }
    if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules'))) {
      Write-Host '[!!] node_modules is missing - run setup-lily.bat once (or npm install) before starting Lily.' -ForegroundColor Red
      Write-Host '     setup-lily.bat installs the Node dependencies and Lily''s app files.' -ForegroundColor Yellow
      exit 1
    }
    if (-not $remoteToken -or $remoteToken -match '(?i)REPLACE|CHANGEME|PLACEHOLDER|YOUR[_-]?TOKEN|<') {
      Write-Host '[!!] Phone mode needs the pairing token, but tunnel\pairing-token.txt is missing or empty.' -ForegroundColor Red
      Write-Host '     Run setup-lily.bat once (step 3 creates it), or run this now:' -ForegroundColor Yellow
      Write-Host "     powershell -NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\ensure-pairing-token.ps1`"" -ForegroundColor Yellow
      Write-Host '     Then run Start Lily Phone.bat again.' -ForegroundColor Yellow
      exit 1
    }
    # Fail closed BEFORE launching: phone mode cannot start without its certificate.
    if (-not (Test-Path (Join-Path $tlsDir 'lily-server.pfx')) -or -not (Test-Path (Join-Path $tlsDir 'passphrase.txt'))) {
      Write-Host "[!!] Phone mode needs the HTTPS certificate, but it is missing from $tlsDir" -ForegroundColor Red
      Write-Host '     Run setup-lily.bat once and answer Yes to the phone step, or run this now:' -ForegroundColor Yellow
      Write-Host "     powershell -NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\generate-tls-cert.ps1`"" -ForegroundColor Yellow
      Write-Host '     Then run Start Lily Phone.bat again. (The backend never opens a plaintext LAN door - D19.)' -ForegroundColor Yellow
      exit 1
    }
    # Backend is down => any Lily python workers still alive are orphans
    # (same cleanup as the desktop launcher).
    $strays = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
      Where-Object { $_.CommandLine -match 'lily-desktop' -and $_.CommandLine -match 'tts_|stt_' }
    foreach ($w in $strays) {
      Stop-Process -Id $w.ProcessId -Force -ErrorAction SilentlyContinue
      Write-Host "[clean] Killed orphaned worker PID $($w.ProcessId)." -ForegroundColor Yellow
    }
    Write-Host '[..] Starting backend in a new window (PHONE MODE: LILY_REMOTE_TOKEN set, HTTPS phone door enabled)...' -ForegroundColor Cyan
    $env:LILY_REMOTE_TOKEN = $remoteToken
    Start-Process cmd.exe -ArgumentList '/k', 'node server.js' -WorkingDirectory $backendDir
    $ready = $false
    for ($i = 1; $i -le 60; $i++) {
      Start-Sleep -Seconds 1
      if ((Test-BackendUp) -and (Get-PhoneDoorListen)) { $ready = $true; break }
    }
    if ($ready) {
      $listen2 = Get-PhoneDoorListen
      if ($listen2 -eq '0.0.0.0') {
        # Show the phone the addresses - the LAN IP excludes loopback/link-local
        # and the WireGuard tunnel subnet (10.66.x).
        $lanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
          Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -notlike '10.66.*' } |
          Select-Object -First 1).IPAddress
        Write-Host "[ok] Backend ready in PHONE MODE (HTTPS on 0.0.0.0:$httpsPort + token required; HTTP loopback only)." -ForegroundColor Green
        Write-Host "     WireGuard door : https://10.66.0.1:$httpsPort (preferred, double-encrypted)" -ForegroundColor Green
        Write-Host "     Home Wi-Fi door: https://${lanIp}:$httpsPort (encrypted with the pinned cert - yellow light)" -ForegroundColor Green
      } else {
        Write-Host "[!!] Backend came up but the HTTPS phone door is NOT bound to 0.0.0.0 - check the backend window for the TLS error." -ForegroundColor Yellow
        exit 1
      }
    }
    else {
      Write-Host '[!!] Backend did not answer within 60s - check the backend window.' -ForegroundColor Yellow
      $log = Join-Path $backendDir 'backend-err.log'
      if (Test-Path -LiteralPath $log) {
        $tail = Get-Content -LiteralPath $log -Tail 4 -ErrorAction SilentlyContinue
        foreach ($line in $tail) { Write-Host "     $line" -ForegroundColor DarkYellow }
      }
      Write-Host '     Fix the error above and run Start Lily Phone.bat again (or run setup-lily.bat once).' -ForegroundColor Yellow
      exit 1
    }
  }
}

# --- 1b. Quiet USB-tether guard (Docked mode) ---------------------------------
# Watches for USB tethering being switched on/off while phone mode runs and
# keeps the PC's Wi-Fi/Ethernet as the internet route (see docked-network.ps1).
# Hidden, one instance, exits by itself shortly after phone mode stops.
$watchScript = Join-Path $PSScriptRoot 'docked-watch.ps1'
if ((Test-Path -LiteralPath $watchScript) -and (Get-PhoneDoorListen)) {
  try {
    Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$watchScript`"") | Out-Null
  } catch { }
}

# --- 2. Lily app (identical to the desktop launcher) --------------------------
# Launch the Electron app the same way `npm start` does, but verify it really
# started and fall back to `npm start` if not (see start-lily.ps1 for details).
$electronRoot = Join-Path $root 'node_modules'
$electronExe = Join-Path $electronRoot 'electron\dist\electron.exe'

function Get-LilyElectron {
  Get-Process electron -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($electronRoot, [System.StringComparison]::OrdinalIgnoreCase) }
}

if (Get-LilyElectron) {
  Write-Host '[ok] Lily is already running - skipping app launch.' -ForegroundColor Green
} else {
  $started = $false
  if (Test-Path -LiteralPath $electronExe) {
    Write-Host '[..] Opening Lily (Electron)...' -ForegroundColor Cyan
    try {
      Start-Process -FilePath $electronExe -ArgumentList @("`"$root`"") -WorkingDirectory $root
    } catch {
      Write-Host ('[!!] Direct Electron launch failed: ' + $_.Exception.Message) -ForegroundColor Yellow
    }
    for ($i = 1; $i -le 8; $i++) {
      Start-Sleep -Milliseconds 500
      if (Get-LilyElectron) { $started = $true; break }
    }
  } else {
    Write-Host '[!!] node_modules\electron is missing - run setup-lily.bat (or npm install) once.' -ForegroundColor Yellow
  }
  if (-not $started) {
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if ($npm) {
      Write-Host '[..] Direct launch did not catch - starting the app with "npm start"...' -ForegroundColor Cyan
      try {
        Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm start' -WorkingDirectory $root -WindowStyle Minimized
      } catch {
        Write-Host ('[!!] Could not run npm start: ' + $_.Exception.Message) -ForegroundColor Yellow
      }
      for ($i = 1; $i -le 24; $i++) {
        Start-Sleep -Milliseconds 500
        if (Get-LilyElectron) { $started = $true; break }
      }
    }
  }
  if ($started) {
    Write-Host '[ok] Lily launched.' -ForegroundColor Green
  } else {
    Write-Host '[!!] Lily backend is running, but the app window did not start.' -ForegroundColor Red
    Write-Host '     Try once by hand from this folder:  npm start' -ForegroundColor Yellow
    Write-Host '     If nothing opens: run setup-lily.bat again (installs the Electron app files) and check' -ForegroundColor Yellow
    Write-Host '     that your antivirus did not quarantine node_modules\electron.' -ForegroundColor Yellow
    exit 1
  }
}

Write-Host '=== Done. Quit order: Quit Lily -> Ctrl+C in the backend window (wait for the prompt) -> close window ===' -ForegroundColor Magenta