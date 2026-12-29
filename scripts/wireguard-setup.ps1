# ============================================================================
#  wireguard-setup.ps1 - friendly WireGuard tunnel + QR code helper
# ============================================================================
#  Run it through ..\wireguard-setup.bat (double-click), or directly:
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\wireguard-setup.ps1"
#
#  What it does (all on this PC - nothing is uploaded):
#    1. checks Node.js and WireGuard for Windows
#    2. makes FRESH WireGuard keys for this PC + your phone (never printed)
#    3. writes tunnel\wireguard\ (gitignored):
#         lily-pc.conf             PC tunnel config
#         lily-phone-home.conf     phone config for home Wi-Fi (no router changes)
#         lily-phone-remote.conf   phone config for cellular / anywhere (if public IP known)
#         lily-phone-home-qr.png / lily-phone-remote-qr.png
#         wireguard-qr.html        both QR codes on one page, opened in your browser
#    4. offers to install the PC tunnel service + Private firewall rules
#       (UAC; see wireguard-install.ps1). If a "lily-pc" tunnel from a
#       different folder is already installed, it asks whether to switch that
#       tunnel to this new setup so the PC and the new QR codes match.
#
#  The QR codes and configs contain PRIVATE KEYS - keep tunnel\wireguard private.
#
#  Optional flags (manual control / testing):
#    -OutDir <path>     write somewhere else
#    -LanIp <ip>        override the detected home-network IP
#    -WanIp <ip>        override the public IP (skips the one-time lookup; "skip" = no Away QR)
#    -Force             replace an existing setup without asking
#    -NoInstall         write files + QRs only (skip the UAC install step)
#    -NoOpen            do not open the QR page in the browser
#    -NoWanLookup       skip the public-IP lookup (Home QR only)
#    -ReplaceTunnel     switch an existing "lily-pc" tunnel from another folder to
#                       this setup without asking (still needs the UAC Yes; the
#                       normal prompt defaults to Yes)
# ============================================================================
[CmdletBinding()]
param(
  [string]$OutDir,
  [string]$LanIp,
  [string]$WanIp,
  [switch]$Force,
  [switch]$NoInstall,
  [switch]$NoOpen,
  [switch]$NoWanLookup,
  [switch]$ReplaceTunnel
)

$ErrorActionPreference = 'Stop'
$DesktopRoot = Split-Path -Parent $PSScriptRoot
$wireGuardExe = 'C:\Program Files\WireGuard\wireguard.exe'
$wgExe = 'C:\Program Files\WireGuard\wg.exe'
$QrScript = Join-Path $PSScriptRoot 'wireguard-qr.mjs'
$ServiceName = 'WireGuardTunnel$lily-pc'

function Write-Head([string]$Text) { Write-Host ''; Write-Host "=== $Text ===" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "[ok] $Text" -ForegroundColor Green }
function Write-Info([string]$Text) { Write-Host "[..] $Text" -ForegroundColor Cyan }
function Write-Warn([string]$Text) { Write-Host "[!!] $Text" -ForegroundColor Yellow }
function Write-Bad([string]$Text) { Write-Host "[!!] $Text" -ForegroundColor Red }

function Test-IPv4([string]$Value) {
  if (-not $Value) { return $false }
  $parts = $Value.Trim().Split('.')
  if ($parts.Count -ne 4) { return $false }
  foreach ($p in $parts) {
    if ($p -notmatch '^\d{1,3}$') { return $false }
    if ([int]$p -gt 255) { return $false }
  }
  return $true
}

function Get-DetectedLanIp {
  try {
    $routes = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
      Where-Object { $_.NextHop -ne '0.0.0.0' -and $_.InterfaceAlias -notmatch 'lily|wireguard' }
    $best = $null
    $bestMetric = [int]::MaxValue
    foreach ($r in $routes) {
      $iface = Get-NetIPInterface -InterfaceIndex $r.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
      $metric = [int]$r.RouteMetric
      if ($iface) { $metric += [int]$iface.InterfaceMetric }
      if ($metric -lt $bestMetric) { $bestMetric = $metric; $best = $r }
    }
    if ($best) {
      $ip = Get-NetIPAddress -InterfaceIndex $best.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } | Select-Object -First 1
      if ($ip) { return $ip.IPAddress }
    }
  } catch {}
  return $null
}

function Get-PublicIp {
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $resp = Invoke-RestMethod -Uri 'https://api.ipify.org?format=json' -TimeoutSec 6 -ErrorAction Stop
    $ip = [string]$resp.ip
    if (Test-IPv4 $ip) { return $ip.Trim() }
  } catch {}
  return $null
}

function New-WireGuardKeyPair {
  $priv = (& $wgExe genkey 2>$null | Out-String).Trim()
  if ($priv -notmatch '^[A-Za-z0-9+/]{43}=$') { throw 'wg.exe genkey did not return a valid key.' }
  $pub = ($priv | & $wgExe pubkey 2>$null | Out-String).Trim()
  if ($pub -notmatch '^[A-Za-z0-9+/]{43}=$') { throw 'wg.exe pubkey did not return a valid key.' }
  return @{ Private = $priv; Public = $pub }
}

function Write-AsciiFile([string]$Path, [string]$Text) {
  $normalized = $Text.Replace("`r`n", "`n")
  if (-not $normalized.EndsWith("`n")) { $normalized += "`n" }
  [System.IO.File]::WriteAllText($Path, $normalized, (New-Object System.Text.ASCIIEncoding))
}

function New-QrSheetHtml {
  param(
    [string]$HomePngPath,
    [string]$RemotePngPath,
    [string]$LanIp,
    [string]$WanIp
  )
  $homeB64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($HomePngPath))
  $hasRemote = ($RemotePngPath -and (Test-Path -LiteralPath $RemotePngPath))

  $homeCard = @"
    <div class="card home">
      <h2>Lily Home (home Wi-Fi)</h2>
      <p class="sub">Same Wi-Fi as this PC. No router changes needed.</p>
      <div class="qr"><img alt="Lily Home WireGuard QR code" src="data:image/png;base64,$homeB64"></div>
      <div class="endpoint">Endpoint: ${LanIp}:51820</div>
      <ol>
        <li>Open the <b>WireGuard</b> app on your phone and tap <b>+</b>.</li>
        <li>Tap <b>Create from QR code</b> and scan this code.</li>
        <li>Name it <b>Lily Home</b>, save it, then turn it on.</li>
      </ol>
    </div>
"@
  $endpoints = "Home endpoint: $LanIp`:51820"

  if ($hasRemote) {
    $remoteB64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($RemotePngPath))
    $remoteCard = @"
    <div class="card away">
      <h2>Lily Away (cellular / anywhere)</h2>
      <p class="sub">Cellular data or any Wi-Fi away from home. Needs one router port-forward (UDP 51820).</p>
      <div class="qr"><img alt="Lily Away WireGuard QR code" src="data:image/png;base64,$remoteB64"></div>
      <div class="endpoint">Endpoint: ${WanIp}:51820</div>
      <ol>
        <li>Open the <b>WireGuard</b> app, tap <b>+</b>, then <b>Create from QR code</b>.</li>
        <li>Scan this code, name it <b>Lily Away</b>, save it, then turn it on.</li>
        <li>Turn <b>Lily Home</b> off first - use only one tunnel at a time.</li>
      </ol>
      <p class="sub" style="margin-top:12px">Router step: forward <b>UDP 51820</b> to <b>$LanIp</b>. If your router's WAN IP is not
      <b>$WanIp</b>, you may be behind CGNAT and the Away tunnel will not connect - see WIREGUARD-SETUP.md.</p>
    </div>
"@
    $endpoints += " &nbsp;|&nbsp; Away endpoint: $WanIp`:51820"
  } else {
    $remoteCard = @'
    <div class="card off">
      <h2>Lily Away (cellular / anywhere)</h2>
      <p class="sub">No Away QR code was created (no public IP was looked up or entered).</p>
      <div class="placeholder">Run wireguard-setup.bat again when you want the away tunnel.<br>It needs your home's public IP plus a UDP 51820 port-forward in your router.</div>
    </div>
'@
  }

  $template = @'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lily - WireGuard QR codes</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; background: #f2f4f7; color: #1c2430; }
  header { background: #1c2430; color: #fff; padding: 22px 28px; }
  header h1 { margin: 0 0 4px; font-size: 24px; }
  header p { margin: 0; color: #c9d3e0; font-size: 14px; }
  main { max-width: 1060px; margin: 0 auto; padding: 24px 20px 40px; }
  .grid { display: flex; flex-wrap: wrap; gap: 22px; }
  .card { flex: 1 1 380px; background: #fff; border-radius: 14px; padding: 22px; box-shadow: 0 2px 10px rgba(0,0,0,.08); border-top: 6px solid #2e9b5b; }
  .card.away { border-top-color: #2c6fd1; }
  .card.off { border-top-color: #9aa6b5; }
  .card h2 { margin: 0 0 4px; font-size: 21px; }
  .card .sub { margin: 0 0 14px; color: #55606e; font-size: 14px; line-height: 1.5; }
  .qr { background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 10px; text-align: center; }
  .qr img { width: 100%; max-width: 360px; height: auto; image-rendering: pixelated; display: block; margin: 0 auto; }
  .endpoint { margin: 12px 0 6px; font-family: Consolas, monospace; font-size: 13px; background: #f2f4f7; border-radius: 6px; padding: 7px 10px; display: inline-block; }
  .card ol { margin: 10px 0 0; padding-left: 20px; font-size: 14px; line-height: 1.55; }
  .placeholder { border: 2px dashed #b7c0cc; border-radius: 10px; padding: 44px 16px; text-align: center; color: #55606e; font-size: 15px; line-height: 1.5; }
  .note { margin-top: 24px; background: #fff8e6; border: 1px solid #efd9a0; border-radius: 10px; padding: 14px 18px; font-size: 14px; line-height: 1.55; }
  .note b { color: #7a5200; }
  footer { margin-top: 18px; color: #6a7585; font-size: 12.5px; line-height: 1.5; }
</style>
</head>
<body>
<header>
  <h1>Lily - WireGuard QR codes</h1>
  <p>Scan one code in the WireGuard phone app. Keep this page private.</p>
</header>
<main>
  <div class="grid">
%%HOME_CARD%%
%%REMOTE_CARD%%
  </div>
  <div class="note">
    <b>Private:</b> these QR codes contain your phone's private key. Do not share this page, the
    PNG files, or the <code>tunnel\wireguard</code> folder with anyone. On the tunnel path Lily
    still uses HTTPS with her pinned certificate - WireGuard is a second layer of encryption.
  </div>
  <footer>
    %%ENDPOINTS%%<br>
    Generated locally by lily-desktop\wireguard-setup.bat. Full steps and router port-forward
    instructions: lily-pocket\WIREGUARD-SETUP.md.
  </footer>
</main>
</body>
</html>
'@
  return $template.Replace('%%HOME_CARD%%', $homeCard).Replace('%%REMOTE_CARD%%', $remoteCard).Replace('%%ENDPOINTS%%', $endpoints)
}

function Invoke-TunnelInstall {
  param([string]$ConfPath, [switch]$ReplaceExisting)
  $resultFile = Join-Path ([System.IO.Path]::GetTempPath()) ('lily-wg-install-' + [guid]::NewGuid().ToString('N') + '.txt')
  $helper = Join-Path $PSScriptRoot 'wireguard-install.ps1'
  Write-Host ''
  Write-Info 'Windows will ask for permission (UAC). It adds two Private-network firewall rules, installs the PC tunnel service, and marks the tunnel adapter Private.'
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$helper`"", '-ConfPath', "`"$ConfPath`"", '-ResultPath', "`"$resultFile`"")
  if ($ReplaceExisting) { $argList += '-ReplaceExisting' }
  try {
    $proc = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList $argList
  } catch {
    Write-Bad 'The UAC prompt was cancelled or blocked - the PC tunnel was NOT updated, so the new QR codes will not connect yet.'
    Write-Host '     Run wireguard-setup.bat again when you are ready and answer Yes (UAC), or import tunnel\wireguard\lily-pc.conf in the WireGuard app on the PC.' -ForegroundColor Yellow
    return 1
  }
  if (-not (Test-Path -LiteralPath $resultFile)) {
    Write-Bad 'The elevated helper did not leave a result file. Check the WireGuard service in Windows Services.'
    return 1
  }
  $code = 0
  $lines = @(Get-Content -LiteralPath $resultFile -Encoding UTF8 -ErrorAction SilentlyContinue)
  foreach ($line in $lines) {
    if ($line -match '^\[ok\]') { Write-Ok ($line -replace '^\[ok\]\s*', '') }
    elseif ($line -match '^\[!!\]') { Write-Bad ($line -replace '^\[!!\]\s*', '') }
    elseif ($line -match '^\[\.\.\]') { Write-Info ($line -replace '^\[\.\.\]\s*', '') }
    elseif ($line.Trim()) { Write-Host $line -ForegroundColor Gray }
  }
  if ($lines -match '^\[!!\]') { $code = 1 }
  if ($proc -and $proc.ExitCode -ne 0) { $code = 1 }
  Remove-Item -LiteralPath $resultFile -Force -ErrorAction SilentlyContinue
  return $code
}

# ============================================================================
#  Banner
# ============================================================================
Write-Host ''
Write-Host '============================================================================' -ForegroundColor DarkCyan
Write-Host '  Lily Desktop - WireGuard tunnel + QR code helper' -ForegroundColor White
Write-Host '============================================================================' -ForegroundColor DarkCyan
Write-Host ''
Write-Host '  This creates a private WireGuard tunnel between this PC and your phone:' -ForegroundColor Gray
Write-Host '    - makes fresh keys on this PC (nothing is uploaded)' -ForegroundColor Gray
Write-Host '    - makes two phone QR codes: Home (home Wi-Fi) and Away (cellular data)' -ForegroundColor Gray
Write-Host '    - offers to install the PC tunnel + Private firewall rules (UAC)' -ForegroundColor Gray
Write-Host ''
Write-Host '  Keep the tunnel folder and QR codes private: they hold private keys.' -ForegroundColor Yellow
Write-Host ''

# ============================================================================
#  1. Prerequisites
# ============================================================================
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Bad 'Node.js was not found. Run setup-lily.bat first (it checks Node.js), then run this again.'
  exit 1
}
$NodeExe = $nodeCmd.Source
Write-Ok "Node.js ready ($(& $NodeExe --version 2>$null))"

if (-not (Test-Path -LiteralPath $wgExe) -or -not (Test-Path -LiteralPath $wireGuardExe)) {
  Write-Bad 'WireGuard for Windows is not installed on this PC.'
  Write-Host '     Install it from the official site: https://www.wireguard.com/install/' -ForegroundColor Yellow
  Write-Host '     Then run wireguard-setup.bat again (and install the WireGuard app on your phone).' -ForegroundColor Yellow
  exit 1
}
Write-Ok 'WireGuard for Windows found.'

if (-not $OutDir) { $OutDir = Join-Path $DesktopRoot 'tunnel\wireguard' }
$OutDir = [System.IO.Path]::GetFullPath($OutDir)
$pcConfPath = Join-Path $OutDir 'lily-pc.conf'
$homeConfPath = Join-Path $OutDir 'lily-phone-home.conf'
$remoteConfPath = Join-Path $OutDir 'lily-phone-remote.conf'
$homePngPath = Join-Path $OutDir 'lily-phone-home-qr.png'
$remotePngPath = Join-Path $OutDir 'lily-phone-remote-qr.png'
$htmlPath = Join-Path $OutDir 'wireguard-qr.html'

$certOk = (Test-Path -LiteralPath (Join-Path $DesktopRoot 'tunnel\tls\lily-server.pfx')) -and
          (Test-Path -LiteralPath (Join-Path $DesktopRoot 'tunnel\tls\passphrase.txt'))
if (-not $certOk) {
  Write-Warn 'The HTTPS phone certificate is not set up yet (tunnel\tls\ is missing one).'
  Write-Host '     Run setup-lily.bat and answer Yes to the phone step first - the phone app needs it.' -ForegroundColor Yellow
  Write-Host '     Continuing with the WireGuard setup only.' -ForegroundColor Yellow
}

# ============================================================================
#  2. Existing setup?
# ============================================================================
$keepExisting = $false
if ((Test-Path -LiteralPath $pcConfPath) -or (Test-Path -LiteralPath $homeConfPath)) {
  if (-not $Force) {
    Write-Host ''
    Write-Warn "A WireGuard setup already exists in: $OutDir"
    $answer = Read-Host 'Replace it with a brand-new setup (new keys, old QR codes stop working)? [y/N]'
    if ($answer -notmatch '^[Yy]([Ee][Ss])?$') {
      $keepExisting = $true
      Write-Info 'Keeping the existing setup files - no new keys. Checking the PC tunnel below...'
    }
  }
}
if ($keepExisting) {
  if (-not (Test-Path -LiteralPath $pcConfPath)) {
    Write-Bad "The existing setup is incomplete (missing $pcConfPath). Run wireguard-setup.bat again and answer y to make a fresh setup."
    exit 1
  }
  if (-not (Test-Path -LiteralPath $homeConfPath) -or -not (Test-Path -LiteralPath $htmlPath)) {
    Write-Warn 'Some QR files are missing from the existing setup. If scanning fails, run wireguard-setup.bat again and answer y to make fresh keys and QR codes.'
  }
  if ((Test-Path -LiteralPath $htmlPath) -and -not $NoOpen) {
    Write-Info 'Opening the existing QR code page...'
    try { Start-Process $htmlPath } catch {}
  }
}

if (-not $keepExisting) {
# ============================================================================
#  3. Addresses
# ============================================================================
$detectedLan = Get-DetectedLanIp
if ($LanIp) {
  if (-not (Test-IPv4 $LanIp)) { Write-Bad "The -LanIp value '$LanIp' is not a valid IPv4 address."; exit 1 }
  $LanIp = $LanIp.Trim()
} elseif ($detectedLan) {
  $LanIp = $detectedLan
} else {
  $LanIp = Read-Host "Could not detect this PC's home-network (Wi-Fi/Ethernet) IP. Type it now (for example 192.168.1.50)"
  if (-not (Test-IPv4 $LanIp)) { Write-Bad 'That does not look like an IPv4 address. Stopping.'; exit 1 }
  $LanIp = $LanIp.Trim()
}
Write-Info "PC address on your home network: $LanIp (for the Home QR)"

$wan = $null
if ($PSBoundParameters.ContainsKey('WanIp')) {
  if ($WanIp -and $WanIp -ne 'skip') {
    if (-not (Test-IPv4 $WanIp)) { Write-Bad "The -WanIp value '$WanIp' is not a valid IPv4 address."; exit 1 }
    $wan = $WanIp.Trim()
  }
} elseif (-not $NoWanLookup) {
  Write-Info 'Looking up your public (internet) IP once via api.ipify.org so the Away QR can be made...'
  $wan = Get-PublicIp
  if ($wan) {
    Write-Ok "Public IP: $wan"
  } else {
    Write-Warn 'Could not detect your public IP (no internet, firewall, or the lookup service is down).'
    $manual = Read-Host 'Type your public IP for the Away QR, or just press Enter to skip the Away QR for now'
    if ($manual -and (Test-IPv4 $manual)) { $wan = $manual.Trim() }
    elseif ($manual) { Write-Warn 'That was not a valid IPv4 address - skipping the Away QR.' }
  }
}
if (-not $wan) {
  Write-Warn 'No public IP - only the Home QR code will be made. The Away QR can be added later by running this again.'
}

# ============================================================================
#  4. Keys + config files
# ============================================================================
Write-Head 'Creating fresh keys and config files'
try {
  $pcKeys = New-WireGuardKeyPair
  $phoneKeys = New-WireGuardKeyPair
} catch {
  Write-Bad $_.Exception.Message
  exit 1
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
# Remove only the files this helper writes, so a replacement never leaves stale QR/config files.
foreach ($name in @('lily-pc.conf', 'lily-phone-home.conf', 'lily-phone-remote.conf', 'lily-phone-home-qr.png', 'lily-phone-remote-qr.png', 'wireguard-qr.html')) {
  $old = Join-Path $OutDir $name
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
}

$pcConf = @"
[Interface]
PrivateKey = $($pcKeys.Private)
Address = 10.66.0.1/24
ListenPort = 51820

[Peer]
# Lily Pocket (phone)
PublicKey = $($phoneKeys.Public)
AllowedIPs = 10.66.0.2/32
"@
$homeConf = @"
[Interface]
PrivateKey = $($phoneKeys.Private)
Address = 10.66.0.2/24

[Peer]
# Lily PC (home Wi-Fi)
PublicKey = $($pcKeys.Public)
AllowedIPs = 10.66.0.1/32
Endpoint = ${LanIp}:51820
PersistentKeepalive = 25
"@

Write-AsciiFile -Path $pcConfPath -Text $pcConf
Write-Ok "PC tunnel config   : $pcConfPath"
Write-AsciiFile -Path $homeConfPath -Text $homeConf
Write-Ok 'Phone config (home): lily-phone-home.conf'

if ($wan) {
  $remoteConf = @"
[Interface]
PrivateKey = $($phoneKeys.Private)
Address = 10.66.0.2/24

[Peer]
# Lily PC (away / cellular)
PublicKey = $($pcKeys.Public)
AllowedIPs = 10.66.0.1/32
Endpoint = ${wan}:51820
PersistentKeepalive = 25
"@
  Write-AsciiFile -Path $remoteConfPath -Text $remoteConf
  Write-Ok 'Phone config (away): lily-phone-remote.conf'
}

# ============================================================================
#  5. QR codes (local only - see scripts\wireguard-qr.mjs)
# ============================================================================
& $NodeExe $QrScript $homeConfPath $homePngPath
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $homePngPath)) {
  Write-Bad 'Could not create the Home QR code image. See the message above.'
  exit 1
}
Write-Ok 'Home QR code       : lily-phone-home-qr.png'

if ($wan) {
  & $NodeExe $QrScript $remoteConfPath $remotePngPath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $remotePngPath)) {
    Write-Bad 'Could not create the Away QR code image. See the message above.'
    exit 1
  }
  Write-Ok 'Away QR code       : lily-phone-remote-qr.png'
}

$html = New-QrSheetHtml -HomePngPath $homePngPath -RemotePngPath $remotePngPath -LanIp $LanIp -WanIp $wan
[System.IO.File]::WriteAllText($htmlPath, $html, (New-Object System.Text.UTF8Encoding($false)))
Write-Ok 'QR code page       : wireguard-qr.html'

if (-not $NoOpen) {
  try {
    Start-Process $htmlPath
    Write-Ok 'Opened the QR code page in your browser.'
  } catch {
    Write-Warn "Could not open the browser automatically. Open this file yourself: $htmlPath"
  }
}
}

# ============================================================================
#  6. Optional: install the PC tunnel + firewall rules (UAC)
# ============================================================================
$installedSomething = $false
$installResult = 0
$installSkipped = $false
$installConflict = $false
$replaceExisting = $false
$svc = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'" -ErrorAction SilentlyContinue
$svcFromOtherFolder = $false
if ($svc) {
  $samePath = $false
  if ($svc.PathName) {
    $samePath = $svc.PathName.Replace('/', '\').ToLowerInvariant().Contains($pcConfPath.Replace('/', '\').ToLowerInvariant())
  }
  $svcFromOtherFolder = -not $samePath
}

if ($NoInstall) {
  $installSkipped = $true
} else {
  Write-Head 'Installing the PC tunnel (recommended)'
  if ($svcFromOtherFolder) {
    Write-Warn "A WireGuard tunnel named 'lily-pc' is already installed from a different folder:"
    if ($svc.PathName) { Write-Host "     $($svc.PathName)" -ForegroundColor Gray }
    if ($keepExisting) {
      Write-Host '     That tunnel uses a different config folder than the QR codes in this setup.' -ForegroundColor Yellow
    } else {
      Write-Host '     Those old keys do not match the new QR codes just generated.' -ForegroundColor Yellow
    }
    Write-Host '     Switching replaces the old lily-pc tunnel with this new setup (recommended).' -ForegroundColor Yellow
    Write-Host '     Keep the old tunnel only if you will use the OLD QR codes with it.' -ForegroundColor Yellow
    $replaceAnswer = ''
    if ($ReplaceTunnel) {
      $replaceAnswer = 'y'
    } else {
      $replaceAnswer = Read-Host 'Switch the PC tunnel to this new setup so the new QR codes work? Needs UAC. [Y/n]'
    }
    if ($replaceAnswer -eq '' -or $replaceAnswer -match '^[Yy]([Ee][Ss])?$') {
      $replaceExisting = $true
    } else {
      $installConflict = $true
      Write-Warn "Kept the old PC tunnel - the QR codes in $OutDir will NOT connect until the PC tunnel is switched to this setup."
    }
  }
  if (-not $installConflict) {
    if ($svc -and -not $replaceExisting) {
      Write-Info "An existing 'lily-pc' tunnel from this setup will be reinstalled so it loads the current keys."
    }
    $answer = Read-Host 'Install the PC tunnel service + firewall rules now? Windows asks for Administrator permission (UAC). [Y/n]'
    if ($answer -match '^[Nn]([Oo])?$') {
      $installSkipped = $true
    } else {
      $installResult = Invoke-TunnelInstall -ConfPath $pcConfPath -ReplaceExisting:$replaceExisting
      if ($installResult -eq 0) { $installedSomething = $true }
    }
  }
}

# ============================================================================
#  6b. Verify the installed PC tunnel really is THIS setup (the keys match)
# ============================================================================
$finalSvc = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'" -ErrorAction SilentlyContinue
$finalSameConfig = $false
$finalRunning = $false
$finalIp = $null
if ($finalSvc) {
  if ($finalSvc.PathName) {
    $finalSameConfig = $finalSvc.PathName.Replace('/', '\').ToLowerInvariant().Contains($pcConfPath.Replace('/', '\').ToLowerInvariant())
  }
  try { $finalRunning = ((Get-Service -Name $ServiceName -ErrorAction Stop).Status -eq 'Running') } catch { }
  if ($finalRunning) {
    for ($i = 0; $i -lt 6; $i++) {
      $addr = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -eq '10.66.0.1' } | Select-Object -First 1
      if ($addr) { $finalIp = $addr.IPAddress; break }
      Start-Sleep -Seconds 1
    }
  }
}
$configLoadedByService = $false
if ($finalSvc -and $finalRunning -and $finalSameConfig) {
  try {
    $confTime = (Get-Item -LiteralPath $pcConfPath).LastWriteTime
    # Get-Process StartTime is blank for the SYSTEM-owned tunnel; CIM works.
    $svcProc = Get-CimInstance Win32_Process -Filter "ProcessId=$($finalSvc.ProcessId)" -ErrorAction Stop
    if ($svcProc.CreationDate -and $svcProc.CreationDate -ge $confTime.AddSeconds(-2)) { $configLoadedByService = $true }
  } catch { }
}
$tunnelAligned = [bool]($finalSvc -and $finalSameConfig -and $finalRunning -and ($installedSomething -or $configLoadedByService))
$showAway = $false
if ($keepExisting) { $showAway = (Test-Path -LiteralPath $remoteConfPath) } else { $showAway = [bool]$wan }

# ============================================================================
#  7. Summary + next steps
# ============================================================================
Write-Head 'Next steps'
Write-Host '  1. On your phone, install the official WireGuard app from the Play Store.' -ForegroundColor Gray
Write-Host '  2. Scan a QR code from wireguard-qr.html in WireGuard:' -ForegroundColor Gray
Write-Host '       Lily Home = phone on the same Wi-Fi as this PC (no router setup needed)' -ForegroundColor Gray
if ($showAway) {
  Write-Host '       Lily Away = cellular data / anywhere (needs router port-forward UDP 51820)' -ForegroundColor Gray
} else {
  Write-Host '       (No Away QR this time - only Home was created.)' -ForegroundColor Gray
}
Write-Host '  3. Start phone mode on the PC: "Start Lily Phone.bat" (or scripts\start-lily-phone.ps1).' -ForegroundColor Gray
Write-Host '     It checks the PC tunnel at launch and tells you if anything is out of sync.' -ForegroundColor Gray
Write-Host '  4. Turn the tunnel ON in WireGuard. In Lily Pocket the light turns GREEN.' -ForegroundColor Gray
Write-Host ''
if ($LanIp) {
  Write-Host "  Away/cellular router step: forward UDP 51820 -> $LanIp (full guide: lily-pocket\WIREGUARD-SETUP.md)." -ForegroundColor Gray
} else {
  Write-Host '  Away/cellular router step: forward UDP 51820 to your PC on the home network (full guide: lily-pocket\WIREGUARD-SETUP.md).' -ForegroundColor Gray
}
if ($wan) {
  Write-Host "  Away QR endpoint uses public IP $wan. It works only if your router's WAN IP matches it (otherwise CGNAT)." -ForegroundColor Gray
}
Write-Host "  Generated files (keep private): $OutDir" -ForegroundColor DarkGray
Write-Host '  These files contain private keys. Never share them or publish the tunnel folder.' -ForegroundColor Yellow

if ($installSkipped -and -not $tunnelAligned) {
  Write-Host ''
  if ($svc) {
    Write-Info 'The PC tunnel was NOT updated to the new keys. Your QR codes will not connect until you do this:'
    if ($svcFromOtherFolder -and -not $replaceExisting) {
      Write-Host '    - easiest: run wireguard-setup.bat again and answer Yes when it asks to switch the PC tunnel (then Yes to UAC);' -ForegroundColor Gray
    } else {
      Write-Host '    - easiest: run wireguard-setup.bat again and answer Yes to the install question (UAC);' -ForegroundColor Gray
    }
    Write-Host "    - or open WireGuard for Windows, remove the old 'lily-pc' tunnel, choose Add Tunnel, select $pcConfPath, and activate it." -ForegroundColor Gray
    Write-Host '    - the firewall rules (TCP 3443 + UDP 51820, Private profile) are added by that same install step.' -ForegroundColor Gray
  } else {
    Write-Info 'The PC tunnel was not installed. To do it later:'
    Write-Host '    - easiest: run wireguard-setup.bat again and answer Yes to the install question (UAC);' -ForegroundColor Gray
    Write-Host "    - or open WireGuard for Windows, choose Add Tunnel, select $pcConfPath, and activate it." -ForegroundColor Gray
    Write-Host '    - the firewall rules (TCP 3443 + UDP 51820, Private profile) are added by that same install step.' -ForegroundColor Gray
  }
}
if ($tunnelAligned) {
  Write-Host ''
  Write-Ok 'PC tunnel verified: it is running with the keys from THIS setup - your new QR codes match the PC.'
  if ($finalIp) {
    Write-Ok 'Tunnel address 10.66.0.1 is up on this PC.'
  } else {
    Write-Warn 'The tunnel service is running but 10.66.0.1 is not visible yet. Give it a few seconds; if it stays down, open WireGuard on the PC once and run this helper again.'
  }
  Write-Host '     Start Lily Phone.lnk checks this again every time you launch phone mode.' -ForegroundColor Gray
} elseif ($installedSomething -and -not $tunnelAligned) {
  Write-Host ''
  Write-Bad 'The install step finished, but the running PC tunnel does not match this setup yet:'
  if (-not $finalSvc) { Write-Host "     - the '$ServiceName' service is not present." -ForegroundColor Yellow }
  elseif (-not $finalSameConfig) { Write-Host '     - the service is pointing at a different config file.' -ForegroundColor Yellow }
  elseif (-not $finalRunning) { Write-Host '     - the service is installed but not running.' -ForegroundColor Yellow }
  Write-Host '     Run wireguard-setup.bat again (answer Yes to the UAC prompt) so the QR codes connect.' -ForegroundColor Yellow
} elseif (-not $installSkipped -and $finalSvc -and $installResult -eq 0) {
  Write-Host ''
  Write-Bad 'Heads up: the PC tunnel was NOT switched to this setup, so its keys do NOT match the QR codes in this folder.'
  Write-Host "     WireGuard turns on, but the phone cannot reach the PC tunnel (no green light) until the PC tunnel uses $pcConfPath." -ForegroundColor Yellow
  Write-Host '     Run wireguard-setup.bat again and answer Yes when it asks to switch the PC tunnel.' -ForegroundColor Yellow
}
if ($installResult -ne 0) {
  Write-Bad 'The PC tunnel install step did not finish - read the messages above and run wireguard-setup.bat again.'
  exit 1
}
Write-Host ''
if ($tunnelAligned) {
  Write-Ok 'WireGuard setup is ready and the PC tunnel matches it.'
} else {
  Write-Ok 'WireGuard setup files are ready.'
}
exit 0
