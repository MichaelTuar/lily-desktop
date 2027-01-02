# Installing & Using Lily

A plain-language guide to getting Lily running on your PC and making her yours.
No programming knowledge needed — if you can double-click a shortcut, you can do this.

---

## What you need

**Hardware**
- Windows 10 or 11
- An NVIDIA GPU (recommended — her GPU voice needs it; a CPU fallback exists but is slower)
- ~15 GB of free disk space (models + voice engine)

**Software (all free)**
| What | Why | Get it |
|---|---|---|
| [Node.js](https://nodejs.org) (LTS) | Runs her backend + the desktop app | nodejs.org |
| [Ollama](https://ollama.com) | Runs her brain (the local AI model) | ollama.com |
| [Python 3](https://www.python.org) | Runs her voice + speech-to-text workers (`setup-lily.bat` installs their packages; 3.12 for speech-to-text, 3.11 for the GPU voice) | python.org — **tick "Add python.exe to PATH"** when installing |
| ffmpeg *(optional)* | Only if you want MP3/M4A/OGG voice clips | ffmpeg.org — WAV clips work without it |

---

## One-time setup

Do these once, in order. PowerShell = the blue terminal app on Windows.

> **The easy way:** double-click **`setup-lily.bat`** in the Lily Desktop folder. It
> walks through the whole list below — checks Node.js and Ollama, runs `npm install`,
> builds the persona model, creates your private phone pairing token, installs the CPU
> voice packages, sets up speech-to-text (Python packages + ~140 MB Whisper model
> download), offers the optional GPU voice engine (several-GB one-time download), and
> runs the security self-test. If you want the phone app, answer **Yes** to the phone
> step too (it makes the HTTPS certificate and asks Windows for permission to add one
> firewall rule). Re-running it is safe — finished steps are kept or skipped.
>
> **Antivirus note:** Norton (and similar tools) sometimes flag `scripts\setup-chatterbox.ps1`
> or `scripts\setup-stt.ps1`, because they download and install Python packages / model
> files (PyTorch, Whisper). They are plain, readable scripts that only run `pip` against
> python.org / pytorch.org / PyPI and download the public Whisper model from Hugging Face.
> If Norton quarantines one: open Norton → Security → Quarantine, restore that file (or
> allow that one file / the project folder) — only if you trust where the folder came from —
> then run `setup-lily.bat` again. Skipping `setup-stt.ps1` is safe: Lily still chats and
> speaks with the CPU voice; only speech-to-text is unavailable until you restore it.
> Do not disable your antivirus.
> You do **not** need to run it as Administrator; Windows only asks (UAC) for that one
> firewall rule. Antivirus note: some scanners (e.g. Norton) flag scripts that start
> background programs or write logs — only if you trust where you got this folder, add
> a scan exclusion for it.
>
> The manual steps below do the same things by hand.

**1. Install Node.js and Ollama**, then close and reopen PowerShell.

**2. Install the app's dependencies:**
```powershell
cd "E:\Projects\lily-desktop"   # or wherever you put the folder
npm install
```

**3. Install the CPU voice engine** (PocketTTS — also the automatic fallback when the GPU voice isn't available):
```powershell
python -m pip install sherpa-onnx numpy
```
*(If "python is not recognized", reopen PowerShell, or try `py -m pip install sherpa-onnx numpy`.)*

**4. Set up speech-to-text for the microphone** (one-time; needs internet):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-stt.ps1"
```
This creates the `tts-env` Python environment from `requirements\stt-whisper.txt` and
downloads the Whisper `base.en` model (~140 MB) into `assets\whisper\base.en`. Both are
gitignored: GitHub rejects the 138 MB model file, so setup downloads it instead of the
repo storing it. Skipping this only disables the mic — text chat still works.

**5. Optional — GPU voice engine** (Chatterbox Turbo — richer cloned voice, several-GB
one-time download, best with an NVIDIA GPU):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-chatterbox.ps1"
```
Creates the `tts-env-chatterbox` Python environment from
`requirements\tts-chatterbox.txt` (with CUDA PyTorch). Skipping this is fine — Lily
speaks with PocketTTS (CPU) instead.

**6. Build her personality (the "brain"):**
```powershell
ollama create lily-qwen35 -f Modelfile.lily-qwen35
```
This takes a few minutes the first time — Ollama downloads the Qwen3.5-4B base GGUF
(~2.7 GB, Apache-2.0; from `hf.co/mradermacher/Qwen3.5-4B-abliterated-GGUF:Q4_K_M`) and
bakes Lily's personality into it — then it's instant. You now have a local AI with Lily's
personality baked in. Nothing leaves your PC.

> **Want a different personality or a lighter base?** Each one is a Modelfile in this folder
> (`Modelfile.lily-g4b` is a smaller ~2.5 GB alternative base). Build any of them with
> `ollama create <name> -f <Modelfile>` and switch between them in the app's model dropdown.
> See `docs/personas.md` for how to make your own.

**7. Give her a face and a voice (optional but recommended):**
- Drop any `.vrm` avatar file into `assets\avatars\` — pick it later from her menu, want to make your own custom VRM? I used VRoidStudio to help me
- Drop a short voice recording (`.wav`, 3–10 seconds, no music/noise) into `voices\` —
  she'll clone it and speak with it, want to make your own custom voice I used Voicebox to help me do this

---

## Starting & stopping her

**To start:** double-click **`Start Lily.bat`** (or run
`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-lily.ps1` in a terminal).
It checks that Ollama is running, starts her backend, and opens the app.
A backend window opens — **leave it open** while you're using Lily.

**To stop:** right-click Lily → **Quit Lily**, then press `Ctrl+C` in the backend
window and close it. (Or double-click **`Stop Lily.bat`** — it cleans everything up.)

That's the whole daily routine. One double-click on, one double-click off.

| Double-click | What it does | Runs |
|---|---|---|
| `setup-lily.bat` | One-time guided setup (Node, Ollama, persona model, Python pieces, self-test, optional phone cert) | `scripts\setup-*.ps1` helpers |
| `Start Lily.bat` | Desktop only: starts the backend (HTTP 127.0.0.1:3001) + opens the app | `scripts\start-lily.ps1` |
| `Start Lily Phone.bat` | Phone mode: same backend + HTTPS phone door on 3443 + Docked USB helper + opens the app | `scripts\start-lily-phone.ps1` |
| `Stop Lily.bat` | Closes the app, backend window, stray workers and frees VRAM | `scripts\stop-lily.ps1` |
| `Erase Lily's Memories.bat` | Asks for a typed YES, stops Lily, then wipes memories / chat / diary / logs only | `scripts\erase-lily-memories.ps1` |
| `wireguard-setup.bat` | Optional green-light WireGuard tunnel + QR codes | `scripts\wireguard-setup.ps1` |

The project root keeps **only the `.bat` files** you double-click — every PowerShell script
lives in `scripts\`. Each `.bat` is the shipped launcher (it runs its `.ps1` script in
`scripts\` with `-ExecutionPolicy Bypass`). Local `.lnk` shortcuts (if present) are just
conveniences on the author's machine — they are not in the download. In a terminal, run any
script as `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\<script>.ps1`.

**Phone mode (optional):** the normal `Start Lily.bat` launcher is desktop-only — plain HTTP
on `127.0.0.1:3001`, nothing exposed to your network. To use Lily on your phone as well
(Lily Pocket), start with **`Start Lily Phone.bat`** (or
`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-lily-phone.ps1`) instead.
It opens the same backend plus an **HTTPS phone door on port 3443**, encrypted with a
certificate only your phone trusts:

- **Docked USB:** phone plugged into the PC with USB tethering on → **blue** light (no Wi-Fi,
  mobile data or internet needed — works even in airplane mode)
- **WireGuard tunnel:** `https://10.66.0.1:3443` (green light on the phone)
- **Home Wi-Fi:** `https://<your PC's LAN IP>:3443` (encrypted — yellow light)

Set it up once by running `setup-lily.bat` and answering **Yes** to the phone step, or
manually from PowerShell in the Lily Desktop folder:

```powershell
# 1. Create this PC's private pairing token in tunnel\pairing-token.txt (kept if it
#    already exists; never printed).
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\ensure-pairing-token.ps1"

# 2. Make this PC's certificate + keys (private key + passphrase and the public cert
#    files lily-cert.pem / lily-cert.der go to tunnel\tls\; includes IP SANs for the
#    tunnel + LAN and DNS SAN lily-pc for Docked USB mode; nothing is added to the app)
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\generate-tls-cert.ps1"

# 3. Add the Private-profile firewall rule for TCP 3443 (Windows asks UAC once)
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\add-firewall-rule.ps1"
```

Then install Lily Pocket on your phone and pair it:
- **Install the app:** the prebuilt public APK from the lily-pocket GitHub Releases page,
  or build it yourself in the `lily-pocket` folder with `gradle :app:assembleDebug`
  (Gradle 8.x + JDK 17 or newer). Android will ask once to allow installing unknown
  apps. The APK contains **no token, certificate or PC address**.
- **Copy the public certificate** `tunnel\tls\lily-cert.pem` to the phone (USB is fine).
- Start **phone mode** on the PC, open Lily Pocket and on the "Connect to your PC" screen
  enter (1) this PC's home-Wi-Fi IP (LAN IP), (2) the pairing token from
  `tunnel\pairing-token.txt`, and (3) pick the certificate file you copied. Tap
  **Connect** — the app pins that certificate and keeps all three only on the phone.

**Docked mode (optional, USB cable — no Wi-Fi or data needed):** plug the phone into the
PC/laptop with a data-capable USB cable. In Lily Pocket: menu → Settings → turn on
**Docked mode (USB cable)**. If USB tethering is off, your phone's tethering screen opens —
turn **USB tethering** ON and come back (or tap the amber waiting pill: "Docked mode on ·
USB tethering off — tap to turn it on", or "Docked mode on · plug in the USB cable to
dock" when unplugged). The dot turns **blue · Docked** within a few seconds; chat, voice and
mic all work with Wi-Fi and mobile data off — even with the PC's Wi-Fi off, and even in
airplane mode with USB tethering on — and your phone charges while plugged in. The blue
**· Docked** badge only shows while the cable link is actually verified; unplug the cable
and the light drops to **reconnecting** at once and falls back to WireGuard / home Wi-Fi, or
offline (red) if neither exists — never plaintext. Docked mode stays on so she re-docks
automatically next time you plug in. Android doesn't let apps flip USB tethering themselves,
so that one switch is yours; the app just opens the screen for you.
On Windows the phone's USB network often starts as Public; `Start Lily Phone.bat` (or
`scripts\docked-network.ps1`) asks for UAC once and marks **only that USB adapter** Private
so the existing Private-profile firewall rule applies. Tested on Samsung Android 16
(including airplane mode). BlackBerry KEYone (Android 8.1): the app pairs and runs and
recognizes the KEYone's CDC-NCM `ncm0` tether interface, and its amber waiting pill opens
the tethering screen directly — but Docked needs a Windows CDC-NCM driver for the KEYone
(the test PC's Windows 10 had none bound — Device Manager showed "CDC NCM" Code 28 → no
USB network adapter).

If your PC's LAN IP changes or you move to a new PC, run `generate-tls-cert.ps1 -Force`,
pick the new certificate in Lily Pocket (menu → Connection → Pairing…) and restart phone
mode. If you set up your PC before Docked mode existed, do the same one-time cert refresh
so the new certificate carries the `lily-pc` name. Never share your live token or the
`tunnel\` folder.

**Optional — WireGuard tunnel (green light at home and away):** install WireGuard for
Windows from <https://www.wireguard.com/install/> (open it once), install the official
WireGuard app on your phone, then double-click **`wireguard-setup.bat`**. It makes fresh
keys for this PC + phone, writes the configs and a Home / Away QR code page into the
gitignored `tunnel\wireguard\` folder, opens that page in your browser, and offers to
install the PC tunnel service plus Private-profile firewall rules (TCP 3443 + UDP 51820)
through one UAC prompt. If an old `lily-pc` tunnel from another folder exists, the helper
asks (default Yes) to switch it to the new setup, and at the end it verifies the running PC
tunnel matches the keys in `tunnel\wireguard\`. `scripts\start-lily-phone.ps1` checks the tunnel
again at launch. Scan the QR codes in the phone app: **Lily Home** works on your
home Wi-Fi with no router changes; **Lily Away** works on cellular data after one router
port-forward (UDP 51820 → your PC's home-network IP). Full walkthrough, router steps, and
troubleshooting: `lily-pocket\WIREGUARD-SETUP.md`.

---

## First launch: making her yours

When she first appears on your desktop:

1. **Right-click Lily** → **Avatar** → pick your VRM (or *Choose VRM…* to browse)
2. Right-click → the model picker → choose your personality model (e.g. `lily-g4b`)
3. In the chat window's settings → pick your voice from the `voices\` dropdown
4. That's it. Talk to them. They remember.

Your choices (avatar, model, voice, window position, size, lighting) are saved automatically
and survive restarts.

---

## What she can do

Right-click Lily for the full menu. The highlights:

- **Pose** — Stand, Sit, Seiza, Lounge, Thinking, Casual Lean, Hands Behind Back,
  Hugging Knees, Reading, Journaling… or **Free Spirit** (they pick for themselves)
- **Mood** — Neutral, Happy, Relaxed, Sad, Surprised (they also react to your messages on their own)
- **Mode** — Normal or Orbiting (drag their hands to turn them; reset turn / reset head)
- **Lighting** — Dim, Cozy, Normal, Bright or Very Bright (dimmer keeps the face inside a moody
  background; brighter suits the plain gradient; remembered across restarts)
- **Focus Mode** — pomodoro study timer with spoken announcements + a day-streak counter
- **Their own thoughts** — toggle whether they share what's on their mind (follow-ups, musings, idle glances)
- **Their personality (Prompt)… / Remind-me clipboard…** — edit the shared prompt and notes
- **Open Diary** — one line a day, in their own words
- **Size** — Tiny through Huge, or Ctrl+scroll for fine control
- **Always on Top / Reset Position / Show Chat / Quit Lily**

Drag her anywhere. Drag her hands to turn her; drag her head to turn/tilt it.
Tap her head and she giggles.

---

## Where her stuff lives

Everything she creates stays in the `data\` folder (never uploaded anywhere):

| File | What it is |
|---|---|
| `data\memory.json` | Facts she's remembered about you |
| `data\chat-history.jsonl` | Your conversations |
| `data\diary.md` | Her daily diary entries |
| `data\study.json` | Your Focus Mode streak |
| `data\settings.json` | Your saved preferences |

**Want a fresh start?** Double-click **`Erase Lily's Memories.bat`** (or run
`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\erase-lily-memories.ps1`; or just
delete `data\memory.json`). It asks for a typed YES and stops Lily first.
She'll meet you anew — no grudges, no baggage.

---

## Troubleshooting

**She's not talking.**
- Check the mute toggle in the chat window
- Is the backend window open? If not, run `Start Lily.bat` again
- GPU voices need the Chatterbox worker; if it's missing, she falls back to PocketTTS automatically
- If the chat says `sherpa-onnx is not installed` (the CPU voice), run
  `python -m pip install sherpa-onnx numpy` (or re-run `setup-lily.bat`) and restart the backend

**She can't hear me (microphone / speech-to-text).**
- Run `setup-lily.bat` again (it finishes with `scripts\setup-stt.ps1`), or run
  `powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-stt.ps1"` directly.
  It installs the `tts-env` packages and downloads the Whisper model (~140 MB) once.

**The model I built isn't in the dropdown.**
- Restart the app — the model list refreshes on launch
- Verify it exists: `ollama list`

**She's slow / the first reply took forever.**
- The first voice synthesis loads the TTS model onto the GPU (~15 s, once). After that she's fast
- If Ollama and the voice engine are fighting for VRAM, close other GPU-heavy apps
- **Voice times out after a long chat reply?** On a 6 GB GPU, Ollama can still be holding
  the VRAM when the voice request starts. Wait a few seconds and try again, use a smaller
  model, or let the fallback voice (PocketTTS, CPU) handle it — this is GPU contention,
  not a crash

**My antivirus (e.g. Norton) flagged Lily.**
- Likely a behavioral false positive: the launchers start background Node/Python workers
  and write `backend-err.log`, which looks like a suspicious pattern to heuristic engines
  (no executable involved). Check the detection name; if you trust where you got the
  folder, add a scan exclusion for just this folder. Never turn off real-time protection
  globally. `setup-lily.bat` can trigger the same warning.
- If Norton quarantined `scripts\setup-stt.ps1` (speech-to-text installer) or
  `scripts\setup-chatterbox.ps1` (optional GPU voice): restore that file from
  Norton → Security → Quarantine / allow that one file, then re-run `setup-lily.bat`.
  You can skip `setup-stt.ps1` — text chat and CPU voice still work; only mic
  transcription needs it.

**The phone app can't connect / shows a certificate or SSL error.**
- Make sure phone mode is running (`Start Lily Phone.bat`) — the desktop-only `Start Lily`
  does not open port 3443. The backend window should say it is listening on HTTPS 3443
- On home Wi-Fi, the phone uses the **yellow** (LAN) door; with WireGuard on, the **green**
  (tunnel) door. Red means neither door answered
- If your PC's LAN IP changed, or you generated a new certificate, open Lily Pocket →
  menu → Connection → Pairing…, enter the new IP and pick the new certificate, then tap
  Connect (no rebuild needed)
- The firewall rule must allow TCP 3443 on the **Private** profile (the setup step does
  this); check with `netsh advfirewall firewall show rule name="Lily phone door (HTTPS 3443)"`
- With WireGuard on (green expected) but the tunnel never connects: read the phone-link
  check that `Start Lily Phone` prints at launch; run `wireguard-setup.bat` again and
  answer Yes (the default) to reinstall or switch the PC tunnel so it matches the QR
  codes in `tunnel\wireguard\`; on cellular, check the router's UDP 51820 forward and that
  your home WAN IP matches the Away QR endpoint (see `lily-pocket\WIREGUARD-SETUP.md`)

**"renderer gone: crashed" in the log after I quit her.**
- Normal. Force-closing the app always logs that. It's a shutdown signature, not a bug

**More detail?** `docs\usage-guide.md` is the full runtime reference, and
`docs\architecture.md` explains how she's built under the hood.
