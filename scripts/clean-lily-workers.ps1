# clean-lily-workers.ps1 - kill stray Lily Python workers (TTS/STT appliances)
#
# Run this whenever Lily goes silent on one engine but another works fine -
# it clears orphaned workers left behind when a backend window was closed
# without Ctrl+C. Safe to run anytime; it only touches python.exe processes
# whose command line references lily-desktop backend scripts.
#
# Usage:  .\scripts\clean-lily-workers.ps1

$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -match 'lily-desktop' -and $_.CommandLine -match 'tts_|stt_' }

if (-not $workers) {
  Write-Host "No stray Lily workers found - nothing to clean."
} else {
  foreach ($w in $workers) {
    Write-Host ("Stopping stray worker PID {0}" -f $w.ProcessId)
    Stop-Process -Id $w.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Write-Host "Done. The backend will respawn fresh workers on the next request."
}