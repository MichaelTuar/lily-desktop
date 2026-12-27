# ============================================================================
#  docked-network.ps1 - make the phone's USB-tether network Private (Docked mode)
# ============================================================================
#  Docked mode talks HTTPS to Lily Phone over a USB cable. When a phone turns on
#  USB tethering, Windows creates a new "Remote NDIS / USB Ethernet" network and
#  often marks it Public. Lily's Private-profile firewall rule for TCP 3443 only
#  applies on Private networks, so the phone cannot reach the PC until that one
#  adapter is marked Private. This script switches ONLY the active USB-tether
#  adapter's network profile to Private - never Wi-Fi, never other adapters.
#
#  Needs Administrator (UAC). Safe to re-run; no-op when no tethered phone is
#  plugged in or the adapter is already Private.
#    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\docked-network.ps1"
#  Called automatically by start-lily-phone.ps1 when a tethered adapter is up.
# ============================================================================
$ErrorActionPreference = 'Stop'

function Get-UsbTetherAdapters {
  Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object {
    $_.Status -eq 'Up' -and $_.InterfaceDescription -match 'RNDIS|Remote NDIS|USB Ethernet|USB.*Network'
  }
}

try {
  $adapters = @(Get-UsbTetherAdapters)
  if ($adapters.Count -eq 0) {
    Write-Host '[--] Docked: no USB-tethered phone found (plug in the phone and turn on USB tethering first).' -ForegroundColor Gray
    exit 0
  }
  $need = @()
  foreach ($a in $adapters) {
    $prof = Get-NetConnectionProfile -InterfaceAlias $a.Name -ErrorAction SilentlyContinue
    if ($prof -and $prof.NetworkCategory -ne 'Private') { $need += $a.Name }
  }
  if ($need.Count -eq 0) {
    Write-Host ('[ok] Docked: USB-tether network is already Private (' + (($adapters | ForEach-Object { $_.Name }) -join ', ') + ').') -ForegroundColor Green
    exit 0
  }
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) {
    Write-Host '[..] Docked: asking Windows (UAC) to mark the phone''s USB network Private...' -ForegroundColor Yellow
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"") -Verb RunAs -PassThru -Wait
    exit $p.ExitCode
  }
  foreach ($n in $need) {
    Set-NetConnectionProfile -InterfaceAlias $n -NetworkCategory Private -ErrorAction Stop
    Write-Host ("[ok] Docked: marked USB-tether network Private: $n") -ForegroundColor Green
  }
  exit 0
} catch {
  Write-Host ("[!!] Docked: could not mark the USB-tether network Private - " + $_.Exception.Message) -ForegroundColor Yellow
  Write-Host '     You can also do it by hand: Settings -> Network & internet -> the USB Ethernet/phone adapter -> Private.' -ForegroundColor Yellow
  exit 1
}
