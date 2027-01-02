HOW TO LAUNCH LILY
==================

Project folder: E:\Projects\lily-desktop
(If the folder is somewhere else, use your own path wherever E:\Projects\lily-desktop appears below.)

IMPORTANT: LILY IS NOT PERFECT (PLEASE READ)
--------------------------------------------
Although Lily is your friend, she is not a replacement for knowledge: she can
give incorrect or confused answers, so always do your research and verify
important information with proper resources. She is not an encyclopedia, and
what she knows is limited to whichever GGUF model you use or download. The
backend adds an always-on honesty guardrail (she should question strange or
impossible claims instead of inventing facts), but a small local model can
still get things wrong - call her out when she does.


BEFORE YOU START (ONLY NEEDED ONCE ON A NEW PC)
------------------------------------------------
1. Install Node.js (LTS version) from https://nodejs.org
2. Install Ollama from https://ollama.com
   If Ollama is already installed, update it to the latest version so it can run the model.
3. After installing Node.js and Ollama, close and reopen PowerShell.
4. Open PowerShell and install the project dependencies:

   cd E:\Projects\lily-desktop
   npm install

   (Skip this if the folder already has a node_modules folder.)
5. Download the chat model (needs internet once):

   ollama pull hf.co/mradermacher/Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS

   Wait until it finishes. You only need to do this once.
6. Install Python 3 (from https://www.python.org - tick "Add python.exe to PATH")
   and the offline CPU voice engine (needs internet once). In PowerShell:

   python -m pip install sherpa-onnx numpy

   (If "python is not recognized", close and reopen PowerShell after installing
   Python, or try "py -m pip install sherpa-onnx numpy".)
   Then set up speech-to-text (one-time; installs the tts-env packages and
   downloads the ~140 MB Whisper model into assets\whisper\base.en):

   powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-stt.ps1"

   Optional GPU voice (Chatterbox Turbo, several-GB one-time download):

   powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-chatterbox.ps1"

   (setup-lily.bat runs all three for you.)
7. Optional, only needed for MP3/M4A/OGG/FLAC voice clips: install ffmpeg (from
   https://ffmpeg.org) and make sure "ffmpeg" works in PowerShell. WAV voice clips
   work without ffmpeg. (The starter voices are WAV for this reason.)



AFTER A REBOOT: START EVERYTHING IN THIS ORDER
----------------------------------------------


STEP 1 - START OLLAMA (THE AI ENGINE)
-------------------------------------
Open PowerShell and type:

   ollama list

- If you see Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS in the list, Ollama is already running.
  Go straight to STEP 2.
- If you get an error saying Ollama is not reachable / connection refused,
  open a NEW PowerShell window and type:

      ollama serve

  Keep that window open and wait until it says it is listening on 127.0.0.1:11434.
  Then go to STEP 2 in a different PowerShell window.
- If gemma4:e4b is NOT in the ollama list, type this in another PowerShell window
  and wait for the download to finish:

      ollama pull Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS

- If PowerShell says "ollama is not recognized", Ollama is not installed (or you
  need to close and reopen PowerShell after installing it).


STEP 2 - START THE BACKEND PROXY SERVER
---------------------------------------
Open a NEW PowerShell window (leave the Ollama window open) and type these two lines:

   cd E:\Projects\lily-desktop\backend
   node server.js

Wait until you see:

   Lily backend listening at http://localhost:3001

Leave this window OPEN while you use Lily. Closing it (or pressing Ctrl+C) stops chat,
Lily's spoken voice AND microphone transcription (text replies still work without
it). This manual `node server.js` start is DESKTOP-ONLY: plain HTTP on 127.0.0.1:3001
only. Phone mode is separate - use **`Start Lily Phone.bat`** (runs `scripts\start-lily-phone.ps1`),
which also opens HTTPS on port 3443 (see README, decision D19).
The first time Lily speaks, the backend starts the Python voice worker and
loads the voice model (about 1-2 s). The first time you use the microphone, it
starts the speech-to-text worker and loads the Whisper model (about 1 s).
Do not type anything else into this window after it starts.

Optional check: open one more PowerShell window and type:

   Invoke-WebRequest -Uri http://localhost:3001/api/health -UseBasicParsing

You should get back something like: {"ok":true,...}


STEP 3 - LAUNCH LILY (THE VRM APP)
----------------------------------
Open a NEW PowerShell window and type:

   cd E:\Projects\lily-desktop
   npm start

Other ways to launch Lily (pick one instead of "npm start"):
- Double-click Start Lily.bat in your lily-desktop folder (or run npm start for just the app window)
- Or type:  .\node_modules\electron\dist\electron.exe .

Lily (the VRM avatar) appears on your desktop, and the floating "Lily Chat" window
opens beside her.

THE VRM MENU:
- RIGHT-CLICK on Lily to open the menu.
  From there you can change size, choose Avatar, choose a Pose, Mood, Always on
  Top, Mode, reset positions, show chat, or Quit Lily.
- SIZE: pick a preset (Tiny 50% up to Huge 175%), or tick "Custom (Ctrl + Scroll)".
  While Custom is on, hold CTRL and scroll the mouse wheel over Lily: scroll up
  to make her bigger, scroll down to make her smaller (fine 2% steps, from 50%
  to 180%), so you can stop at any size in between the presets. The same toggle
  is in the tray icon's menu.
- POSE: Stand, Sit (chair), Floor Sit / Kneeling (seiza), Lounging (lying propped
  up on her elbows, chin in her hands) and Thinking (hand at her chin, head
  tilted). Picking a pose smoothly blends her into it and reframes the view so
  low or lying poses stay fully in the window. Poses rotate with her when you
  use Orbiting mode.
  There is also "Free Spirit (she picks for herself)" at the bottom of the
  Pose menu: tick it and she decides her own poses on a lazy random schedule
  (25-95 seconds apart), with the occasional mood flickering across her face
  and settling back - her own little life on the desktop. Choosing any pose
  manually switches Free Spirit off. The setting is remembered across restarts.
  Once posed she does not freeze; she keeps idling like a real person, picking
  little actions at random with quiet gaps in between:
  - Stand: shifts her weight slowly from hip to hip (soft knees and sway),
    crosses her arms, or puts one hand on a hip.
  - Sit (chair): gradually slumps forward over 20-30 seconds and then sits up
    to reset, or dangles and swings her feet in changing rhythms.
  - Lounging: lazily kicks her feet in the air behind her, or does a cat
    stretch with her arms out flat and a big yawn.
- FOCUS MODE (STUDY): right-click her (or the tray icon) and tick "Focus Mode
  (study)". A study bar appears in the chat window above the messages - it is
  hidden the rest of the time, so nothing clutters the chat when it is off.
  In the bar: the phase (READY / FOCUS / BREAK / PAUSED), the countdown,
  Start / Pause / Resume, -5 / +5 minutes (when idle they set your focus
  length; while running they extend or shorten the phase), a reset button,
  and a "what are you working on?" note that saves with your settings. When
  a focus block ends, Lily SPEAKS the break announcement out loud (in her
  selected voice), looks happy for a moment, and a short break starts; when
  the break ends she announces it and the next focus block begins. Completed
  focus sessions build a day-streak ("That is 5 days in a row.") stored in
  data/study.json. Turning Focus Mode off hides the bar and stops any running
  session. The mode, your minutes, and your note survive restarts.
  Announcements respect the On/Off voice toggle (muted = the status line
  shows the text instead) and never interrupt her reply audio.
- GREETINGS & NUDGES: about 12 seconds after startup, Lily speaks one line
  based on the time of day ("good morning..." / "afternoon check-in..." /
  "good evening..."), or a REUNION line ("hey, you are back! 3 days without
  you...") if she hasn't heard from you in over a day. If a memory fact is
  fresh (2 days or newer), she may gently mention it ("i still remember you
  were studying for... - any updates?"). While she stays open: a stretch
  reminder after two hours (once per launch), and a quiet "be kind to
  yourself" line if she's still open past midnight (once per day). All
  announcements respect the voice toggle and never interrupt her replies.
- MOOD VOICE: her current mood also shapes HOW she sounds - happy/surprised
  replies are spoken brighter, sad/relaxed softer (Chatterbox Turbo only;
  measured to cost zero extra synthesis time). Neutral = her tuned baseline.
- HER DIARY: right-click -> "Open Diary" opens data/diary.md - one short
  line per day, in her own words, written automatically after she has heard
  enough of your day (it piggybacks on her memory journaling, at most once
  per day). It is a plain text file: read it, or delete it, anytime.
- HEAD PATS & GIGGLES: give her head a quick little tap (press and release,
  no drag) and she giggles - a real giggle in her own voice, plus a happy
  face and a nuzzle like she's leaning into your hand. Works in any pose and
  mode. A slow press-and-hold still tilts her head (the old head-drag); a
  fast tap is a pat. Laugh words in chat ("haha", "lol", "giggling"...) make
  her giggle too. The giggle is a short sample synthesized in her voice the
  first time she speaks each session, so it plays instantly and costs no GPU
  mid-pat. When muted (the On/Off voice toggle) she still does the happy face
  + nuzzle, just silently - and she never giggles over her own reply.
- MODE -> ORBITING: when Orbiting is on, grab one of Lily's hands and drag left
  or right to turn her whole model; she stays turned where you leave her.
  Dragging her anywhere else still moves the window.
  You can also grab her head (face area): drag horizontally to turn her head
  left/right and vertically to tilt it up/down. Her head turn is limited to a
  human range (~72deg turn, about 35-40deg tilt), so she does not flip like a 360deg toy.
  MODE -> NORMAL switches back, and MODE -> RESET TURN / RESET HEAD reset the
  body turn / the head turn respectively. Her turn is remembered next time you
  launch her.
- You can also use the Lily icon in the Windows system tray (bottom-right,
  possibly under the ^ arrow) to show Lily, resize her (including Custom Size),
  show chat, or quit.



STEP 4 - CHAT WITH LILY
-----------------------
Type your message in the floating "Lily Chat" window and click Send or press Enter.

- Drag the chat window by its header to move it ANYWHERE on your desktop.
- Drag the edges/corners of the chat window to resize it.
- Its position and size are remembered for next time.
- If the chat window is hidden or lost: right-click Lily (or use the tray icon) and
  choose "Show Chat" or "Reset Chat Position".
- Alt+F4 on the chat window only hides it; use "Show Chat" to bring it back.

ATTACHING FILES FOR LILY TO READ (+ BUTTON BESIDE THE MESSAGE BOX):
- Click the + button on the bottom row (left of the message box) and pick one
  or more files. They appear as chips just above the message box; click the x on
  a chip to remove it before sending.
- Works with: poems/stories and other plain text (.txt), Markdown (.md), code and
  config files, CSV/TSV, JSON/XML/YAML, HTML, RTF, PDFs with selectable text,
  Word documents (.docx/.docm), OpenDocument text (.odt), and images
  (PNG/JPEG/WebP/GIF/BMP and other common picture formats).
- Type what you want Lily to do with the file(s) in the message box - for example
  "Lily, what do you think of this poem?" or "Summarize this document in three
  points" - then click Send (or press Enter). Lily reads the attached file
  content as context and answers/commentates/suggests based on it.
- You can send an attachment with the message box empty: Lily then gives her
  general thoughts on the file.
- Up to 6 files can be attached to one message, up to 25 MB each. Long documents
  are trimmed to roughly the first 20,000 characters so replies stay responsive
  (the attachment tooltip shows how much text was read).
- Images are looked at by a vision model. If the selected model cannot see
  images (for example trial_lily), Lily automatically uses gemma4:e4b for that
  one reply and shows a small note saying so. Text-only file attachments work
  with any chat model.
- Old Word .doc files are not supported - save them as .docx or PDF first.
  Password-protected PDFs and scanned/image-only PDFs (with no selectable text)
  cannot be read; something like "not supported yet" or "no selectable text"
  appears above the message box if a file cannot be read.
- Everything is offline: files are read locally on this PC, and only their text
  (or the image itself) is passed to your local Ollama model. Nothing is uploaded.

TTS ENGINES (WHICH ENGINE SPEAKS LILY'S REPLIES):
- Click the gear button (top right of the chat window) to open the settings.
  The "Voice engine" row lists the available offline TTS engines:
  PocketTTS (always installed) and Chatterbox Turbo.
  Engines that are not installed yet show "(not installed)" in the list.
- Select an engine and Lily will use it for speech (the choice is remembered).
  If the selected engine is not installed, speech falls back to PocketTTS.
- **Off (no voice - frees memory):** pick "Off" at the top of the Voice engine
  row to run Lily as a text-only companion. No TTS worker is started or kept
  alive (PocketTTS / Chatterbox Turbo / Nano all stay off), any TTS worker that
  was already running is stopped right away (its model leaves VRAM/RAM), and
  giggle audio is skipped too. Setup still installs the engines - this is just
  the switch. The reply mute toggle shows "Off" while the engine is Off; pick
  PocketTTS or Chatterbox again whenever you want her to talk.
- **Chat text size (accessibility):** in the same gear settings panel, the
  "Chat text size" row has - and + buttons (10-22 px, default 13 px) plus
  Reset. It resizes conversation bubbles and the message box; the choice is
  remembered on this PC.
- PocketTTS is the bundled engine (assets\voice-engine). Chatterbox Turbo is
  optional and needs its Python packages installed first:
  - Chatterbox Turbo: run setup-lily.bat and answer Yes to the GPU voice
    question, or run  powershell -NoProfile -ExecutionPolicy Bypass -File
    ".\scripts\setup-chatterbox.ps1"  (creates tts-env-chatterbox from
    requirements\tts-chatterbox.txt, including CUDA PyTorch).
- The model weights download automatically the first time the engine is used
  (needs internet once). Your selected voice clip is used as the voice
  reference for every engine.
- GPU SPEED (Chatterbox Turbo): the chatterbox venv now has CUDA-enabled torch
  (2.6.0+cu124), so Chatterbox Turbo loads onto the NVIDIA GPU automatically
  (no setting needed; set LILY_TTS_DEVICE=cpu to force CPU). On the GTX 1660
  Super this is ~4x faster than CPU and faster than real time - a 191-character
  chunk synthesizes in ~8s for ~10s of audio - which removes the mid-reply
  buffering/pauses. The first request after a backend restart still takes
  ~40s (one-time GPU model load); picking an engine in settings preloads it
  in the background so replies usually skip that wait.
- PocketTTS runs on CPU (no GPU needed).
- VRAM BUDGET (6GB card): only one cloned engine belongs on the GPU at a
  time. Chatterbox Turbo (~3.3GB) + a small 4B chat model like lily-g4b
  (~2.7GB) fit together (~5.7GB used). Chatterbox + an 8B chat model
  (e.g. L3-8B-Lunaris) do NOT fit - the chat model spills to CPU and both
  slow down. Use lily-g4b (or another <=4B model) when chatting with
  Chatterbox Turbo; Lunaris is fine with PocketTTS on CPU.

LILY'S VOICE (UNDER THE MESSAGE BOX):
- Voice dropdown: pick which custom voice Lily speaks with. Each file in the
  voices folder is one voice (the file name is the voice name).
- > (play) button: hear a short preview of the selected voice.
- + button: add a new voice. Pick a 5-15 second clip of one person talking; it is
  copied into the voices folder and previewed right away.
- On/Off button: turn Lily's spoken replies on or off (Off also stops her mid-sentence).
- New clips dropped straight into E:\Projects\lily-desktop\voices appear in the
  dropdown within a few seconds. "Open Voices Folder" is in Lily's right-click
  menu and the tray menu.
- Everything about voices is offline: the voice is cloned from your clip on this PC.
  See voices\README.txt for tips on good voice clips.
- Speaking the same text with the same voice always gives the same audio
  (identical requests are reused, so repeats sound identical). Different texts
  or different voices still sound different.

HER MEMORY (and how she reacts to you):
- Her conversations are saved locally (data/chat-history.jsonl): close the
  app and reopen it and the recent conversation is still there, and she
  remembers the gist of it while you talk.
- Every few messages she quietly distills durable facts about you (what
  you're studying, your projects, your plans) into data/memory.json -
  100% on this PC, nothing ever leaves it. Ask her "what am I studying
  for?" days later and she'll know. She only brings up remembered things
  when the conversation actually touches them - she won't fixate on them
  or steer chats toward them; her personality stays hers.
- Memory is organic: facts only come from things you actually tell her, and
  ones you stop mentioning fade away after about a month (bring them up
  again and they stick). She stores what matters and forgets the rest.
- Clean slate button: double-click "Erase Lily's Memories.bat" (or run
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\erase-lily-memories.ps1). It asks for a typed YES, stops Lily first,
  then deletes her memory files AND any log residue that could contain
  conversation fragments (data/memory.json, data/chat-history.jsonl,
  data/session.log, old data/backend.*.log) and NOTHING else - your
  settings, voice clips, models and code are never touched. The next
  launch is a genuine first meeting: no memories, no transcript, brand new.
- Her face reacts to the emotion in your messages ("had a fun day" -> she
  looks happy for a moment, then settles back). This is pure local keyword
  matching - it costs no GPU and never delays her voice.
- Memory is plain local files you can open, read, or delete anytime
  (delete data/memory.json to wipe what she remembers; delete
  data/chat-history.jsonl to erase the transcripts).


TALKING TO LILY (MICROPHONE):
- Mic button (bottom row, left of Send): click it to start talking, click it
  again to stop. What you said is transcribed offline on this PC and written into
  the message box so you can check it, then press Send (or Enter).
- Settings button (gear icon, top-right of the chat header beside the model):
  choose how the microphone works:
  * Mic button   - click the mic button to start, click again to stop (default).
  * Open mic     - always listening while the chat window is visible; just speak.
                   Silence is ignored; each spoken phrase is transcribed and put
                   in the message box. Click the mic button to pause/resume open
                   mic. Lily's own voice is ignored while she is speaking. Open
                   mic pauses when the chat window is hidden (Alt+F4) and starts
                   again when you show the chat window.
  * Push to talk - hold the chosen key while you talk, release to stop. The key
                   is shown on the "Push-to-talk key" button; click that button
                   and press the key you want to change it (Esc cancels). You can
                   use a single key like V or Right Ctrl, or a combo (for a combo
                   the main key is used, e.g. Ctrl+V -> V). You can also HOLD the
                   mic button itself to talk in this mode.
                   The push-to-talk key works while the Lily Chat window is
                   focused - click anywhere in the chat window except a text box
                   first. While you are typing in the message box (or any other
                   text box), the key types normally: if your push-to-talk key is
                   F, "for" is typed as "for" and does not start recording. To
                   talk while the message box has the caret, hold the mic button
                   (or click the header/messages area and hold the key). Open mic
                   keeps listening while you use other apps.
- "Send right away?" (in the same settings panel): when ON, every transcription
  is sent to Lily immediately instead of waiting in the message box - it works
  in every mic mode (Mic button, Open mic, Push to talk). If a transcription
  finishes while Lily is still answering, it waits and is sent as soon as she is
  ready. When OFF (default), speech is placed in the message box so you can
  review it and press Send yourself.
- Your mic settings are remembered between launches.
- Everything is offline: the mic is transcribed by the bundled faster-whisper
  model in assets\whisper\base.en (downloaded once by setup-stt.ps1 / setup-lily.bat)
  using the Python packages in tts-env, through the backend proxy (STEP 2 must be
  running). No audio leaves this PC.



LILY'S EXTRAS - THE KEEPSAKE-DRAWER BUTTON UNDER THE GEAR (chat window)
-----------------------------------------------------------------------
Everything new lives in the chat window, NOT in Lily's right-click menu. In the
chat header the gear (settings) has a small keepsake-drawer icon right under it
("Lily's extras - notes, rain, cosmetic, study, doodles, keepsakes"). Click it
to open a panel with six tabs:

  NOTES     Sticky notes layer + daily routines.
            - "Pin notes above the chat" shows a small translucent notes strip
              above the messages: your Remind-Me clipboard notes, open loops
              (things you said are coming up, e.g. "interview Tuesday") and
              Lily's gentle notes.
            - Each note has a check button (done - it leaves the list and is
              counted for tonight's check-in) and an x (dismiss).
            - Type a note and press Add to put it on the Remind-Me clipboard
              (Lily can see it when you ask about your agenda). You can also
              pin a quick sticky note from the star button beside + in chat.
            - "Ask Lily for a gentle note" leaves a small kind line on the layer.
            - Routines (once a day, skippable with "not now"): in the morning she
              asks what one thing you want to get done today and reads your
              notes/open loops; in the evening she asks how today treated you,
              mentions what you got done and asks how an open loop went.
  RAIN      "Rain on the window" - procedural ambience made live in the browser:
            Rain on glass, Wind, Lo-fi radio and Fireplace. No audio files, no
            downloads. Lo-fi radio is a 3-track playlist (Rainy Window, Late
            Study, Slow Sunday - each ~40 seconds of electric-piano chords, soft
            bass, boom-bap drums and vinyl dust) generated live by the app and
            cycled automatically; the first track renders on first click (a
            second or two) and the other two finish rendering in the background.
            Fireplace is a synthesized crackle of embers over a warm low roar.
            Presets: Rain on the window, Cozy night (more lo-fi, less wind) and
            Fireside, or mix the four layers and volume yourself. With "Focus
            rain" ticked the rain mix starts with Focus Mode and stops when the
            timer session ends.
  COSMETIC  (the "Cosmetic" tab; Desk Drawer + Decorate chat)
            Everything starts OFF so the desktop is clean - just Lily, nothing
            to untick while orbiting. Turn on only what you like:
            - Props: desk lamp (click it in her window to cycle Dim -> Cozy ->
              Normal -> Bright -> Very Bright), coffee mug on a slim modern side
              table (steams when you send a message), plant (grows slowly over
              ~8 weeks), polaroid, stack of books, seashell.
            - Roommates: Mochi (curls up near the keepsakes) and Lumi (drifts
              near her shoulder) - the two bundled pet VRMs. Tap a pet for a
              little hop; they react when she speaks.
            - Decorate chat: pick a chat color preset (Default blue/black is
              always there, plus Midnight purple, Forest, Rose, Amber, Mint,
              Deep ocean, Mono) or choose your own chat background and accent
              colors with the color wheels. Text color switches automatically
              for dark or light backgrounds; "Reset to default" restores the
              original blue/black.
            - Chat: "Show message timestamps" (small time under each bubble,
              restored history included; on by default).
  STUDY     Read with me: "Choose a document..." (PDF, txt, md, html, docx...)
            -> she reads it aloud in your chosen voice at normal (1.0x) speed,
            chunk by chunk. Controls: rewind 5 seconds, play/pause, forward
            5 seconds, and a YouTube-style player bar - click anywhere on it, or
            grab it and drag back/forward, to jump to that part (after she
            finishes you can click/drag back and she re-reads from there). Your
            place is bookmarked automatically on this PC and resumes next time.
            "Bookmarks" (beside "Chat about this") lets you add your own
            timestamped notes: type a note (optional), press "Bookmark here",
            then jump to a bookmark or delete it with its x. "Chat about this"
            sends the current excerpt to chat so you can talk about it. "Unload"
            clears the book (and its bookmarks).
            Lily's seated/Journaling poses are on her right-click Pose menu.
  DOODLES   Lily's sketchbook: "New doodle" makes her doodle something small
            (drawn live as an SVG shape - no images saved, no GPU). Click any
            sketch to send it to chat as a sticker. "Lily can send doodles?" is
            OFF by default so her replies stay plain text; turn it on if you
            want her to add a little sticker to fitting replies. In the chat
            input row the star button beside + opens a 2-in-1 popup: Doodle
            (pick one to send) or Sticky note (write a quick note and pin it).
  KEEP      Keepsakes: Question Jar (one small question a day - write your
            answer and press Save; old answers show below); Reply to her diary
            (her daily diary lines are listed with a write-back box - she
            remembers your margin replies when you talk about the diary); and
            "Our Year with Lily" - builds a private, offline HTML keepsake in
            data\our-year-YYYY.html (memories, diary lines + your replies, jar
            answers, doodles, little wins, focus sessions) and opens it.

Notes:
- Notes / routines / sketchbook / keepsakes / reading need the backend running
  (STEP 2), like the rest of chat. Props/roommates need the desktop app.
- "Our Year" is desktop-only (it opens the file with your default viewer).
- The notes layer never logs your note text: the backend log records counts only.
- The honesty rule is now part of the persona starter text and both Modelfiles,
  and the backend always attaches a short honesty guardrail to the system field
  for every model/persona: if you claim something strange or impossible (an
  animal living on the moon, a made-up phone feature), Lily should say she is
  confused / does not think that is real and ask you to explain instead of
  playing along or inventing facts. Prompt-level steer only - tiny local GGUFs
  can still slip, so call her out when she does.
  Existing installs: add the honesty sentences to your persona prompt (the
  "Load example" button in the personality window has the new text), and rebuild
  a Modelfile model with:  ollama create lily-g4b -f Modelfile.lily-g4b

CHATTERBOX NANO (OPTIONAL, LOCAL TEST ENGINE)
---------------------------------------------
The voice engine dropdown (gear -> Voice engine) lists PocketTTS, Chatterbox
Turbo, and - on this PC only right now - "Chatterbox Nano (110M)". Nano is the
lighter/faster Chatterbox variant (same architecture, 110M instead of 350M).
It loads faster and uses less VRAM, but its voice match drifts more than Turbo
(it can even pick up an accent from your reference clip). Turbo stays the
default-style voice; Nano is there to A/B for yourself.
- It needs a chatterbox package that supports nano=True. The ResembleAI GitHub
  master (still version 0.1.7) adds it; pip's 0.1.7 release does not yet, so
  setup-chatterbox.ps1 / requirements still install the plain package and Nano
  shows as "(not installed)" on a fresh PC until the installer is updated.
- Do not re-run setup-chatterbox.ps1 on a PC where Nano is already working - it
  would overwrite the patched package.
- Nano is desktop-only for now; the phone app still uses Turbo/PocketTTS.

QUICK SUMMARY (WHAT TO TYPE AFTER A REBOOT)
-------------------------------------------
ONE-COMMAND OPTION (easiest): double-click "Start Lily.bat" in this folder,
or run:  powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\start-lily.ps1"
(The project root keeps only the double-click .bat launchers; every PowerShell script lives in scripts\.)
It checks Ollama, starts the backend in its own window, WAITS until the
backend is healthy, cleans up any stray Lily workers, skips anything already
running (no duplicate instances), and only then launches Lily - in the right
order, every time. The manual steps below still work exactly the same.

Window 1 (only if Ollama is not already running):
   ollama serve

Window 2 (keep open):
   cd E:\Projects\lily-desktop\backend
   node server.js

Window 3 (launches the VRM app):
   cd E:\Projects\lily-desktop
   npm start



IF SOMETHING DOES NOT WORK
--------------------------
- "node is not recognized": install Node.js, then close and reopen PowerShell.
- "npm is not recognized": reinstall Node.js (LTS), then reopen PowerShell.
- "ollama is not recognized": install Ollama, then close and reopen PowerShell.
- Proxy says port 3001 is already in use: an old proxy is already running. Either use
  it, or close the old PowerShell window running server.js and start it again.
- Proxy prints an Ollama connection error: Ollama is not running. Do STEP 1 first
  and confirm "ollama list" shows gemma4:e4b.
- "electron: not found" or "npm start" fails: run "npm install" in
  E:\Projects\lily-desktop, or launch with:
     .\node_modules\electron\dist\electron.exe .
- Chat still works even if the proxy window is closed (the app can talk to Ollama
  directly), but always start the proxy as shown above for normal use - spoken
  replies and microphone transcription need the proxy (and the Python workers it
  starts).
- Chat window says "Voice unavailable: backend proxy not running...": start the
  backend (STEP 2). The chat window shows this when you send a message.
- Chat window says "Voice unavailable: sherpa-onnx is not installed...": run
  "python -m pip install sherpa-onnx numpy" (or re-run setup-lily.bat), then restart the backend.
- Microphone says speech-to-text is unavailable or the model is missing: run
  powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\setup-stt.ps1"
  (or re-run setup-lily.bat), then restart the backend.
- Chatterbox Turbo goes silent (or "TTS timed out") while PocketTTS still works:
  the GPU is out of room - Chatterbox is the only engine that uses VRAM. Fix:
  close stray Lily workers with  scripts\clean-lily-workers.ps1, free the chat
  model with "ollama stop <model>" if VRAM is tight, keep GPU-heavy apps
  (Discord, browsers) closed while chatting, and use a 4B-or-smaller model with
  Chatterbox Turbo (an 8B model + GPU voice does not fit 6GB). When shutting
  down: quit Lily first, then Ctrl+C in the backend window and WAIT for the
  prompt to return before closing it - closing the window with the X orphans
  the Python workers, and they keep holding VRAM until killed.
- Voice add fails with "needs ffmpeg": that clip is an MP3/M4A/etc. Install ffmpeg,
  or convert the clip to a WAV file and add that instead.
- Chat window says "Speech-to-text unavailable: backend not running...": start
  the backend (STEP 2). Microphone transcription needs it.
- Chat window says "Could not read [file]..." or "This file type is not
  supported": check the file. Old .doc files must be saved as .docx or PDF,
  PDFs need selectable text (not just a scan), and the file must be under 25 MB.
  If PDFs cannot be read because pdf-parse is missing, run "npm install" in
  E:\Projects\lily-desktop and restart the app.
- Chat window says "The selected model ... can't view images": no installed
  Ollama model supports vision. Run "ollama pull gemma4:e4b" once (needs
  internet), then try the image again; other file types still work.
- Chat window says "Microphone unavailable: ...": check that a microphone is
  plugged in and that Windows Settings > Privacy & security > Microphone lets
  desktop apps use it. Close other apps that may be holding the mic, then click
  the mic button again. If Open mic failed, it pauses - click the mic button to
  retry once the mic works.
- Push-to-talk key does nothing in another app: the key is listened for while
  the Lily Chat window is the focused/active window (click the chat window first,
  away from a text box). While you are typing in the message box the key just
  types normally, so hold the mic button to talk from there. Open mic is the mode
  that keeps listening while you use other apps.
- "I did not catch any words": the recording was silent or too quiet - speak a
  little louder/closer, and hold the push-to-talk key for the whole sentence.
- To stop everything: right-click Lily and choose "Quit Lily", then press Ctrl+C in
  the proxy window (and in the "ollama serve" window if you started it yourself).
  OR simply double-click "Stop Lily.bat" (or run powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-lily.ps1) - it closes the
  app, the backend and its window, any leftover workers, and frees the Ollama
  models' VRAM immediately, all in the right order. Safe to run when nothing is
  running; it only touches Lily's own processes and port 3001.
