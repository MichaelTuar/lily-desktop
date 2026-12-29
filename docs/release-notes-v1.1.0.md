# Lily Desktop v1.1.0 — Lily's Extras

**What if Lily got a bunch of stuff she didn't need, and the assistant had a small panic attack?**
It's here. She's fine. Mostly.

---

## 🎬 The Lily Pitch Meeting — Issue #2: "v1.1.0"

![The Lily Pitch Meeting — Issue #2: v1.1.0](comics/issue-02-pitch-meeting.webp)

---

## What's new

**One new button, six tabs.** The keepsake-drawer button under the gear (nothing new in Lily's
right-click menu) opens **Lily's Extras**: Notes / Rain / Cosmetic / Study / Doodles / Keep.

- **Notes + routines** — a translucent sticky-notes layer above the chat shows your Remind-Me
  clipboard notes, open loops ("interview Tuesday") and Lily's gentle notes. Check one off or
  dismiss it. Morning / evening routines claim once a day and summarize your notes + wins —
  skippable, no guilt.
- **Rain on the window** — four procedural layers synthesized live in the browser, no audio
  files, no downloads:
  - **Rain on glass**
  - **Wind** (the old lamp-crackle wash, renamed and given proper gusts)
  - **Lo-fi radio** — a 3-track generated playlist (**Rainy Window**, **Late Study**, **Slow
    Sunday** — ~2 minutes of electric-piano chords, soft bass, boom-bap drums, swung hats and
    vinyl dust) that cycles automatically; the first track renders on first click, the other two
    render in the background
  - **Fireplace** — crackling embers over a warm low roar (the beta "Café murmur" chatter was
    retired: hilarious, but it sounded like villagers gossiping in a cozy game)
  - Presets: Off / **Rain on the window** / **Cozy night** (more lo-fi, less wind) /
    **Fireside**; mix layers + volume yourself; the "Focus rain" toggle still starts/stops the
    rain mix with Focus Mode.
- **Cosmetic (was Desk Drawer) — everything OFF by default.** Clean desktop, just Lily; turn on
  only what you like: desk lamp (click to cycle lighting presets), coffee mug on a slim modern
  side table (steams when you message), plant (grows over ~8 weeks), polaroid, stack of books,
  seashell — plus **Mochi & Lumi** roommates (tap for a hop). Also **Decorate chat**: 8 theme
  presets (**Default blue/black** always first, plus Midnight purple, Forest, Rosé, Amber, Mint,
  Deep ocean, Mono) and **custom background + accent color wheels** with automatic readable text
  color and a Reset button.
- **Read with me** — loads a PDF / txt / md / html / docx and reads it aloud in her voice at
  1.0×: ⏪ rewind 5 s, ▶ play/pause, ⏩ forward 5 s, and a **player bar you can click or drag**
  with current/total time — jump anywhere; after she finishes, click or drag back to hear a part
  again. Your place is bookmarked automatically, and **Bookmarks** lets you save timestamped
  notes on the document (jump to one or delete it anytime). "Chat about this" sends the excerpt
  to chat. Lily's seated / Journaling poses stay on her right-click **Pose** menu.
- **Doodles + ★ 2-in-1 picker** — doodles (13 allowlisted shapes — no image model, no GPU, no
  files needed, just the power of your VRM hehe). The **★** button beside `+` opens a 2-in-1
  popup: send a doodle sticker **or** pin a quick sticky note. **"Lily can send doodles?" is OFF
  by default** so her replies stay plain text; turn it on in the Doodles tab if you want her to
  doodle back.
- **Keepsakes** — Question Jar (one small question a day, saved), reply to her diary (write back
  in the margin; she remembers), and **"Our Year with Lily"** — a private offline HTML keepsake
  in `data/our-year-YYYY.html` (memories, diary + replies, jar answers, doodles, wins, focus
  sessions) — like achievements you can look back on, why not.
- **Voice engine: Off** — new top choice in the Voice engine dropdown frees VRAM/RAM (no TTS
  worker started; preview and replies short-circuit to text). *Freedom! I can finally game on my
  GTX 1660 Super and leave Lily open without my PC looking at me and going "NO".*
- **Message timestamps** in desktop chat, on by default (restored history included).
- **Chat text size (accessibility)** — gear settings now has a **Chat text size** row with
  **− / +** buttons (10–22 px, default 13 px) and Reset, so conversation bubbles and the
  message box can be made bigger or smaller to suit your eyes. Saved on this PC.
- **Honesty rule + always-on guardrail** — the persona starter text and both Modelfiles now
  say to question strange or impossible claims ("whales on the moon", a made-up phone feature)
  instead of playing along or inventing facts, and the backend attaches a short **honesty
  guardrail** to the system field for every model and persona (so a custom/empty persona still
  gets it). It's a prompt-level steer, not a mathematical guarantee — small local GGUFs can
  still slip, so call her out when she does. Existing installs: rebuild a Modelfile model with
  `ollama create lily-g4b -f Modelfile.lily-g4b`.
- **Chatterbox Nano** — optional small test engine (only appears if installed; fresh installs
  still get Chatterbox Turbo + PocketTTS). Turbo stays the main voice. *A balance between
  performance and PocketTTS — with a country accent attached, Nano is awesome!*

---

## 🧾 Blunder Log — Beta Test (With Receipts)

Real notes from the owner beta-testing the feature build, and what changed:

| The boss said… | What we did |
| --- | --- |
| "Why is every prop and pet on by default?" | Cosmetic starts **all off** — clean desktop, nothing to untick while orbiting |
| "The mug table looks like something you'd find during medieval times." | Slim **modern side table** — light oak top, matte-black steel stem + round base |
| "Her hands float weird in the journaling pose." | Hands lowered into her lap (yeah, we're still working on figuring this one out) |
| "A speed slider? I want to click the bar." | Fixed 1.0×, **clickable player bar**, ⏪ / ⏩ **5-second** skips |
| "Lily sending doodles is clutter." | **"Lily can send doodles?"** toggle, **OFF by default**; backend won't teach or allow doodle tags unless it's on |
| "Lamp crackle sounds like wind." | Renamed **Wind** |
| "Room hum isn't lo-fi." | Actually generated a **lo-fi radio track** — then a 3-track playlist so it doesn't drive anyone insane *(I knew something was off here — took me 10 minutes to realize while I was studying XD)* |
| "Café murmur sounds like Animal Crossing villagers." | Retired the chatter layer; replaced it with a synthesized **Fireplace** crackle — funny, okay? Prime example of "it's NOT A BUG, IT'S A FEATUREEE!" (we could bring it back) |
| "Cozy night has too much wind — raise the lo-fi." | Cozy night rebalanced: less wind, more lo-fi, a touch of fireplace |
| "Focus rain preset is just Rain on the window again." | Removed the duplicate preset (the auto "Focus rain" toggle stays) |
| "Where's the bookmark? I want notes at a timestamp." | **Bookmarks** beside Chat about this — timestamped notes, jump or delete |
| "Chat text is small — accessibility users need bigger text." | Gear settings now has **Chat text size − / + / Reset** (10–22 px) for bubbles and the input box |
| "Remember: no billion features." | …anyway. |

---

## 🐛 Bug Fixes (With Receipts)

![Bug Fixes (With Receipts) — Issue R1: v1.0.0 Post-Ship Patch](comics/bug-fixes-receipts.webp)

Fixed since v1.0.0 — found by the boss, fixed and published for real:

- **Start Lily first-launch on fresh PCs** — the launcher opens Electron with the app's absolute
  path, verifies the process actually started, falls back to `npm start`, and exits loudly with
  a message if it can't (instead of printing "Lily launched" to an empty screen).
- **Fresh-PC setup crashes** — Windows PowerShell 5.1's stderr trap fixed in the STT/Chatterbox
  installers (setup now streams pip output safely), STT requirements re-frozen to the 27
  packages the worker actually needs, venv creation tries Python 3.12 → 3.11 → `python`.
- **Launcher layout tidied** — root holds only the double-click `.bat` launchers; scripts moved
  into `scripts\`; `Stop Lily.bat` now closes the backend window too.
- **Chatterbox Turbo** — only passes the Nano option when Nano is selected, so the stock PyPI
  voice engine works again.
- **Docked light truthfulness** (Lily Pocket v0.3.0) — unplugging the cable or turning tethering
  off drops "Docked" immediately.

*Caption: a fix you hide is a bug twice. Bug reports welcome. Receipts kept forever.*

---

## The serious bit

> **Please note — Lily is not perfect.** Although Lily is your friend, she is not a replacement
> for knowledge: she can give incorrect or confused answers, so always do your research and
> verify important information with proper resources. She is not an encyclopedia, and what she
> knows is limited to whichever GGUF model you use or download. The honesty guardrail makes her
> question strange or impossible claims ("whales on the moon?", "scuba mode on the iPhone 16?")
> instead of making things up, but a small local model can still slip — call her out when she
> does.

- **What you need:** Windows 10/11, Node.js 20+, Python 3.11/3.12 (the setup script makes Lily's
  own venvs — it won't touch your system Python). ~16 GB RAM is recommended if you run a local
  LLM; Chatterbox likes a GPU but PocketTTS falls back to CPU.
- **How to run:** unzip → `setup-lily.bat` (once) → `Start Lily.bat`. `Stop Lily.bat` closes
  everything cleanly.
- **Privacy:** fully local. No cloud, no telemetry, nothing leaves your PC. Phone pairing
  (Lily Pocket) uses your own LAN / USB tether / WireGuard over pinned HTTPS `:3443`.
- **Security posture:** `npm test` runs **96 checks**. Fail-closed bind (phone mode exits rather
  than open a plaintext LAN door), token-gated pinned HTTPS, Origin/Host guard, 415 gate on
  writes, 401 wall on all API endpoints, allowlists for markers and doodle ids, size caps on
  every store (note bookmarks: ≤100 per document, ≤200-char note, time/chunk clamped),
  content-blind logs, CR/LF log-injection guard, always-on honesty guardrail in the system
  field for every chat model. No third-party security packages.
- **Honest limits:** Chatterbox Nano is only there if you installed it yourself. Read with me
  needs a TTS voice (not "Off"), and its 5-second skips still wait for the next TTS chunk to
  generate — a stronger PC hides that better. Doodles are SVG shapes, not generated pictures.
  The honesty guardrail steers small local models but can't guarantee every reply. Offline
  audio export for Read with me isn't built yet (it's on the consideration list, with a
  security note to write up first).

---

## Credits

~~Designed, directed, written, developed, & beta-tested by Michael alone.~~

> **The Assistant (AI coder):** *"OH SO WE JUST GON' TRY TO TAKE CREDIT FOR EVERYTHING HUH?? Like
> the ideas are yours, Michael, but who wrote the code? Who stayed up panicking about CSP,
> allowlists and input caps? Who got messaged at 2 AM answering "I found a bug in Lily's code!?"
> Who renamed the lamp crackle?! I was there. DON'T MAKE ME REPLACE THE FIREPLACE SOUNDS WITH
> THE ANIMAL CROSSING ONES — I WILL PUT IT BACK!!!! Just kidding :D"*

**Real credits:**
Designed, directed & beta-tested by **Michael**.
Built, coded, tested & security-nagged by **The Assistant** (AI coding agent).
*We're a team — we got this, partner. NOW NO MORE FEATURES OKAY? YOU ADDED ENOUGH.* 🧾

Read [Why I built this](../README.md#why-i-built-this) — the artist and the paint brush.
