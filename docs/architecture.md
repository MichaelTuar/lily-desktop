HOW LILY WORKS (architecture study guide)
==========================================

Written for: you, one week after building this with an AI assistant.
You already know the runtime story (docs/usage-guide.md). This file
is the inside story: what runs, how it's wired, and how a message
becomes a spoken sentence.

Read it like a network diagram you've never seen before. Because
that's exactly what it is.


THE FIVE PROCESSES (the topology)
---------------------------------
Lily is not one program. It's five processes talking to each other,
like devices on a small private network:

1. MAIN PROCESS (src/main.js) - the gateway/router.
   Owns everything at the top level: the two windows (pet + chat),
   the system tray, the private app:// protocol, the offline lock,
   and every IPC channel between the pieces. If something needs
   permission to touch the OS, it goes through here.

2. PET RENDERER (src/renderer/pet.js + index.html) - the display.
   The VRM avatar lives here: 3D scene, lighting, idle animation,
   poses, moods, orbit/drag controls, lip sync. A web page rendered
   inside a transparent, always-on-top window.

3. CHAT RENDERER (src/renderer/chat.js + chat.html + chat.css) - the UI.
   The floating chat window: message list, model picker, voice picker,
   engine picker, mic buttons, and the whole "speak a reply" pipeline
   on the playback side.

4. BACKEND PROXY (backend/server.js) - the local server (+ optional phone door).
   A small Node/Express server. Plain HTTP always binds 127.0.0.1:3001 ONLY
   (the desktop, local scripts, and tests). Routes: /api/chat, /api/speak,
   /api/tts/warm, /api/voices, /api/transcribe, /api/journal, /api/persona,
   /api/clipboard, /api/attachments, /api/health and friends. Validates input,
   forwards work, returns results.
   PHONE MODE (D19): when started with LILY_REMOTE_TOKEN set (scripts\start-lily-phone.ps1),
   the same app also opens HTTPS on 0.0.0.0:3443 using the self-signed certificate
   in tunnel/tls (private key + passphrase) - pinned by Lily Pocket. Non-loopback
   callers must present the Bearer token; missing/bad certificate exits instead of
   falling back to plaintext. Both phone paths (WireGuard 10.66.0.1 and the
   home-Wi-Fi LAN IP) are HTTPS on 3443.

5. PYTHON WORKERS (backend/tts_worker.py, tts_chatterbox.py,
   stt_worker.py) - the specialty appliances.
   Each engine runs as its own process, talking to the backend over
   stdin/stdout, one JSON message per line - like a console protocol.
   A crashing engine takes down only itself, never the backend.

Off-map but part of the network: OLLAMA (127.0.0.1:11434), the chat
brain, and the model files on disk.

The security walls (already built - main.js + chat.html):
- app://lily privileged protocol: the UI is served from disk, never
  from the web.
- Session webRequest handler: default-deny for every outbound request.
- CSP meta tag: scripts/styles self-only; connect-src localhost:3001 only.
- setWindowOpenHandler: popups denied on all four windows; navigation locked to
  each window's own local page; sandbox: true + contextIsolation.
- Origin guard + JSON Content-Type on unsafe requests (a foreign website cannot
  use the loopback exemption to write - CSRF guard, SECURITY-REVIEW F10).
- Non-loopback API callers need the Bearer pairing token; loopback stays exempt
  but is guarded by the Origin check.
- Renderers have NO node access: the preload files are the only "ports."
- Attachments are read-only and user-initiated (+ button): least
  privilege, human-in-the-loop, suggest-but-never-edit.


FOLLOW ONE MESSAGE (the packet trace)
-------------------------------------
You type "hey lily" and hit Send. Here's the full path - the same
instinct as tracing a packet: where does it go, who inspects it, what
does it become.

 1. chat.js sendChatMessage(): appends your message to the screen,
    disables the input, shows the "..." pending bubble.
 2. buildOutgoingPrompt(): merges the message + any attached files
    (their extracted text) into the final prompt string.
 3. fetch POST http://localhost:3001/api/chat {message, model, images}
 4. server.js /api/chat: validates, logs, forwards to Ollama's
    /api/generate with the chosen model.
 5. Ollama thinks; server.js returns {reply, modelUsed}.
    (If the backend was down, chat.js falls back to the in-app bridge:
    IPC "chat:send" -> main.js -> llama.js -> Ollama directly.)
 6. chat.js finishChatReply(): swaps the "..." bubble for the reply text.
 7. speakReply() -> speakText(): if voice is on, the reply is split
    into ~180-character chunks (splitForSpeech) and audio is requested
    chunk-by-chunk, one chunk ahead of playback.
 8. requestSpeechChunk(): POST /api/speak {text, voice, engine}
 9. server.js -> tts.js: engine availability probe (async + cached),
    then JsonLineWorker.request('speak', ...) writes ONE JSON line to
    the engine's Python worker on stdin.
10. Worker (e.g. tts_chatterbox.py): resolves the voice clip, loads the
    model on first use (GPU automatically when CUDA is available),
    generates the audio, and returns ONE JSON line with the base64 WAV
    on stdout.
11. chat.js receives the WAV blob, decodes it with Web Audio, schedules
    playback back-to-back with tiny fades, and calls
    setAvatarSpeaking(true).
12. main.js relays "speaking" to the pet window; pet.js animates her
    mouth while talk=1 and settles back when the audio ends.

Her ear is the same shape in reverse: mic capture (getUserMedia) ->
PCM samples -> WAV -> POST /api/transcribe -> stt_worker.py
(faster-whisper) -> text -> message box (or auto-send when "Send right
away" is on).


MEMORY, MOODS, AND FREE SPIRIT (added Dec 20)
---------------------------------------------
Chat history: every message shown in the chat window is persisted through
the main process into data/chat-history.jsonl (auto-rotates around 2 MB).
When the window opens, the newest 60 entries are restored, and the recent
exchanges (restored + current) ride along in each outgoing prompt as a
context block - continuity within AND across sessions. The block is framed
in second person ("You (Lily) said...") with hard never-echo/never-label
rules, and an anti-echo guard refuses to persist near-duplicate replies -
so one degenerate line can never lock the model into repeating itself
(the "lily: lily:" loop, fixed Dec 20).

Memory journal: every 8th user message, the chat window silently POSTs the
session transcript to /api/journal. backend/memory.js asks the local model
(the one you're chatting with - no extra VRAM) for durable facts about you
(studies, projects, people, plans) - ONLY facts explicitly stated in the
conversation, never inferred - and merges them into data/memory.json
(deduped, capped at 60). BOTH chat paths (backend /api/chat and the in-app
bridge in src/llama.js) then inject ONLY the facts relevant to the current
message: keyword match beyond a stopword list; no match, no injection, and
the prompt is exactly what it would be with no memory at all. She recalls
things when the conversation touches them and never fixates on remembered
topics - memory is background, never the agenda.
Upkeep runs on every journal roll: facts the conversation still touches get
reinforced (their clock resets); facts untouched for 30 days are forgotten.
She stores what is needed to know and forgets what is not - unless the
conversation keeps bringing it back, which is how real memory works.
Erase: scripts\erase-lily-memories.ps1 ("Erase Lily's Memories.bat") asks for a
typed YES, runs scripts\stop-lily.ps1 (a live session would rewrite the files),
then deletes data/memory.json, data/chat-history.jsonl and the log files
(session.log, backend.out.log, backend.err.log - logs can contain message
previews and attachment names) only. Settings, voices and models are never
touched. Next launch = first meeting again.

FOCUS MODE / STUDY TIMER (added Dec 20)
---------------------------------------
Right-click Lily -> "Focus Mode (study)" toggles it (checkbox, also in the
tray menu; persists in settings.json). The CLOCK lives in the main process,
not the chat window: Chromium throttles timers in hidden windows, so a
25-minute pomodoro must not run where it can drift. The chat window only
draws the countdown from the pushed end time (study:state IPC) and speaks
announcements (study:announce IPC) through the normal TTS pipeline - one
short line at each phase boundary, never over her reply audio, muted-aware.

Phases: idle -> focus (default 25 min; -5/+5 adjusts when idle) -> break
(default 5 min) -> focus again, automatically. Pause/Resume keeps the
remaining time; +/-5 while running extends or shortens the phase. Reset
returns to idle.

Each completed focus session calls recordStudySession(): data/study.json
tracks {lastDay, streak, totalSessions} - one session per day counts,
consecutive days build the streak, a missed day resets it. The day-key math
is unit-tested (midnight and year boundaries). The break announcement carries
the streak when it is 2 or more.

The "what are you working on?" note saves to settings.studyNote. Turning
Focus Mode off stops the timers and hides the bar. No backend involvement:
study is main-process + chat-window only.

GREETING + CLOCK NUDGES + MOOD VOICE + DIARY (added Dec 20)
-----------------------------------------------------------
Greeting (#7): ~12 s after startup (once pet:ready AND the chat window
finished loading), main.js composes ONE spoken line: a time-of-day bucket
(morning / afternoon / evening / night / latenight), a reunion line with a
day count if the last chat-history entry is 20 h+ old, and - only when the
newest memory fact is 48 h fresh AND gerund-shaped - a gentle "i still
remember you were ..." mention. Sent as lily:announce; the chat window
speaks it through the normal TTS pipeline (mute-aware, never over reply
audio). Verified live: greeting -> IPC -> her voice -> GPU -> 2.6 s of WAV.

Clock nudges (#2): a 60 s main-process interval checks two things - a
stretch reminder once per launch after 2 h of uptime, and a quiet
be-kind-to-yourself line once per calendar day if the app is open between
midnight and 5 am. Same announce channel. Clock + local files only: no
screen watching, no audio loopback, no model calls.

Mood -> voice (#1): main.js mirrors her effective mood (baseline + reaction
flickers) to the chat window (mood:state IPC). chat.js maps mood ->
Chatterbox exaggeration (happy 0.6, surprised 0.7, sad 0.25, relaxed 0.15,
neutral 0.0) and includes it in /api/speak ONLY when non-zero, so the other
engines never see the field. Measured on the GTX 1660 Super: exaggeration
is FREE (0.7 synthesizes in the same ~5 s as 0.0 for a 191-char chunk).

Diary (#12): backend/diary.js piggybacks on /api/journal - at most once per
day, on the first roll with 300+ chars of conversation, it asks the local
model for ONE line "in your own voice" and appends it to data/diary.md
(label prefixes like "lily's diary entry:" are stripped). Right-click ->
Open Diary opens the file. Failures are non-fatal and never delay the roll.

Settings persistence gotcha (fixed Dec 20): loadSettings used to copy only
its known keys, so any extra persisted key (focusMode, freeSpirit,
studyNote, ...) was dropped on load and wiped by the next save after a
restart. It now preserves unknown keys (validated ones still go through the
whitelist). If settings ever vanish again, this merge loop is the place to
look.

Mood reactions: the chat window runs a tiny keyword heuristic (no model
calls, zero GPU/CPU cost) on each message you send. An emotional signal
shifts her face to the matching mood (happy / sad / surprised / relaxed)
via the main process; it settles back to your baseline mood ~10 seconds
after the reply lands. Mixed messages resolve toward empathy (sad beats
happy), and word-boundary matching stops "fun" firing inside "function".

Free Spirit mode: right-click -> Pose -> "Free Spirit (she picks for
herself)". pet.js runs a lazy scheduler (25-95 s random gaps): she drifts
to a random different pose each tick - the ambient idle activities above
keep her occupied in between - and ~35% of ticks bring a brief mood
flicker that settles back to her commanded mood. Choosing any pose
manually switches the mode off; the setting persists in settings.json.


HEAD PATS + GIGGLE (added Dec 20)
---------------------------------
Head pat (#4): pet.js projects her head bone to screen space every frame
(headScreens - the same hit-target the orbit head-drag already uses).
startDrag records a pat candidate when the pointer goes down inside that
circle; endDrag fires reactToPat() when the release was quick (< 450 ms) and
nearly still (< 8 px) - so a tap is a pat, a slow press is the old head-tilt.
The reaction: a happy-expression flicker (settles back to the commanded mood
after 3.5 s), a nuzzle wobble (damped head roll/pitch added inside
animateBody), and a giggle. A 1.5 s cooldown stops pat-storms. Works in every
pose and mode.

Giggle SFX (#14): backend/sfx.js pre-synthesizes three short samples ("heh
heh heh", "hee hee hee", "haha") in the selected voice via Chatterbox Turbo,
once per voice, cached as WAVs in data/giggles/ (a sanitized voice-id folder).
GET /api/sfx/giggle serves them - instant, zero GPU at play time. The set is
warmed ~20 s after any Chatterbox speak (server.js, fire-and-forget), so the
launch greeting usually has it ready before you ever pat her. pet.js
playGiggle() fetches one through a small Web Audio context (2.5 s timeout,
silent-fail) and plays only when unmuted, a voice is selected, and she is not
mid-reply.

Laugh trigger: chat.js runs LAUGH_RE (word-boundary laugh words - haha, hehe,
lol, lmao, rofl, laugh*, giggl*, chuckl*) on each message you send; a match
sends chat:giggle -> main (12 s cooldown) -> sendCommand {type:'giggle'} ->
pet.js reactToPat({fromChat:true}): happy + giggle, no nuzzle (nothing
touched her). The voice/mute state rides a chat:voice-state IPC so the pet
window knows which voice to fetch and whether to stay silent. Verified live:
the greeting warmed a real 86/79/50 KB set; the endpoint serves all three in
~110 ms and rejects an unknown voice with 400.

THE FILE MAP (what lives where, in plain English)
-------------------------------------------------
src/main.js               windows, tray, app:// protocol, offline lock,
                          all IPC handlers, quit flow
src/preload.js            the pet window's "ports" (what it may call)
src/chat-preload.js       the chat window's ports: sendMessage,
                          getModels, setSpeaking, addVoice,
                          extractAttachment, onSendText, logMessage,
                          loadHistory, reactMood, moodSettle...
src/llama.js              in-app Ollama bridge: listModels, generateReply,
                          vision-model resolution, fallback system prompt
src/attachments.js        the + button pipeline: reads PDF/Word/text/images
                          into text or base64 - size-capped, read-only
src/renderer/pet.js       the 3D world: VRM loading, render loop, breathing/
                          sway idle waves, poses + transitions, orbit & head
                          drag, moods/expressions, lip sync
src/renderer/chat.js      the chat brain: send flow, model/voice/engine
                          pickers, TTS chunk pipeline + playback scheduling,
                          mic modes (button / open / push-to-talk), STT queue
src/renderer/chat.html    layout + the CSP meta tag
backend/server.js         HTTP front desk: routes, CORS, validation
backend/tts.js            engine registry (pockettts / chatterbox),
                          JSON-line worker plumbing, async availability
                          probe, warm()
backend/tts_worker.py     PocketTTS appliance (sherpa-onnx, bundled model)
backend/tts_chatterbox.py Chatterbox Turbo appliance (GPU auto-detect,
                          voice-clone reference clip, loudness normalization)
backend/stt.js            speech-to-text service wrapper
backend/stt_worker.py     faster-whisper appliance (model in assets/whisper)
backend/memory.js         durable memory: distills session transcripts into
                          data/memory.json; both chat paths inject the facts
backend/diary.js          one diary line per day in her own voice,
                          piggybacked on the journal roll -> data/diary.md
backend/sfx.js            giggle samples: pre-synthesized per voice, cached
                          as WAVs -> data/giggles/ (served by /api/sfx/giggle)
data/settings.json        window position/size, scale, mode, orbit state
data/chat-history.jsonl   the conversation log (auto-rotates around 2 MB)
data/memory.json          what she remembers between sessions
data/study.json           study streak + session count (Focus Mode)
data/diary.md             one line per day, in her own words
data/giggles/             cached giggle WAVs (one folder per voice)
voices/                   your voice clips (one file = one voice)
models/                   VRM outfits
Modelfile.lily-g4b        the persona recipe (see "docs/personas.md")


THE "SCARY MATH," TRANSLATED
----------------------------
You said the sine/cosine stuff lost you. Here's your own code, decoded.
There is no calculus anywhere in Lily. It's four patterns:

1. THE WAVE (breathing, sway) - pet.js ~line 846:
     const breath = Math.sin(t * 1.15);
   Read it as: "rotate this bone back and forth, smoothly, cycling at
   1.15 per second." Amplitude x sine(time x frequency). That's a scope
   trace - the same oscillation you know from signals, measured in tiny
   angles instead of volts. Line 840 adds the talking layer on top:
     0.018 * Math.sin(t * 1.15) + talk * 0.020 * Math.sin(t * 7.2)
   "Slow wave for being alive + fast small wave while speaking."

2. HARMONICS (legs, kicks - the "organic" feel) - pet.js ~1487:
     function legOsc(p) { return Math.sin(p) + 0.22 * Math.sin(2 * p + 0.7); }
   A wave plus a faster echo of itself (2x frequency, offset start).
   Like a fundamental + overtone in audio. Pure sine looks robotic;
   sine + harmonic looks alive.

3. BLEND RATIOS (lerp / slerp - smooth transitions) - pet.js ~1354:
     if (q && denom > 1e-6) out.slerp(q, w / denom);
   "Move 37% of the way from pose A to pose B." Lerp is a ratio; slerp
   does the same ratio correctly for 3D rotations (shortest arc). Every
   smooth pose transition in Lily is this.

4. BOUNDS WRAPPING (keeping angles in range) - pet.js ~1854:
     dd = Math.atan2(Math.sin(dd), Math.cos(dd));
   "Keep any angle inside -180..+180 degrees." Modular arithmetic for
   rotations - a counter that wraps, like a sequence number.

Bonus - the lines that look most like math but aren't:
   denom > 1e-6       -> "only divide if the bottom is bigger than
                         0.000001" - a divide-by-zero guard. Same instinct
                         as checking a mask isn't /32 before subnet math.
   (1 - Math.cos(knee)) * (thighLen + shinLen)
                     -> right-triangle geometry: how far the foot drops
                        when the knee bends. (pet.js ~1705)


LILY'S EXTRAS LAYER + HANGOUT + NANO (added Dec 28, local build)
----------------------------------------------------------------
Everything behind the chat header's new sparkle button (under the gear) is
split the same way as the rest of Lily: dumb renderers, one local server, and
the main process as gatekeeper.

CHAT RENDERER
- src/renderer/extras.js  the Extras panel controller: six tabs (Notes, Rain,
                           Desk, Study, Doodles, Keepsakes). Talks to the
                           backend over the same localhost:3001 API as chat,
                           and to the main process through three narrow
                           preload calls (getExtrasPrefs / setExtrasPrefs /
                           makeYearKeepsake). All DOM is built with
                           createElement + textContent - no innerHTML.
- src/renderer/doodles.js  procedural doodle library: 13 allowlisted ids drawn
                           as inline SVG with document.createElementNS. A
                           chat message carries a doodle as a plain token
                           "[doodle:cat]" (tiny in history and prompt), and
                           chat.js draws it as a sticker. No image model.
- src/renderer/ambience.js "Rain on the window": WebAudio synth (noise buffers
                           -> filters -> slow LFOs -> layer gains -> master).
                           No audio files. Focus Mode can auto-start the
                           'focus' preset; chat.js keeps a hook list so chat
                           speech pauses the "Read with me" reader.
- chat.js / chat.html / chat.css: message timestamps (ts already stored in
                           chat-history.jsonl; main now returns it on restore),
                           the notes tray + doodle picker, and initExtras().

PET RENDERER (pet.js)
- desk.group: procedural Three.js props (lamp / mug+side table / plant /
  polaroid / books / seashell) placed relative to the avatar's framed height,
  plus MochiPet.vrm / LumiPet.vrm loaded on demand with the existing VRM
  loader. disposeAvatar() deliberately keeps desk.group so props survive VRM
  swaps. Picking is a THREE.Raycaster hit on desk.group.children:
  - lamp  -> preload deskAction('lamp-cycle') -> main cycles Lighting presets
  - pet   -> a little hop (no main round-trip)
  - steam -> main sends { type:'steam' } when the user logs a chat message
  A parallel-play pose (journaling) is just the existing 'pose' command sent
  by main when a Focus block starts/ends.

MAIN PROCESS (main.js + chat-preload.js + preload.js)
- settings.extras { deskProps, pets, parallelPlay } + firstRunAt (plant growth
  clock) live in data/settings.json, whitelisted by normalizeExtras().
  pushDeskConfig() sends { type:'desk', config } to the pet window on ready
  and whenever the extras panel changes prefs.
- "Our Year with Lily": src/year-keepsake.js reads the local data files
  (memory.json, diary.md, keepsakes.json, sketchbook.json, notes.json,
  study.json), escapes every stored string, and writes one self-contained
  HTML file (CSP default-src 'none', no scripts, no remote URLs) to
  data/our-year-YYYY.html, then opens it like Open Diary.

BACKEND (backend/server.js + backend/extras.js + backend/diary.js)
- New JSON stores in data/ (gitignored; each has a LILY_*_FILE env override
  so the security suite only ever touches temp files):
    notes.json      gentle notes, open loops, routine flags, done log
    sketchbook.json doodles [{ id (allowlist), caption, ts }]
    keepsakes.json  Question Jar answers + diary replies
    reading.json    one "Read with me" document + bookmark (<= 400k chars)
- Routes: GET/POST /api/notes, POST /api/routines/claim, GET/POST
  /api/sketchbook, GET /api/keepsakes, POST /api/keepsakes/jar, POST
  /api/keepsakes/diary-reply, GET/POST /api/reading. (Voice engine "Off" needs
  no new endpoint: /api/tts/warm with engine "off" stops every TTS worker.)
  They sit behind the same
  auth wall, CSRF origin guard, JSON content-type gate and logging rules
  (counts/lengths only - never note/kept text). Validation caps every field.
- /api/chat markers: [LOOP: ...] -> open loops (stripped), [DOODLE: id] ->
  allowlisted "[doodle:id]" token (anything else stripped). Open loops and
  diary replies are injected only on relevant turns, in the system field.
- bindings for Hangout: /hangout, /hangout/lib, /hangout/rooms are static,
  loopback-only (hangoutLoopbackOnly), GET/HEAD only, strict CSP, vendored
  Three.js and five WebP panoramas in assets/hangout/rooms/.

CHATTERBOX NANO (tts.js + tts_chatterbox.py)
- One worker script, two engine definitions: 'chatterbox' (Turbo) and
  'chatterbox-nano' (LILY_CHATTERBOX_NANO=1). workerEnv(extraEnv) strips any
  inherited flag before applying per-engine env so one engine can never poison
  the other. from_pretrained(device, nano=NANO) loads the 110M Nano weights.
  The Nano probe checks the installed chatterbox/tts_turbo.py for
  NANO_REPO_ID without importing torch.

VOICE ENGINE: OFF (free VRAM/RAM when she doesn't need to speak)
----------------------------------------------------------------
The gear's Voice engine list has a desktop-side "Off" choice (value "off").
It is not a backend engine: chat.js simply never calls /api/speak, never
pre-spawns a worker, and when you pick Off it POSTs { engine: "off" } to the
existing /api/tts/warm endpoint. The backend treats that as "stop every TTS
worker" (tts.unload('') closes each worker's stdin/stdout child and clears the
client map, sfx.cancelWarmups() drops any pending 20 s giggle warm-up timer so
it can't re-spawn Turbo). speakText / speakReply / the Read with me reader and
the voice preview all short-circuit while the engine is "off"; the chat window
pushes { voice, muted, engine } to main -> pet window so head pats stay visual
only (no /api/sfx/giggle fetch). Picking a real engine again warms it as usual.
Tests: the D26 CSRF check also asserts engine=off is a clean no-op when idle.

LAUNCHER LAYOUT (root stays tidy)
---------------------------------
Project root = only the double-click .bat files (setup-lily.bat, Start Lily.bat,
Start Lily Phone.bat, Stop Lily.bat, Erase Lily's Memories.bat,
wireguard-setup.bat) plus docs/config. Every PowerShell script lives in
scripts\. The .bat wrappers call "%~dp0scripts\<name>.ps1"; the four scripts
moved from the root (start-lily, start-lily-phone, stop-lily,
erase-lily-memories) compute $root as Split-Path -Parent $PSScriptRoot, and
start-lily-phone finds docked-network.ps1 next to itself. stop-lily.ps1 also
closes the backend's cmd /k node server.js parent window. The security suite's
static check asserts no .ps1 sits in the root and every launcher points into
scripts\.

WHAT YOU CAN ALREADY EXPLAIN (interview gold)
---------------------------------------------
You don't need to have written every line. You need to be able to
explain these - and you already can, because you directed them:

- Why the engine probe is async + cached: the old sync probe froze the
  whole backend up to 15s per request and falsely reported installed
  engines as missing (cold torch import outran the timeout).
- The worker protocol: one JSON-line process per engine - isolation
  (a crash kills only the appliance), restartability, and Python AI
  engines behind a simple Node API.
- Loudness normalization: cloned engines output quieter; RMS-matched to
  PocketTTS so volume no longer signals "broken."
- GPU vs CPU: CUDA torch made synthesis faster than real time, which is
  what killed mid-reply buffering; the VRAM budget (chat ~2.7GB +
  voice ~3.3GB of 6GB) is why a 4B chat model pairs with GPU voice.
- The warm endpoint: fire-and-forget preload so the first reply skips
  the ~40s model load.
- The security model: default-deny networking, CSP, privileged protocol,
  read-only user-initiated attachments (least privilege + human in loop).
- The persona system: personality lives in the Modelfile (SYSTEM prompt +
  few-shot examples), which is why one 4B base can wear many characters.
- Scope judgment: orbit mode in-app, VRChat for real VR - knowing which
  work NOT to do.


HOW TO STUDY IT (the order that works)
--------------------------------------
1. Read this doc + docs/usage-guide.md side by side (runtime story
   you already know; now the inside story).
2. Trace ONE message with files open: chat.js sendChatMessage ->
   server.js /api/chat -> back. Packet-trace method.
3. Trace ONE spoken chunk - you debugged this path all week, so it will
   feel familiar: speakText -> /api/speak -> tts.js -> worker -> playback.
4. Skim pet.js top-to-bottom at "what does this function do" level.
   Do NOT memorize. Seniors don't memorize; they navigate.
5. Stuck on any block? Point at it (file + line) and ask - translate
   it line by line, in network terms, as many times as you want.

The rule: you don't need to remember the code. You need to be able to
find it, explain it, and defend the decisions inside it. That's the
whole job.
BETA-TEST FEEDBACK PASS (v1.1.0 WIP, 2026-12-29 later)
------------------------------------------------------
Owner beta-tested the extras build and the following changed:
- Cosmetic tab (was Desk): Desk Drawer props/pets default OFF (settings.extras.deskProps = []),
  the tab label is "Cosmetic", plus a new "Decorate chat" section. Chat theming is CSS custom
  properties (--chat-bg / --chat-panel / --chat-accent / --chat-fg / --chat-tint) set inline by
  extras.js from a localStorage palette; presets include Default blue/black (always first) plus
  custom background/accent color wheels; foreground + overlay tint are auto-picked for contrast
  from the background luminance. Pet.js: books/polaroid spaced apart, coffee mug sits on a slim
  steel-stem modern side table, journaling (parallel-play) pose hands lowered into her lap.
- Rain ambience v2 (ambience.js, saved state version 2; old saves ignored): layers are
  rain | wind | lofi | cafe. "Wind" = the former crackle wash renamed; "Lo-fi radio" replaces the
  room-hum layer with a JS-DSP generated 4-bar 72 bpm lo-fi loop (e-piano chords, bass, boom-bap
  drums, vinyl dust; synthLofi(sampleRate) -> Float32 stereo loop); "Café murmur" is now a
  formant-synthesized chatter bed (synthCafe -> several distant voices babbling syllables with
  pauses, muffled) instead of filtered noise. Both synths are exported pure functions, rendered
  once into AudioBuffers when ambience first starts (~0.9 s total at 44.1 kHz).
- Read with me: speed slider removed (fixed 1.0x); player bar (#reader-bar, role=slider) maps
  audio time -> chunk via per-chunk durations recorded on decode + char/16 estimates; ⏪/⏩ skip
  5 seconds; clicking the bar seeks (after finishing it restarts reading from that spot);
  updateReaderProgressUi runs on a 250 ms timer while playing.
- Doodles opt-in: "Lily can send doodles?" toggle (default off, localStorage). chat.js sends
  doodleReplies:true to /api/chat only when on; server.js only appends DOODLE_PROTOCOL and
  converts [DOODLE: id] when the flag is true (default and hostile markers stripped). Security
  test D26 updated to assert both directions.
- Composer ★ button (2-in-1): the old ✎ picker is now a small popup with Doodle grid and Sticky
  note composer (pins to Remind-Me clipboard); extras toggle icon is a custom inline SVG keepsake
  drawer (no third-party-style sparkle glyph).
- Hangout's own room ambience (src/hangout/hangout.js) still uses the simple per-room noise mix
  for now; the new lo-fi/murmur synths are desktop-only in this pass.

BETA-TEST FEEDBACK PASS 2 (v1.1.0 WIP, 2026-12-29 later 2)
----------------------------------------------------------
Owner beta-tested the feedback-pass build. Changes:
- Rain ambience v3 (ambience.js, saved state version 3; v2 saves ignored):
  * layers rain | wind | lofi | fire. The "café" formant chatter (owner: "sounds like Animal
    Crossing characters") is retired. New layer "fire" = synthFire(sampleRate): ~12 s loopable
    DSP bed of crackling ember pops/clusters + warm low roar + soft hiss, band-muffled and
    normalized (peak 0.5, rms ~0.08, ~70 ms to render).
  * Lo-fi radio is now a 3-track playlist: LOFI_TRACKS = Rainy Window (72 bpm, Fmaj9-Em9-Dm9-
    Cmaj9), Late Study (66 bpm, Am9-Fmaj9-Cmaj9-Em9), Slow Sunday (76 bpm, Dm9-Bbmaj9-Fmaj9-Gm9).
    synthLofi(sampleRate, trackIndex) renders 12 bars per track (three 4-bar passes with melody
    / drum / ghost-hat variation + edge fades) at 22.05 kHz internally (WebAudio resamples up;
    lo-fi is already low-passed at 3.6 kHz) -> ~38-44 s each, ~121 s unique before repeat,
    ~1 s per track. createAmbienceEngine renders track 0 synchronously on first
    click, renders tracks 1-2 via delayed timers while track 0 plays, and playLofiTrack()
    advances on source.onended (wraps around; falls back to current track if next isn't ready).
  * Presets: off | rain (unchanged mix) | cozy (rain .08, wind .22, lofi .70, fire .18 - less
    wind, more lo-fi) | fireside (rain .08, wind .05, lofi .25, fire .85). The "focus" preset
    is removed as redundant; the auto "Focus rain" checkbox (PREF.focusAuto) now starts the
    'rain' preset on Focus Mode / stops it when the timer ends. Wind layer gain trimmed .7 -> .6
    for balance.
- Study: Parallel Play removed end-to-end (Study tab only has Read with me; HTML toggle gone;
  extras.js deskPrefs/collect/save no longer carry parallelPlay; main.js defaultSettings /
  normalizeExtras / pushDeskConfig drop it; applyParallelPlayPose() and all calls deleted;
  pet.js desk config drops it; old settings.extras.parallelPlay ignored by normalizeExtras).
  The Journaling pose stays selectable from the right-click Pose menu, and its hands were
  lowered further (pet.js poseJournaling: pageL y .20->.055, writeR .23->.075, z .25->.22/
  .24->.21 relative to hips, i.e. palms on her lap).
- Read with me:
  * Player bar is now draggable as well as clickable: pointerdown/move/up with pointer capture,
    barDrag preview via showReaderBarAt() (250 ms UI timer shows drag time while dragging),
    pointerup commits seekReaderToTime(t, {playIfFinished:true}), pointercancel restores.
    CSS adds touch-action:none; .dragging class swaps cursor/knob scale. Keyboard arrows/space
    unchanged.
  * Timestamped bookmark notes: reading.json gains bookmarks: [{t, chunkIndex, note}], max 100,
    note cleanLine <= 200 chars, t clamped 0..86400 (rounded .1 s), chunkIndex clamped to
    chunkCount-1. saveReading() new actions: { bookmark: {t, chunkIndex, note} } (drops oldest
    beyond 100) and { deleteBookmark: index }; new-doc save accepts optional bookmarks (used
    when chunkCount re-syncs); clear empties them. Server log adds bookmark count only.
    extras.js: reader.bookmarks, renderReaderBookmarks(), Bookmarks button (#reader-bookmarks-btn)
    beside Chat about this, inline panel (#reader-bookmarks) with optional note input
    (#reader-bm-note), "Bookmark here" (#reader-bm-add), list rows with jump buttons + delete x;
    auto-place chunkIndex bookmark still works separately. Security test reading block extended
    (cap 100, note 200, t/chunk clamps, delete, persist, clear, note never logged) - still 96.
- Honesty guardrail: server.js defines HONESTY_GUARDRAIL and prepends it to systemParts on every
  /api/chat call (all models + all personas, including empty/custom), telling the model never to
  invent facts/features/places/memories to agree with false premises - say it is confused /
  does not think that is real and ask the user to explain. Prompt-level steer only, no hard
  guarantee; content-blind logs unchanged. PERSONA_EXAMPLE, Modelfile.lily-g4b and
  Modelfile.partner-qwen4 "Be honest" line extended with the strange/impossible-claims example.
  Security test D26 doodle check also asserts the guardrail is in system.
- Chat text size (accessibility): gear settings row with − / + / Reset buttons (#chat-text-minus,
  #chat-text-plus, #chat-text-reset, label #chat-text-size-label), 10–22 px default 13 px,
  saved in localStorage lily.chat.textSize. extras.js applyChatTextSize() sets the CSS custom
  property --chat-msg-size on #chat; chat.css uses it for #chat-messages .msg, --chat-msg-size
  in #chat-input font, and scaled .msg-time. Buttons disable at min/max.
- Parked ideas from this pass (not built): once-a-day Lily self-doodle shared to sketchbook +
  diary; offline Read with me audio export (thinking: data/reading.json already stores the
  document text locally, so an export adds a local derived audio copy - same at-rest class as
  chat history/diary if the PC is compromised; would need fixed data/exports path, explicit
  opt-in, no network, strict size caps, delete/cleanup, content-blind logs, and a written
  accepted-risk note).
