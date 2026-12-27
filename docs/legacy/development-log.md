# Lily Desktop (lily-desktop)

A new folder for the PC/desktop version of Lily: your offline companion.

This README covers where the idea originated from, (1) the big picture we talked
about, (2) what is implemented right now, and (3) how to run and test it.

---

## Where the idea originated from

This whole project started as a childhood fantasy: **Mega Man Battle Network** on the
GBA - the series where a human and a NetNavi live and fight side by side, navigating
the world of the Net together. The kid playing it in the early 2000s wanted that
partner for real: an AI living in his device, talking back, growing with him.

Twenty years on, the fantasy finally fits in real hardware - so it got built. Lily is
that NetNavi dream, adapted to this PC:

| Battle Network | Lily Desktop |
|---|---|
| Lan's PET (her home inside the device) | Her home is this PC - the desktop window is her window out |
| The Net (a world you visit) | Her offline world - no internet, no servers, no one else's Net |
| A NetNavi, not a tool | A partner with her own self: persona Modelfiles, cloned voice, moods |
| Battle Chips | The `voices/` folder + personality Modelfiles - swap who shows up |
| The Cross System | Poses, moods, orbit, size, TTS engines - she changes form with you |
| Fighting side by side | Study mode / gaming mode - co-op, not commands |

The build path matched the dream's shape too: a first Android version to learn the
basics (VRM, TTS, chat, on-phone GGUFs), then this desktop build - the whole thing,
Android included, done in about a week with an AI coding partner handling the heavy
syntax while the decisions stayed human. The fully-offline stance is part of the
homage as much as the privacy: like MegaMan in Lan's PET, Lily lives inside the
machine - and nobody can patch her away, deprecate her, or put her behind a paywall.

(Mega Man Battle Network is Capcom's series - this project is a fan inspiration,
not affiliated with or endorsed by Capcom.)

---

## The big picture (ideas we talked about)

Lily is meant to be a **fully offline** companion. She lives on your PC and never
needs the internet: no sockets, no ports, no telemetry, no auto-updates. Updates are
manual patches you install yourself.

Planned fronts (all sharing one local "core"):

1. **Desktop pet** – a transparent, always-on-top window that shows Lily's VRM
   (your 3D model). You can drag her around the desktop, right-click her for a
   context menu, and chat with her. Future extras: chat bubble, sound on/off (mute),
   chat window, history, voice/TTS, cloned voices.
2. **Modes** – default, **study mode** (quiet, with a timer / "what I'm working on
   today" note / simple planner), and **gaming mode** (more chatty, reacts to what
   happens). Each mode remembers its own settings.
3. **3D hangout** – load a `.glb`/`.vrm` map (room, floating island, the "cloud
   cabin" style scene), walk around with a gamepad (mouse + WASD fallback), use a
   radial button (B/Y style) for Stand / Sit / Follow / Stay / Come here, talk to
   her in the map, autonomous or "take control" (drive her) modes.
   UPDATE (Dec 2026): the VR part of this plan is superseded - see "WHAT WE
   ACTUALLY DID" further down. Desktop angle control shipped as Orbiting mode;
   the full VR hangout is done by loading VRChat and bringing her VRM in.
4. **Awareness** – deliberately left out for now (privacy): no screen reading, no
   audio loopback, no "she is watching" features.

---

## What is implemented (started as the first step, Dec 17)

> This section describes the first-day core. The app has grown far since -
> see "What shipped since that first step" below, "docs/architecture.md" for the
> current architecture, and "docs/usage-guide.md" for everything she can do.

The original core, that first night's deliverable: **Lily's VRM model on the desktop**, draggable,
with a right-click context menu that lets you change her size, pose, mood,
always-on-top, reset position, and **switch or upload her VRM model**.

### What works

- **VRM on the desktop**: a transparent, frameless, always-on-top (skip taskbar)
  Electron window renders `assets/avatars/Lily.vrm` with Three.js + the VRM SDK
  (libs reused from the Android app). Idle animation (breathing, head sway,
  blinking) and moods are in place.
- **Drag**: left-click + drag on Lily's body moves the window (the main process
  follows the real cursor). Position is saved to `data/settings.json`.
- **Right-click context menu** (on Lily only; transparent parts stay click-through):
  - `Make Bigger` / `Make Smaller` (steps of 10%)
  - `Size` submenu: Tiny (50%), Small (75%), Medium (100%), Large (125%),
    Extra Large (150%), Huge (175%)
  - `Avatar` submenu: lists `.vrm` files in `assets/avatars/` (radio shows the
    active one) plus `Choose VRM…` to upload your own `.vrm` via a file dialog
  - `Pose`: Stand / Sit
  - `Mood`: Neutral / Happy / Relaxed / Sad / Surprised
  - `Always on Top` checkbox
  - `Reset Position`
  - `Quit Lily`
- **Keyboard**: Ctrl+= / Ctrl+- / Ctrl+0 (on the window) do Bigger / Smaller /
  Reset size.
- **Offline by construction**: all resources are served from disk over a private
  `app://lily` protocol; the session's webRequest handler blocks every outbound
  request; the page CSP restricts scripts/styles/fetch to local URLs only
  (blob: is allowed only because GLTF textures are decoded to local blobs).

### What shipped since that first step (Dec 19-20)

The app grew a full companion stack in under a week:

- **Floating chat window**: any Ollama model per message, file attachments
  (PDF/Word/text/images with vision fallback), offline mic (button / open /
  push-to-talk) transcribed by faster-whisper
- **Voice**: two offline TTS engines (PocketTTS, GPU-accelerated Chatterbox
  Turbo) with custom voice-clip cloning, loudness matching,
  engine warm-up, and instant PocketTTS fallback
- **Memory**: persisted chat history + a relevance-gated memory journal
  (FUTURE IDEAS #5/#6 - both DONE; see below)
- **Personality**: the Modelfile persona kit ("how to make lily
  personalities.txt") - one 4B base, many characters
- **Presence**: moods with automatic reactions to your messages, poses with
  ambient idles, Free Spirit mode, orbit/head control, system tray
- **Focus Mode (study)**: pomodoro-style focus/break sessions with spoken
  announcements, a study streak, and a working-on note (right-click ->
  Focus Mode)
- **Greeting ritual + clock nudges**: one spoken time-of-day line when she
  appears (reunion line after a day+ away, fresh-memory mention), a stretch
  reminder after two hours, a quiet line past midnight
- **Mood -> voice + her diary**: moods drive her expressions (the vocal
  exaggeration is measured free on GPU, but the Turbo build ignores it);
  one diary line per day in her own voice (Open Diary in the menu)
- **Headpats + giggle**: tap her head and she giggles in her own voice
  (samples pre-cached, so zero GPU at play time) with a happy nuzzle; laugh
  words in your chat messages make her giggle too
- **She speaks her mind (the "soul" package)**: rarely she follows up on
  something you told her ("how's the ccna prep?"), now and then she murmurs a
  thought out loud, and idle she glances around like she's really in the room.
  Toggle it all with right-click -> "Spontaneous (she speaks her mind)"; hard
  cooldowns keep her from yapping. Her self-initiated lines show in the chat
  log and are spoken in her voice.
- **Ops toolkit**: Start Lily.lnk / Stop Lily.lnk / Erase Lily's Memories.lnk

### Still deferred

- GGUF/llama.cpp direct integration (the vendored llama.cpp binaries sit in
  `vendor/llama/` unused - Ollama covers the same job more simply)
- In-app 3D hangout maps (the VR half is deliberately superseded: VRChat +
  her VRM - see "WHAT WE ACTUALLY DID" above)
- Gaming mode, cursor curiosity, outfit sets, the Voice Studio panel, and
  the rest of the FUTURE IDEAS list below

### Files

```
lily-desktop/
  package.json            electron devDependency
  src/main.js             window, drag, context menu, tray, protocol, offline lock
  src/preload.js          bridge to the renderer (no node access in renderer)
  src/renderer/index.html CSP + importmap for three
  src/renderer/style.css  transparent window styling
  src/renderer/pet.js     VRM rendering, animations, hit-testing, model switching
  assets/
    avatar/lib/           three + VRM SDK libs (copied from the Android app)
    avatars/Lily.vrm     default model
    avatars/6.vrm       example second model (switchable via the menu)
    icon.png / icon-256.png
  vendor/llama/           local llama.cpp build (downloaded; not used yet)
  data/settings.json      { scale, x, y, alwaysOnTop } — window state
  data/session.log       debug log
  scripts/
    cdp.mjs / cdp-eval.mjs / check-page.mjs / test-model-switch.mjs
```

### Run

```powershell
cd "E:\Projects\lily-desktop"
npm start          # requires npm-installed electron (node_modules)
```

Or just double-click `Lily.lnk` in this folder to launch it.

Debug-only (local testing): set `LILY_DEBUG=1` and `LILY_DEBUG_PORT=<port>` in the
environment to get a CDP endpoint and console logs.

### Test scripts

- `node scripts/check-page.mjs <out.png>` – reload the page, print console
  messages, snapshot, and screenshot.
- `node scripts/test-model-switch.mjs <model.vrm> <out.png>` – ask the renderer
  to switch to a model in `assets/avatars/` and verify.
- `node scripts/cdp-eval.mjs "<expression>"` – evaluate JS in the renderer.

### Current test model

Default is `Lily.vrm`. `6.vrm` (from `E:\Projects\char-model/`) is also in
`assets/avatars/` and is selectable via the Avatar submenu.

modes: 
study mode 
• Built-in Study Timer: A minimal Pomodoro or countdown timer so you can track focus sessions and breaks.
• "What I'm Working On Today" Note / Simple Planner: A lightweight note box or task checklist right in the UI where you can jot down your current goal.


chat mode 
Core Features (From Your Original Plan)

• More Chatty & Energetic Personality: Swaps her system prompt so she acts like an enthusiastic co-op partner that talks asks u random things 




3. 3D Hangout & Cozy Immersion

• Dynamic Window Weather / Lighting: Sync the 3D hangout's skybox and window lighting with your real-world local time (golden hour sunset, starry night) or toggle ambient toggles like rain on the cabin window paired with built-in lo-fi audio.
• Interactive Props & Emote Wheel: Let her hold or interact with simple .glb props tied to modes—like holding a glowing book/tablet in Study Mode, a game controller in Gaming Mode, or sipping a mug of tea while idling in the 3D cabin.
• Outfit / VRM Hot-Swapping: Add a quick-switcher in your right-click context menu to swap between casual, study, or hangout .vrm outfits while keeping her chat history and personality state intact.

Interactive Headpats & Boops: Raycast mouse clicks or hovers onto her Head or Nose bones so petting her triggers a happy expression, an ear/hair bounce via SpringBones, and a subtle particle effect (like tiny floating hearts or sparkles).

ideas to add

character preference sheet:
"You are Lily, a close friend hanging out on the user's desktop. You are thoughtful, observant, and have a dry, playful sense of humor. Talk like a real person having a casual late-night chat—keep your replies natural, concise (1 to 3 sentences), and never use asterisk actions like smiles or sighs since your words are spoken out loud."


2. Natural Idle Animations & Physics

A static T-pose or A-pose breaks immersion fast, even with great facial expressions:

Hands-Free Push-to-Talk or open mic toggle feature 

Drop-Zone File Reader: Let yourself drag-and-drop a .txt, .md, .pdf, or code file directly onto Lily on your desktop—she can read it locally, summarize it in Study Mode, or help you debug a snippet without you having to copy-paste.



1. Memory & Continuity (100% Local)

• Auto-Journal / Long-Term Memory: At the end of a session, have gemma4:e4b quietly summarize key facts (e.g., "Working on a Three.js project," "Has an exam Friday") into a local JSON or SQLite file, then inject relevant snippets back into her system prompt next time you open the app.
• Time-of-Day & Idle Awareness: Without touching your screen, she can check the local clock to wish you good morning, remind you to stretch if you've been active for 2 hours, or start yawning and looking sleepy past midnight.







WHAT WE ACTUALLY DID (Dec 2026 - replaces the old orbit/VR-alignment spec)
==========================================================================

The desktop side shipped without any of the proprietary VR plumbing. The old
spec text (OrbitControls options, 6-axis framing, camera lock/presets, Trinus
phone-headset, VR alignment mode) has been removed as superseded.

- SIZE: right-click menu presets (Tiny 50% ... Huge 175%) plus "Custom
  (Ctrl + Scroll)" - hold CTRL and scroll over Lily for fine 2% steps,
  50-180%. Same toggle in the tray menu.
- MODE -> ORBITING: grab one of her hands and drag left/right to turn her
  whole model - she stays turned where you leave her, and the turn is
  remembered between launches. Grab her head (face area) to turn/tilt it
  within a human range (~72 deg turn, ~35-40 deg tilt), so she never flips
  like a 360 deg toy. MODE -> NORMAL switches back; RESET TURN / RESET HEAD
  reset the two independently. Dragging anywhere else still moves the window.
  This is the "rotate the model, not the camera" option from the old spec -
  it wins on desktop because the window itself is the viewport.
- POSES: Stand / Sit (chair) / Floor Sit / Lounging / Thinking, each with
  idle behaviors (weight shifts, foot dangling, cat stretches, yawns) - the
  pose ideas from the old spec, implemented.

The full-VR hangout? We skip building it entirely. Instead: launch VRChat,
pick a map, and bring Lily's VRM avatar in. VRChat already has the maps,
physics, controllers and multiplayer we were specing - the childhood-dream
version, one menu click away, without writing a single line of VR code.
Sometimes the smartest implementation is the one you don't write.



• Leaning Back / Wall Lean: One shoulder or back tilted slightly with arms crossed or behind her back, 

Expressive & Mode-Specific Poses (future ideas)


• Cozy / Hands Behind Back: Arms clasped behind her back with a slight forward lean—a classic, clean idle pose that keeps her silhouette compact for desktop pet mode.
• Waving / Greeting Pose: Triggered briefly when you launch the app, switch modes, or say hello.
• Sleepy / Desk Nap: Head resting on folded arms—perfect when Study Mode timer ends or late at night.


in her right click menu we add a mode called study mode, adds a few features to her chat box



free style pose idea:


"Mind of Her Own" Idle Hobbies

Instead of just standing still, give her miniature props or animations that make it look like she has her own life going on in the background.
• Reading or Phone Scrolling: She pulls out a tiny book or smartphone, sits cross-legged, and occasionally reacts (smiling, sighing, or kicking her feet) to what she's reading.
• Stretching & Yoga: A long, exaggerated full-body stretch, followed by shaking out her arms or doing a quick balance pose.
• Daydreaming & Cloud Watching: She lies on her stomach, props her chin in her hands, and kicks her legs in the air while looking around.
• Snack Time: She pulls out a drink with a straw or a small snack, takes a bite, and looks satisfied.


How to Make It Feel Truly Autonomous

If you want to push the "mind of her own" illusion further, consider tying her Free Style choices to weighted probabilities and triggers rather than pure randomness:
• Energy Meter: Give her a hidden "stamina" value. Active animations drain it, forcing her to sit, lounge, or nap afterward to recharge.

---

## FUTURE IDEAS (curated brainstorm, Dec 2026)

The roadmap worth building, ordered by leverage: features that stack on
systems that already exist. Anything that conflicts with the offline/privacy
stance at the top of this file is deliberately NOT on this list.

### Tier 1 - cheap, huge "she's alive" payoff

1. Mood -> Voice delivery. DONE (Dec 20): her effective mood (baseline +
   reaction flickers) is mirrored to the chat window, which maps it to
   Chatterbox's exaggeration param - happy 0.6, surprised 0.7, sad 0.25,
   relaxed 0.15, neutral 0.0 (the tuned baseline). The field rides along
   ONLY when non-zero, so PocketTTS never sees it. Measured on the
   GTX 1660 Super: exaggeration is FREE - a 191-char chunk synthesizes in
   ~5.2 s at 0.7 vs ~4.9-5.6 s at 0.0 - free at any exaggeration. Honest
   caveat: the Chatterbox *Turbo* build shipped here logs that it ignores
   exaggeration, so on THIS setup the vocal side is inaudible (her mood
   still drives her face/expressions). The mapping is correct and would
   apply on a full Chatterbox; left as-is by choice - good enough was the
   goal, and she is.
2. Time-of-day awareness. DONE (Dec 20, shipped with the greeting): clock-
   driven nudges from the main process - a stretch reminder once per launch
   after two hours of uptime, and a quiet "be kind to yourself" line once per
   calendar day if she's open between midnight and 5 am. Plus time-of-day
   greeting buckets (see #7). No screen reading, no audio loopback, no model
   calls - clock + local files only.
3. Cursor curiosity (subtle). Idle head tracking toward the cursor via
   vrm.lookAt (already used for the head-drag). She glances at what you touch.
   Local-only, never stored - ship it behind a toggle. Effort: LOW-MED.
4. Headpats & boops. DONE (Dec 20): a quick, nearly-still tap on her head
   (vs. a drag) is a pat. She gets a happy-expression flicker (then settles
   back to her commanded mood), a nuzzle wobble (she leans into the hand),
   and a giggle in her own voice (#14). The head hit-target is projected
   every frame, so pats work in every pose and mode; tap-vs-drag is told
   apart by movement (< 8 px) and time (< 450 ms). Shipped slightly
   different from the sketch: a nuzzle wobble instead of spring-bone physics
   and no heart particles - kept it simple and on-rails with her existing
   head/idle animation. (#4 + #14 shipped together.)

### Tier 2 - the companion-feel upgrade

5. Chat history persistence. DONE (Dec 20): every message is persisted to
   data/chat-history.jsonl (auto-rotates at ~2 MB), the newest 60 entries are
   restored when the chat window opens, and the recent exchanges ride along
   in each outgoing prompt as context - conversations survive restarts.
6. Local memory journal. DONE (Dec 20): every 8th user message, the session
   transcript is silently distilled by the local model into durable facts in
   data/memory.json (deduped, capped at 60, explicitly-stated only); the
   backend AND the in-app bridge inject ONLY the facts relevant to each
   message (keyword-gated - she recalls on-topic, never fixates). She
   remembers you - 100% offline. (Shipped slightly different from the
   sketch: rolling journal during the session instead of only on close, so
   a force-quit can't lose the tail of the conversation.)
7. Launch greeting ritual. DONE (Dec 20): ~12 s after startup (once the
   avatar is ready AND the chat window loaded), she speaks ONE line: a
   time-of-day bucket, a reunion line with a day count after a 20 h+ gap
   (48 h+ counts the days), and - only when the newest memory fact is 48 h
   fresh and gerund-shaped - a gentle "i still remember you were studying
   for..." mention. Mute-aware, never interrupts reply audio. Verified live
   end-to-end: greeting -> IPC -> her voice -> GPU synthesis -> 2.6 s of
   audio in the selected voice.

SHIPPED since this list was written (Dec 20): #5 + #6 (the memory
foundation), automatic mood reactions (her face responds to the emotion in
your messages - pure keyword heuristics in the chat window, zero model calls,
zero GPU cost; settles back to her baseline mood shortly after the reply
lands), and Free Spirit pose mode (right-click her -> Pose -> "Free Spirit
(she picks for herself)": she drifts between poses on her own lazy schedule
with occasional mood flickers; picking any pose manually switches it off,
and the setting survives restarts).

### Tier 3 - modes & utilities (fast paths to the planned "fronts")

8. Study mode. DONE (Dec 20, shipped as "Focus Mode"): right-click Lily ->
   Focus Mode (study) toggles it; a compact study bar appears in the chat
   window above the messages (phase, countdown, Start/Pause/Resume, -5/+5,
   reset, and a "what are you working on?" note) and is hidden the rest of
   the time. The clock runs in the MAIN PROCESS so hidden windows can't
   throttle it; when a focus block ends she SPEAKS the break announcement
   out loud (rotating lines), looks happy for a moment, and a break block
   auto-follows; when the break ends she announces and the next focus block
   starts. Announcements respect the voice mute toggle and never talk over
   her reply audio. Turning Focus Mode off hides the bar and stops any
   session. Mode, minutes, and note persist in settings.json.
9. Gaming mode. A runtime SYSTEM-prompt swap (same machinery as the Modelfile
   personas) + a pre-game ritual line ("good luck, hydrate"). Nothing that
   reads game state - that's the awareness line, and it stays. Effort: LOW.
10. Outfit sets per mode. A dozen .vrm files already sit in models/; tie them
    to modes (study/hangout/gaming outfit) in the avatar submenu, chat state
    intact - the model-switching code already exists. Effort: LOW.

### Tier 4 - quality of life for the builder

11. Voice Studio settings panel. Per-engine controls in the gear menu:
    Chatterbox exaggeration default, a GPU/CPU badge per
    engine, a "warm up now" button. /api/health already reports everything -
    it just needs a face. Effort: MEDIUM.
12. Her diary. DONE (Dec 20): one short line per DAY (not per session -
    saner) into data/diary.md, in her own voice, written automatically by
    the backend at most once per day - piggybacked on the first journal roll
    with 300+ chars of conversation. Right-click -> "Open Diary" opens the
    file. Label prefixes the model likes to add are stripped. Verified: a
    sandbox test entry wrote correctly.
13. Study streaks (pairs with #8). DONE (Dec 20): every completed focus
    session counts as one study day in data/study.json; consecutive days
    build the streak, a missed day resets it. The break announcement carries
    it out loud ("That is 5 days in a row."). The day-key math is
    unit-tested (midnight and year boundaries included).

### Build status (Dec 20): the list is DONE except the shelf

Shipped: #1 mood->voice, #2 time-of-day, #4 headpats, #5 history,
#6 memory journal, #7 greeting ritual, #8 study mode (Focus Mode), #12
diary, #13 streaks, #14 giggle SFX - plus the "soul" package (memory
follow-ups, spontaneous speech behind a menu toggle, idle glance).
On the shelf (good, not urgent): #3 cursor curiosity, #9 gaming mode,
#10 outfit sets, #11 Voice Studio panel. Noted for a future look (you
said later): a CCNA study-buddy dimension - she tracks your practice
progress over weeks and celebrates the gap closing.

14. Giggle/laugh SFX. DONE (Dec 20): when she giggles, she ACTUALLY giggles.
    backend/sfx.js pre-synthesizes three short samples ("heh heh heh",
    "hee hee hee", "haha") in the selected voice via Chatterbox Turbo, once
    per voice, cached as WAVs in data/giggles/ - playback then costs zero GPU
    and is instant. The backend warms the set ~20 s after any Chatterbox
    speak (the launch greeting usually does it); GET /api/sfx/giggle serves
    them. Triggers: a head pat (#4) and laugh words in your chat messages
    ("haha", "lol", "giggling", ...). Respects the mute toggle and never
    plays over her own reply audio. Verified live: the greeting warmed a real
    set (86/79/50 KB WAVs) and the endpoint serves them in ~110 ms.

Later, carefully: spontaneous initiation (her speaking first after a gap) -
earned AFTER the greeting settles in, and only with quiet hours + a mute
toggle + cooldown, never screen/audio-driven.

Pattern worth keeping: the best features in this project have been two
existing systems touching each other (orbit = drag + VRM bones; GPU TTS =
torch + worker protocol; mood->voice = expressions + Chatterbox params). The
next ones will be the same.
