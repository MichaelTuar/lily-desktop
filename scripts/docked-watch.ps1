# ============================================================================
#  docked-watch.ps1 - quiet background guard for phone mode's USB link
# ============================================================================
#  Launched hidden by start-lily-phone.ps1 while phone mode is running.
#
#  Why: USB tethering can be switched on AFTER the launcher ran (which would
#  skip docked-network.ps1), and switching it OFF can leave a stale tether
#  route/DNS behind. This tiny loop watches for the USB-tether adapter coming
#  and going and runs docked-network.ps1 to keep the PC's Wi-Fi/Ethernet as the
#  internet route. It makes no network changes on its own and shows no window.
#
#  It stops by itself when the phone door (TCP 3443) has been gone for ~24 s
#  (phone mode stopped), and exits immediately on quit. One instance only.
# ============================================================================
$ErrorActionPreference = 'SilentlyContinue'

$helper = Join-Path $PSScriptRoot 'docked-network.ps1'
if (-not (Test-Path -LiteralPath $helper)) { exit 0 }

$createdNew = $false
$mutex = $null
try {
  $mutex = [System.Threading.Mutex]::new($true, 'Local\LilyDockedWatch', [ref]$createdNew)
} catch { exit 0 }
if (-not $createdNew) { exit 0 }

function Test-PhoneDoor {
  try {
    foreach ($ep in [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) {
      if ($ep.Port -eq 3443) { return $true }
    }
  } catch { }
  return $false
}

function Test-TetherUp {
  try {
    foreach ($ni in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ($ni.OperationalStatus -ne 'Up') { continue }
      if ($ni.Description -match 'RNDIS|Remote NDIS|USB Ethernet|USB.*Network|CDC.*NCM|NCM.*USB') { return $true }
    }
  } catch { }
  return $false
}

function Invoke-DockHelper {
  try {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "`"$helper`"" *> $null
    return ($LASTEXITCODE -eq 0)
  } catch { return $false }
}

try {
  $started = Get-Date
  $wasUp = $false
  $lastTry = [datetime]::MinValue
  $lastOk = $false
  $doorMisses = 0
  $everDoor = $false

  while ($true) {
    $door = Test-PhoneDoor
    if ($door) {
      $everDoor = $true
      $doorMisses = 0
    } else {
      $doorMisses++
      if ((-not $everDoor) -and (((Get-Date) - $started).TotalSeconds -gt 60)) { break }
      if ($everDoor -and $doorMisses -ge 8) { break }
    }

    $up = Test-TetherUp
    $now = Get-Date
    $sinceTry = ($now - $lastTry).TotalSeconds

    if ($up -and (-not $wasUp)) {
      # tethering just came up -> make it Private + low-priority right away
      $lastOk = Invoke-DockHelper
      $lastTry = Get-Date
    } elseif ($up -and $wasUp) {
      # keep re-asserting (Windows may reset metric/profile); no UAC unless it changed.
      # If the last attempt failed (e.g. UAC cancelled), back off for 3 minutes.
      $interval = 20
      if (-not $lastOk) { $interval = 180 }
      if ($sinceTry -ge $interval) {
        $lastOk = Invoke-DockHelper
        $lastTry = Get-Date
      }
    } elseif ((-not $up) -and $wasUp) {
      # tethering just went away -> clean any leftover route/DNS after Windows settles
      Start-Sleep -Milliseconds 1200
      $lastOk = Invoke-DockHelper
      $lastTry = Get-Date
    }
    $wasUp = $up
    Start-Sleep -Seconds 3
  }
} finally {
  try { $mutex.ReleaseMutex() } catch { }
}
exit 0
