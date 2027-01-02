# ============================================================================
#  fix-pc-network.ps1 - rescue PC internet after USB tethering was turned off
# ============================================================================
#  If the PC got stuck without internet after a phone's USB tethering was
#  switched off (Windows had routed the PC's internet/DNS through the phone
#  link), run this - or double-click "Fix PC Network.bat" in the project folder.
#
#  It only cleans up USB-tether leftovers:
#    - removes a default route still hanging on a disconnected tether adapter,
#    - resets a tether DNS server that leaked onto Wi-Fi/Ethernet back to
#      automatic (DHCP),
#    - flushes the DNS cache,
#    - renews DHCP on Wi-Fi/Ethernet if it lost its default route.
#  It never disables or resets Wi-Fi/Ethernet hardware. One UAC prompt.
# ============================================================================
$ErrorActionPreference = 'Stop'
$helper = Join-Path $PSScriptRoot 'docked-network.ps1'
if (-not (Test-Path -LiteralPath $helper)) {
  Write-Host '[!!] docked-network.ps1 is missing next to this script.' -ForegroundColor Red
  exit 1
}
Write-Host '=== Lily - Fix PC Network (USB-tether cleanup) ===' -ForegroundColor Magenta
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "`"$helper`"" -Repair
exit $LASTEXITCODE
