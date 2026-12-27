# ============================================================================
#  generate-tls-cert.ps1 - the self-signed certificate for Lily's phone door
# ============================================================================
#  Decision D19: the phone reaches the PC over HTTPS only. This script makes
#  the certificate the phone will pin.
#
#    PC side (PRIVATE, gitignored - never commit, never copy to the phone):
#      tunnel/tls/lily-server.pfx    certificate + private key (password locked)
#      tunnel/tls/passphrase.txt     the password that unlocks the PFX
#      tunnel/tls/lily-cert.pem      public certificate (PEM, for people/tools)
#      tunnel/tls/lily-cert.der      public certificate (DER)
#    Phone side (PUBLIC certificate only, not compiled into the app):
#      the user copies lily-cert.pem (or .der) to the phone and picks it on
#      Lily Pocket's pairing screen. Nothing is copied into the lily-pocket repo.
#
#  The certificate is valid 10 years and names the two doors the phone knows:
#  the WireGuard tunnel address (10.66.0.1) and this PC's LAN address(es).
#  If this PC's LAN IP changes, re-run with -Force and pick the new certificate
#  in Lily Pocket (menu -> Connection -> Pairing...).
#
#  How to run (from the lily-desktop folder):
#    powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\generate-tls-cert.ps1"
#  or double-click setup-lily.bat and answer Yes to the phone step.
#
#  Options:
#    -Force            regenerate even if a certificate already exists
#    -LanIp <ip>       use this LAN address instead of auto-detecting
#    -TunnelIp <ip>    WireGuard tunnel address (default 10.66.0.1)
#    -OutDir <dir>     where the PC-side files go (default ..\tunnel\tls)
#    -NoLoopback       omit localhost / 127.0.0.1 (the security suite uses this)
# ============================================================================
param(
  [string]$OutDir = (Join-Path $PSScriptRoot '..\tunnel\tls'),
  # -PocketDir / -SkipPhoneCopy are accepted for older scripts/tests only; the
  # phone gets the public certificate through its pairing screen now.
  [string]$PocketDir = '',
  [string]$LanIp = '',
  [string]$TunnelIp = '10.66.0.1',
  [switch]$NoLoopback,
  [switch]$SkipPhoneCopy,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Test-IPv4([string]$s) {
  $addr = $null
  return [System.Net.IPAddress]::TryParse($s, [ref]$addr) -and
    $addr.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork
}

$OutDir = [System.IO.Path]::GetFullPath($OutDir)
$pfxPath = Join-Path $OutDir 'lily-server.pfx'
$passPath = Join-Path $OutDir 'passphrase.txt'
$derPath = Join-Path $OutDir 'lily-cert.der'
$pemPath = Join-Path $OutDir 'lily-cert.pem'

if (-not $Force -and (Test-Path $pfxPath) -and (Test-Path $passPath) -and (Test-Path $derPath)) {
  Write-Host "[=] TLS certificate already exists in $OutDir" -ForegroundColor Yellow
  Write-Host '    Keeping it (regenerating would require picking the new certificate in the phone app). Use -Force to replace it.' -ForegroundColor Yellow
  exit 0
}

# --- Which addresses must the certificate cover? -----------------------------
$ips = New-Object System.Collections.Generic.List[string]
if ($TunnelIp) { $ips.Add($TunnelIp) }
if ($LanIp) {
  foreach ($one in ($LanIp -split ',')) {
    $one = $one.Trim()
    if ($one) {
      if (-not (Test-IPv4 $one)) { Write-Error "-LanIp '$one' is not an IPv4 address." }
      $ips.Add($one)
    }
  }
} else {
  # Same filter the launcher and the security suite use: real IPv4 LAN addresses only.
  Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
      $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -notlike '10.66.*'
    } |
    ForEach-Object { $ips.Add($_.IPAddress) }
}
$uniqueIps = @($ips | Select-Object -Unique)
$sanParts = New-Object System.Collections.Generic.List[string]
foreach ($ip in $uniqueIps) {
  if (Test-IPv4 $ip) { $sanParts.Add("IPAddress=$ip") }
}
# Stable name for Docked (USB) mode: the phone connects to the laptop's USB-tether
# IP, but verifies the certificate against this DNS name (hostname verification
# stays ON; no trust-all).
$sanParts.Add('DNS=lily-pc')
if (-not $NoLoopback) {
  $sanParts.Add('IPAddress=127.0.0.1')
  $sanParts.Add('DNS=localhost')
}
if ($sanParts.Count -eq 0) { Write-Error 'No addresses to put in the certificate.' }

Write-Host '=== Lily phone-door certificate (D19: HTTPS only) ===' -ForegroundColor Magenta
Write-Host "[..] Generating a 10-year self-signed certificate for: $($uniqueIps -join ', ')"

# Basic constraints CA:TRUE (the cert is its own trust anchor), SAN with IPs,
# EKU serverAuth. -NotBefore yesterday absorbs phone/PC clock drift.
$ext = @(
  "2.5.29.17={text}$($sanParts -join '&')",
  '2.5.29.19={critical}{text}ca=true',
  '2.5.29.37={text}1.3.6.1.5.5.7.3.1'
)
$cert = New-SelfSignedCertificate -Type Custom -Subject 'CN=Lily Desktop' `
  -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -KeySpec Signature `
  -KeyUsage DigitalSignature,KeyEncipherment,CertSign `
  -NotBefore (Get-Date).AddDays(-1) -NotAfter (Get-Date).AddYears(10) `
  -TextExtension $ext -CertStoreLocation 'Cert:\CurrentUser\My'
if (-not $cert) { Write-Error 'Certificate creation failed.' }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$bytes = New-Object byte[] 24
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$passphrase = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
$secure = ConvertTo-SecureString -String $passphrase -AsPlainText -Force
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $secure | Out-Null
Export-Certificate -Cert $cert -FilePath $derPath -Type CERT | Out-Null
# Remove the working copy from the Windows certificate store; the PFX is the key's home.
Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force -ErrorAction SilentlyContinue

Set-Content -Path $passPath -Value $passphrase -NoNewline -Encoding Ascii
$b64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($derPath))
$pemLines = @('-----BEGIN CERTIFICATE-----')
for ($i = 0; $i -lt $b64.Length; $i += 64) {
  $len = [Math]::Min(64, $b64.Length - $i)
  $pemLines += $b64.Substring($i, $len)
}
$pemLines += '-----END CERTIFICATE-----'
Set-Content -Path $pemPath -Value ($pemLines -join "`n") -Encoding Ascii

Write-Host "[ok] PC-side certificate written to $OutDir" -ForegroundColor Green
Write-Host '     lily-server.pfx (private key, password-locked) + passphrase.txt + public cert copies'

Write-Host ''
Write-Host 'Phone pairing uses the public certificate only (nothing is compiled into the APK):'
Write-Host "  1. Copy  $pemPath"
Write-Host '     to your phone (USB, or any way you move files).'
Write-Host '  2. Open Lily Pocket -> pairing screen (first run, or menu -> Connection -> Pairing...)'
Write-Host '     and pick that file together with your PC''s LAN IP and the token from tunnel\pairing-token.txt.'
Write-Host '  3. Keep "Start Lily Phone" running on the PC.'
Write-Host ''
Write-Host 'Never commit or share tunnel/tls/lily-server.pfx or passphrase.txt - they stay on this PC.'
