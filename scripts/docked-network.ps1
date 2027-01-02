# ============================================================================
#  docked-network.ps1 - USB-tether helper for Docked (USB) mode
# ============================================================================
#  Docked mode talks HTTPS to Lily Phone over a USB cable. When a phone turns
#  on USB tethering, Windows creates a new "Remote NDIS / USB Ethernet" network
#  and usually marks it Public. Lily's Private-profile firewall rule for TCP
#  3443 only applies on Private networks, so the phone cannot reach the PC
#  until that one adapter is marked Private.
#
#  There is a second, nastier Windows habit: it gives the phone's USB-tether
#  adapter a LOW interface metric (often 25, lower than Wi-Fi's 35). That makes
#  the phone link steal the PC's default route + DNS, so all of the PC's
#  internet goes through the phone - and when USB tethering is turned off again
#  (or the cable is pulled) Windows can be left without working internet.
#
#  This helper only ever touches adapters whose description is a USB-tether
#  adapter (RNDIS / Remote NDIS / USB Ethernet / CDC-NCM). It never changes
#  Wi-Fi or Ethernet settings, except to reset a tether DNS server that leaked
#  onto them back to automatic (DHCP). It:
#    1. marks the active USB-tether network Private (TCP 3443 firewall rule),
#    2. pins that adapter to interface metric 9000 so the PC's Wi-Fi/Ethernet
#       always stays the internet route; the direct cable link to the phone
#       still works (on-link subnet route, zero internet needed),
#    3. after tethering is turned off, removes any leftover default route on a
#       disconnected tether adapter and resets any leaked tether DNS server,
#    4. flushes the DNS cache when it changed something.
#
#  `-Repair` also renews DHCP on a normal Wi-Fi/Ethernet adapter that lost its
#  default route (used by "Fix PC Network.bat"). Safe to re-run; no-op with no
#  UAC prompt when nothing needs changing.
# ============================================================================
param([switch]$Repair)

$ErrorActionPreference = 'Stop'
$TetherMetric = 9000
$TetherPattern = 'RNDIS|Remote NDIS|USB Ethernet|USB.*Network|CDC.*NCM|NCM.*USB'
# Subnets Android/iPhone/Windows ICS USB tethering commonly hands out. Only
# used to recognise a tether DNS server that leaked onto Wi-Fi/Ethernet.
$KnownTetherDnsNets = @('192.168.42.0', '192.168.43.0', '192.168.49.0', '192.168.137.0', '172.20.10.0')

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-AllAdapters {
  try { return @(Get-NetAdapter -ErrorAction SilentlyContinue) } catch { return @() }
}

function Get-TetherAdapters {
  # Get-NetAdapter -IncludeHidden exists on Windows 10/11, but fall back to a
  # plain Get-NetAdapter if this PowerShell/NetAdapter build rejects the flag.
  try {
    return @(Get-NetAdapter -IncludeHidden -ErrorAction Stop |
      Where-Object { $_.InterfaceDescription -match $TetherPattern })
  } catch {
    try {
      return @(Get-NetAdapter -ErrorAction SilentlyContinue |
        Where-Object { $_.InterfaceDescription -match $TetherPattern })
    } catch { return @() }
  }
}

function ConvertTo-UInt32([string]$ip) {
  try {
    $b = ([System.Net.IPAddress]::Parse($ip)).GetAddressBytes()
    if ($b.Length -ne 4) { return $null }
    return ((([uint32]$b[0]) -shl 24) -bor (([uint32]$b[1]) -shl 16) -bor (([uint32]$b[2]) -shl 8) -bor ([uint32]$b[3]))
  } catch { return $null }
}

function Test-IPInIPv4Prefix([string]$ip, [string]$network, [int]$bits) {
  if ($bits -le 0 -or $bits -gt 32) { return $false }
  $ipU = ConvertTo-UInt32 $ip
  $netU = ConvertTo-UInt32 $network
  if ($null -eq $ipU -or $null -eq $netU) { return $false }
  $mask64 = ([uint64]4294967295) - (([uint64]1 -shl (32 - $bits)) - 1)
  return ((([uint64]$ipU -band $mask64) -eq ([uint64]$netU -band $mask64)))
}

# --- Read-only analysis: what (if anything) needs fixing? --------------------
$tether = @(Get-TetherAdapters)
$allAdapters = @(Get-AllAdapters)
$tetherIdx = @($tether | ForEach-Object { $_.ifIndex })
$upTether = @($tether | Where-Object { $_.Status -eq 'Up' })
$others = @($allAdapters | Where-Object { $_.Status -eq 'Up' -and $tetherIdx -notcontains $_.ifIndex })

$profilesToFix = @()
$metricsToFix = @()
$routesToRemove = @()
$dnsToReset = @()

# Subnets of every (even disconnected) USB-tether adapter.
$tetherPrefixes = @()
foreach ($t in $tether) {
  $addrs = @(Get-NetIPAddress -InterfaceIndex $t.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
  foreach ($addr in $addrs) {
    $tetherPrefixes += [pscustomobject]@{ Prefix = $addr.IPAddress; Bits = [int]$addr.PrefixLength }
  }
}

foreach ($a in $upTether) {
  $prof = Get-NetConnectionProfile -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($prof -and $prof.NetworkCategory -ne 'Private') { $profilesToFix += $a }
  foreach ($fam in @('IPv4', 'IPv6')) {
    $ipi = Get-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily $fam -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($ipi -and ($ipi.AutomaticMetric -ne 'Disabled' -or [int]$ipi.InterfaceMetric -lt $TetherMetric)) {
      $metricsToFix += [pscustomobject]@{ Adapter = $a; Family = $fam }
      break
    }
  }
}

# Leftover default routes on a tether adapter that is not Up (cable pulled /
# tethering off). A down adapter must never keep an internet route.
foreach ($a in $tether) {
  if ($a.Status -ne 'Up') {
    $rs = @(Get-NetRoute -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
    foreach ($r in $rs) {
      $routesToRemove += [pscustomobject]@{ IfIndex = $a.ifIndex; Alias = $a.Name; NextHop = $r.NextHop }
    }
  }
}

# A tether DNS server that leaked onto a real Wi-Fi/Ethernet adapter.
foreach ($o in $others) {
  $dns = Get-DnsClientServerAddress -InterfaceIndex $o.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
  $servers = @($dns | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })
  $leaked = @()
  foreach ($s in $servers) {
    $hit = $false
    foreach ($p in $tetherPrefixes) {
      if (Test-IPInIPv4Prefix $s $p.Prefix $p.Bits) { $hit = $true; break }
    }
    if (-not $hit) {
      foreach ($kn in $KnownTetherDnsNets) {
        if (Test-IPInIPv4Prefix $s $kn 24) { $hit = $true; break }
      }
    }
    if ($hit) { $leaked += $s }
  }
  if ($leaked.Count -gt 0) {
    $dnsToReset += [pscustomobject]@{ IfIndex = $o.ifIndex; Alias = $o.Name; Servers = ($leaked -join ', ') }
  }
}

$planCount = $profilesToFix.Count + $metricsToFix.Count + $routesToRemove.Count + $dnsToReset.Count

# --- Elevation (only when there is real work to do) ---------------------------
if (-not (Test-IsAdmin) -and ($planCount -gt 0 -or $Repair)) {
  Write-Host '[..] Docked: asking Windows (UAC) to keep the USB-tether link from taking over this PC''s internet...' -ForegroundColor Yellow
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($Repair) { $argList += '-Repair' }
  try {
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs -PassThru -Wait
    exit $p.ExitCode
  } catch {
    Write-Host ('[!!] Docked: UAC was cancelled or blocked - ' + $_.Exception.Message) -ForegroundColor Yellow
    exit 1
  }
}

if ($planCount -eq 0 -and -not $Repair) {
  if ($upTether.Count -gt 0) {
    $names = ($upTether | ForEach-Object { $_.Name }) -join ', '
    Write-Host "[ok] Docked: USB tether already safe (${names}: Private, metric $TetherMetric - PC internet stays on Wi-Fi/Ethernet)." -ForegroundColor Green
  } elseif ($tether.Count -gt 0) {
    Write-Host '[ok] Docked: no USB-tethered phone right now and no leftover tether routes/DNS.' -ForegroundColor Green
  } else {
    Write-Host '[--] Docked: no USB-tethered phone found (plug in the phone and turn on USB tethering first).' -ForegroundColor Gray
  }
  exit 0
}

# --- Apply (Administrator) ----------------------------------------------------
$changed = $false
$hadError = $false

foreach ($a in $profilesToFix) {
  try {
    Set-NetConnectionProfile -InterfaceIndex $a.ifIndex -NetworkCategory Private -ErrorAction Stop
    Write-Host ("[ok] Docked: marked USB-tether network Private: " + $a.Name) -ForegroundColor Green
    $changed = $true
  } catch {
    Write-Host ("[!!] Docked: could not mark " + $a.Name + ' Private - ' + $_.Exception.Message) -ForegroundColor Yellow
    $hadError = $true
  }
}

foreach ($m in $metricsToFix) {
  $a = $m.Adapter
  try {
    Set-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -InterfaceMetric $TetherMetric -ErrorAction Stop
    try { Set-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily IPv6 -InterfaceMetric $TetherMetric -ErrorAction Stop } catch { }
    Write-Host ("[ok] Docked: " + $a.Name + " set to low-priority (metric $TetherMetric) - it cannot take over this PC's internet.") -ForegroundColor Green
    $changed = $true
  } catch {
    Write-Host ("[!!] Docked: could not set metric on " + $a.Name + ' - ' + $_.Exception.Message) -ForegroundColor Yellow
    $hadError = $true
  }
}

foreach ($r in $routesToRemove) {
  try {
    Remove-NetRoute -InterfaceIndex $r.IfIndex -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -Confirm:$false -ErrorAction Stop
    Write-Host ("[ok] Docked: removed leftover tether internet route on " + $r.Alias + ' (' + $r.NextHop + ').') -ForegroundColor Green
    $changed = $true
  } catch {
    Write-Host ("[--] Docked: no leftover route to remove on " + $r.Alias + ' (' + $_.Exception.Message + ').') -ForegroundColor Gray
  }
}

foreach ($d in $dnsToReset) {
  try {
    Set-DnsClientServerAddress -InterfaceIndex $d.IfIndex -ResetServerAddresses -ErrorAction Stop
    Write-Host ("[ok] Docked: reset leaked tether DNS on " + $d.Alias + ' (' + $d.Servers + ') back to automatic.') -ForegroundColor Green
    $changed = $true
  } catch {
    Write-Host ("[!!] Docked: could not reset DNS on " + $d.Alias + ' - ' + $_.Exception.Message) -ForegroundColor Yellow
    $hadError = $true
  }
}

if ($changed) {
  try { Clear-DnsClientCache -ErrorAction SilentlyContinue } catch { }
}

if ($Repair) {
  try { Clear-DnsClientCache -ErrorAction SilentlyContinue } catch { }
  # Make sure a real Wi-Fi/Ethernet adapter still has a default route; if not,
  # renew DHCP on it (this is the "PC has no internet after tethering" rescue).
  $otherHasRoute = $false
  foreach ($o in $others) {
    $rs = @(Get-NetRoute -InterfaceIndex $o.ifIndex -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
    if ($rs.Count -gt 0) { $otherHasRoute = $true }
  }
  if (-not $otherHasRoute) {
    foreach ($o in $others) {
      if ($o.Name -match 'Wi-?Fi|Ethernet|WLAN' -and $o.InterfaceDescription -notmatch $TetherPattern) {
        Write-Host ("[..] Repair: renewing DHCP on " + $o.Name + ' ...') -ForegroundColor Cyan
        try {
          $prev = $ErrorActionPreference
          $ErrorActionPreference = 'Continue'
          & ipconfig.exe /renew $o.Name *> $null
          $ErrorActionPreference = $prev
          Write-Host ("[ok] Repair: renewed DHCP on " + $o.Name + '.') -ForegroundColor Green
        } catch {
          Write-Host ("[!!] Repair: could not renew " + $o.Name + ' - ' + $_.Exception.Message) -ForegroundColor Yellow
        }
      }
    }
  } else {
    Write-Host '[ok] Repair: Wi-Fi/Ethernet still has its own internet route.' -ForegroundColor Green
  }
}

if ($upTether.Count -gt 0) {
  Write-Host '[ok] Docked: phone link ready on USB - PC internet stays on Wi-Fi/Ethernet.' -ForegroundColor Green
} elseif ($planCount -eq 0 -and $Repair) {
  Write-Host '[ok] Docked: no USB-tethered phone right now and no leftover tether routing/DNS.' -ForegroundColor Green
}

if ($hadError) { exit 1 }
exit 0
