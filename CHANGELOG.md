# Changelog

A running record of what changed in Lily Desktop. Newest at the top.

## 2027-01-02 - Full cast pack, built-in Game Night folder & launcher fixes (v1.2.1)

- **Full cast pack now ships:** all seven avatars **Lily.vrm**, **Noah.vrm**, **Violet.vrm**, **Iris.vrm**, **Ren.vrm**, **Oren.vrm** and **Assistant.vrm** plus the two pets (**MochiPet.vrm**, **LumiPet.vrm**) and all seven reference voices (**lily cozy gentle and encouraging.wav**, **Noah.wav**, **violet.wav**, **Iris.wav**, **Ren.wav**, **Oren.wav**, **assistant.wav**) are included in `assets\avatars\` and `voices\`; the repo ZIP no longer leaves out half the cast.
- **Game Night now ships inside the app:** the ten Desktop games, their Ogg voice clips (4,112 clips) and the Bouquet backgrounds live in the repo `games\` folder. Right-click avatar / tray -> **Games - Lily's Game Night** reads from the app's own `games\` folder (resolved relative to the app root, with a Desktop fallback for older copies), so no files need to be placed on the Desktop; the legacy `/api/games` door serves `games\` first too.
- **Launcher fixes for Windows 10 and 11:** every `.bat` wrapper now uses CRLF line endings and pauses on any non-zero exit. **Start Lily Phone.bat** / **Start Lily.bat** show exact next steps instead of closing silently when the HTTPS certificate, pairing token, Node.js or `backend\server.js` is missing; they exit with a clear error if the backend or app fails to start. Scripts resolve paths from their own location (no hardcoded `E:\Projects\lily-desktop` fallbacks).
- **USB-tether helper hardening:** `scripts\docked-network.ps1` falls back cleanly if `Get-NetAdapter -IncludeHidden` is rejected (Windows 10 PowerShell 5.1) or if no USB-tether adapter is plugged in, exiting 0 without a UAC prompt; `scripts\docked-watch.ps1` is unchanged and exits by itself when phone mode stops.
- **Privacy audit/cleanup:** `.gitignore` adds an explicit safety net for certificate/key/pairing-secret files; removed a test-phone serial and an owner file path from older changelog lines; docs/setup now say 97-check security suite (was 96).

## 2027-01-01 (final) - Offline Game Night, optional Checkers jumps, mobile controls & USB-tether safety (v1.2.0)

- **Checkers - captures are now optional:** if a jump and a normal step are both available, both are legal for you and for the AI. Multi-jump chains still keep jumping once you choose one (same piece continues), and the AI minimax uses the identical rules so it captures when it is worthwhile without being forced into bad jumps. Help, status text and hints updated ("pieces that can capture" instead of "must capture"). No new voice clips.
- **Game Night on the phone is now 100% offline in the APK:** all ten games plus 4,112 Opus voice clips (35.89 MB) and the Bouquet backgrounds ship as a 40.31 MB local pack in `lily-pocket/app/src/main/assets/games/`. GameNight.kt serves only those bundled files through a local fake origin with Range support, `Cache-Control: no-store` and `LOAD_NO_CACHE` - no `/api/games` call, no PC, no Wi-Fi and no token needed; it opens instantly and plays in airplane mode.
- **Phone game polish/perf:** portrait locked; page-level horizontal swipe locked on every game (Bouquet hand cards still scroll horizontally inside the hand); phone always uses the 2D table view; Petal Drop compact layout (six rival mini-boards in one row, own board 188x451, compact HUD, status + seven touch buttons fit 374x779); Petal Fleet gets a spring-return horizontal steering **joystick** plus gas/brake/items/reset/camera/pause (touch pad only appears during a race); Mini Golf gets a compact phone HUD/scorecard and verified drag-to-putt/tap controls; start cards fixed for WebView; `AvatarPanel(active = !gameNightOpen)` pauses the 3D avatar during Game Night (Bouquet memory PSS ~926 MB -> ~475-560 MB, idle CPU much lower).
- **Mini Golf turn-hang fixed:** a ball micro-creeping on the cup slope could leave the turn stuck in `moving` forever. Added `shotClock`/`shotSlow`: a ball under 10 px/s for 1 s (or 20 s total) settles, plus a tick self-heal that finishes a stranded turn. Two full 9-hole games verified with 0 stalls.
- **Voice batch (frozen at 4,112 keys / 0 missing):** all 650 Violet clips re-baked with Violet3; Petal Four cast expanded to 44 lines each with an anti-repeat picker; Cheat gets Assistant turn prompts for all 13 ranks, wrong-call roasts and chaos reactions (4-card claims/huge pile/human caught bluffing); Pool gets double-pot chaos. `wire-voice` rebuilt all maps: 4,112 keys, 0 missing clips.
- **Iris final look:** warm light-medium golden-beige skin, mature face, honey-gold eyes and high-waisted dark navy trousers; deployed to Projects + DEMO (`Iris.vrm` 16,159,220 B, sha `6F58FEDD3CE3`).
- **USB tethering can no longer hijack the PC's internet:** Windows gives a USB-tethered phone a low interface metric (often 25 vs Wi-Fi 35), routing all PC traffic + DNS through the phone and sometimes leaving the PC offline after tethering is switched off. `scripts/docked-network.ps1` now pins USB-tether adapters (RNDIS / Remote NDIS / USB Ethernet / CDC-NCM) to metric 9000 (IPv4+IPv6) so Wi-Fi/Ethernet keeps the internet while the on-link USB subnet still reaches Lily on 3443; it also removes leftover default routes on disconnected tether adapters, resets leaked tether DNS on Wi-Fi/Ethernet back to DHCP and flushes DNS. New hidden `scripts/docked-watch.ps1` (launched by `Start Lily Phone.bat`) handles tethering switched on/off after launch and exits when phone mode stops; new `Fix PC Network.bat` / `scripts/fix-pc-network.ps1` rescues a PC stuck after tethering (also renews DHCP if Wi-Fi/Ethernet lost its default route).
- **Security:** full suite **97/97 pass**. Fixed an F15 false-positive where the `/games` auth cookie regex used `.exec(cookie)` and tripped the "no process exec" scan - changed to `.match(...)`.
- **Phone build:** final debug APK **build 30** (60.05 MB) built and installed on the phone (the test phone); all ten Game Night games opened and rendered on-device, Cheat challenge window, Mini Golf, Petal Fleet and Petal Drop checked on the actual Android WebView. Temporary WebView debugging line removed before the final build. Clean-install feedback fix: the first-run pairing screen now has **"Play Lily's Game Night offline (no PC needed)"**, opening the bundled Game Night grid before pairing. Fresh-install test verified (pairing screen -> offline grid -> airplane-mode Mini Golf Tee off). Setup-lily/README/INSTALL now carry Norton Quarantine restore + safe STT-skip guidance (missing setup-stt.ps1 branch verified).
- **P.S.** Checkers no longer forces you into a jump that hands the computer a free win. The flowers demanded fairness; the flowers got fairness.
- **Cheat - human challenge window on every friend's play (2027-01-01 later):** after any friend plays, while another friend is next, the AI now waits a short `challengeWindow` (4.5 s default, 120 ms in fast tests) and lights the **Cheat!** button - so you can call Cheat on *any* friend's play, even when it is not your turn yet. `doChallenge(idx)` accepts a human challenger out of turn, `finishReveal` uses the stored `lastPlay.challenger`, `canHumanChallenge()` allows the window while an AI turn is pending, the hint text says who claims what and who plays next, and the help copy explains the window. Applied to Desktop + phone pack copies; headless test and on-device CDP check passed (button enabled after Lily's play while Iris is next, challenge succeeds). No new voice clips.
- **Mini Golf phone WebView blank-after-Tee-off root cause fixed:** the real Android WebView reports CSS `100vh` as **0** (while `innerHeight` is 748), so `body`/`#app` collapsed to 0-16 px once the fixed start overlay hid and the 2000x1200 canvas was clipped to a thin strip. Phone copies now include `#lily-minigolf-size` JS: sets explicit pixel height (from `visualViewport.height` / `innerHeight`) on `html`, `body` and `#app` on load/resize/orientation and re-fires `resize` for `fitCanvas`. Verified on the phone: course, HUD, scorecard and touch hint all render after Tee off.
- **Petal Fleet phone layout + controls cleanup:** root cause of the screen shifting/camera mess was real horizontal overflow - `layoutSplit()` forced 3 columns with a 120 px min cell height (gridW 608 px on a 384 px phone) and `.hud-controls` was 730 px wide. Now on phones (`innerWidth <= 760`) the grid is **2 columns x 3 rows** (6 players: 176x110 px panes, grid 367x350, fits 384x748), `#hotbar` is moved below the board and shrunk (46 px slots, 17 px icons), `.hud-controls`/keyboard hint/HTML `.touch-controls` emoji arrows are hidden, topbar hides during a race, race toast is 10.5 px, pane labels are 7-8 px, HUD is a compact column (Position/Lap/Time/Speed + standings), `touch-action:none` on the canvas and `overflow-x:hidden/overscroll-behavior-x:none` + pan-y lock stop page dragging. Kotlin joystick (build 22) kept: 190x78 dp capsule, action buttons 13 px, gas/brake 72/56 px. Verified headless (scrollWidth 374, no overflow) and on phone via CDP (384x748, scrollWidth 384, split 367x350, hotbar below board, HUD compact).
- **Petal Drop phone controls rebuilt + wording:** phone-only CSS now makes the touch buttons big thumb targets in two rows - row 1: left / down / right / Hold (4 x 54 px tall, ~69 px wide on phone), row 2: Drop (56%, 60 px) + rotate rotate-ccw (22% each, 60 px); **Hold swapped with the rotate buttons** per owner, and holding left/right/down via pointer events now glides via `heldActs` in the smooth repeat loop (same feel as keyboard). Topbar/brand hides while `drop-playing` so the board shifts up (~83 px in the 374x779 test) and everything fits with no scroll. Header subtitle updated to *"A Lily's Game Night falling block battle hosted by the Assistant, plant flowers, clear lines bury your friends"* on Desktop + phone copies.
- **Bouquet subtitle trimmed:** header now reads **"A Lily's Game Night card game"** (removed "flower powers, friendly chaos, zero microtransactions") on Desktop + phone copies.
- **Cast picker icons fixed:** the newer iris/lotus emoji rendered as empty tofu boxes (Iris and Ren) on Windows; `cast.html` now draws every flower with the same inline SVG art as the games (`makeFlowerSvg`: lily, clover, violet, iris, lotus, marigold, star, rose, daisy, tulip) on the coloured badge, so Iris and Ren show their real flowers and custom friends stay consistent. Verified render: all 7 built-in cards each carry their SVG badge.
- **Cast picker can be turned back on from desktop Settings:** the chat gear panel now has a **Cast picker** section with **"Show the cast picker when the app starts"** (new `character:get-picker-on-launch` IPC + `getPickerOnLaunch`/`setPickerOnLaunch` preload bridges), so a user who unchecked it on the picker can re-enable it without digging into the tray menu.
- **Chat header back button restyled:** the tiny round `‹` glyph is replaced by a 14 px SVG chevron in a 24x24 px, 4 px-radius button matching the gear/extras header buttons (same tint, border, hover, active press).
- **Desktop seiza pose hands fixed:** desktop `poseSeiza` in `pet.js` now uses the phone's tuned arm placement (hands `handY +0.030`, `handZ 0.18`, wider elbow poles ±0.72, ±90° `handTwist` palm roll) - direct copy of the mobile animation fix, no redesign.
- **Actions toggle wording (2027-01-01 final):** desktop Chat Settings label is now **"Let character use *actions* on their own"** (helper copy updated to "your character" / "they"); mobile Settings got the same toggle under the Prompt box, stored per friend.
- **Mobile per-character Prompt/add-on cache:** the phone stored the Prompt/add-on draft, sync copy, style sliders and action toggle under single global preferences, so switching friends carried the previous friend's text over. `LilyStore` now keys them per character (legacy un-suffixed keys read as Lily's cache), `pickCharacter` resets to each friend's cached sheet then refreshes from the PC, and stale in-flight refreshes are ignored after a switch - each friend opens on a clean add-on sheet, same as desktop.
- **Mobile Assistant VRM sitting-pose float fixed:** the chibi Assistant's special camera framing followed the pose drop at full 1.85x, pushing the camera target too low (antenna clipped / body floating in sit and seiza). Camera target now follows the pose at 0.35x - stand, sit and seiza all stay grounded and in frame (verified against Iris with the same poses).
- **Mobile Assistant VRM framing fixed:** the Assistant is a chibi (head bone at ~1.0 m but head top ~1.53 m), so the phone's head-bone framing cropped and blew it up to fill the screen. Pocket `avatar/app.js` detects the Assistant by VRM meta title and frames it by its bounding-box centre with `avatarExtentMul = 1.85` - same screen proportion as the rest of the cast; verified by Electron render (full robot body fits with headroom).
## 2027-01-01 (very late) - The cast update: contacts on Desktop + phone, Game Night voices & chaos, VRM rounds, Games menu (local WIP, not pushed)

- **Cast / contact system (Desktop):** each friend is now a contact you pick before Lily loads - **"Who are you talking to?"** opens on launch with the cast + **"+ Add a friend"** (your own VRM, voice clip and personality). Right-clicking the avatar -> **Avatar (switch character)** (or tray -> **Switch character...**) does a full character switch: VRM, baked personality sheet, default voice, chat thread, model context, memory, diary, spontaneous musings, study log, persona add-on and roleplay/free-actions toggle all follow the chosen friend.
- **Per-character data:** `data/characters/<id>/` holds each friend's thread/memory/diary/persona/toggles; on first run the old single files move into `data/characters/lily/`; custom friends live in `data/custom-characters/<id>/character.json`; the active friend is remembered in `data/settings.json` (`activeCharacter`).
- **Chat header < button:** a small round **<** left of the character's name reopens the cast picker (current friend ticked) so switching is one click away - the header stays draggable.
- **Backend roster API:** `GET /api/characters` + `GET /api/active-character`; chat, persona, soul, memory and diary routes accept a `character` parameter; the phone follows whichever friend is active on the desktop.
- **The Assistant gets a body (`Assistant.vrm`, 567 KB):** our robot friend from the Issue #3 comic is now a VRM 1.0 model built from scratch - white chibi robot, black visor with cyan glowing eyes, pink antenna ball on a spring bone, charcoal suit with white shirt bib, crimson tie, belt and proper black trousers, white boots. Rigged on the full humanoid skeleton (poses, moods, idle sway, look-at), so he is back in the cast picker on Desktop and phone. (While he had no model he had been hidden from the roster - that is gone; `avatar: 'Assistant.vrm'` in `characters.js`.)
- **Erase Lily's Memories asks who:** lists your friends (built-in + custom) and asks *Who? (name or ALL)* before a YES confirmation; wipes that friend's thread/memory/diary/persona-memory/spontaneous/study data (+ legacy root files and logs), leaves settings, add-ons, voices and custom identities alone. Headless/test options `-Who / -Yes / -DataDir`.
- **Games menu (Desktop):** right-click the avatar or tray -> **Games - Lily's Game Night** lists the ten Desktop game files (Bouquet, Petal Drop, Mini Golf, Pool, Bingo, Chess, Checkers, Petal Four, Cheat, Petal Fleet) and opens each in its own locked-down window: separate storage bucket, only `file://` inside the Desktop folder (plus data/blob) is allowed, every network request cancelled, `sandbox: true`, no Node/preload, popups and navigation denied, permissions denied. Missing files show greyed out. 100% offline.
- **Phone side (lily-pocket, same release window):** the header **<** opens the same cast picker on Android with the PC's roster (dots, taglines, check on the active friend, custom friends included); picking a friend switches the saved thread, default voice, avatar download and persona; the roster is cached on the phone so it still lists friends while reconnecting; the PC's active friend is adopted automatically on first connect. Phone chats send the active `character`, and the phone now uses the same backend reply/voice hand-off as the desktop (details private).
- **"Generating voice..."** is the chat status line now (voice dropdown tooltip no longer says "Lily's voice").
- **Voice list fallback:** if the backend proxy is offline, the chat window asks Electron for the installed voices directly so the dropdown still works.
- **Lily's Game Night (Desktop prototypes, not in repo):** all ten games speak with the cast - **3,916 baked voice clips** (base lines, Petal Fleet, Cheat claim phrases, The Assistant host, audit fixes, chaos reactions, Petal Drop call-outs, poems), one-at-a-time queue with bubble + clip together and AI pacing; **"You" (player) lines removed everywhere** (guard in the engine + call sites); **chaos reactions** (Mini Golf ball-on-ball + lip-out; Petal Fleet rocket hit / blocked / crashed; Petal Drop blame + call-outs); **hidden poems** (one poet per game, five quick clicks on the title - four lines recited line by line in their voice); **owner audit fixes** (7 marked lines applied); Petal Four rename; Cheat claim clips re-baked for real phrases ("One Ace".."Four Aces").
- **VRM rounds 4-13:** Iris approved (15,845,384 B), Ren original approved (16,008,536 B), Oren final (full sleeves, original shoes, no bangle, 14,436,312 B), Violet rounds 11-13 ("Midnight Petal" flats, crown cap fix, calf slimming, and the sitting-pose skirt flare fixed at the root - skirt spring chains no longer collide with the thigh colliders and get gentle gravity so they drape). Synced Projects = DEMO.
- **Security:** full suite 97/97 pass (F16 now counts 6 windows, all passing); erase-script stop detection aligned with `$PSScriptRoot`.
- **P.S.** The picker now asks "Who are you talking to?" before Lily even shows up - like a messaging app where everyone lives on your desktop.
- **P.P.S.** The Assistant is on a short vacation until someone builds his robot body. He left his voice on the answering machine.
## 2026-12-31 (very late, part 4) - Game Night prototypes: reverts, Cheat polish, Mini Golf status, character line pass + Petal Four rename (local prototype only)

- **Reverts after owner review (prototype files on the Desktop, not part of the repo):** `Chess - Lily's Game Night.html` and `Connect 4 - Lily's Game Night.html` went back to their original builds (138,133 B / 129 checks and 120,435 B / 111 checks - the Connect 4 file restored byte-for-byte, SHA-256 221A89B3...ABF6FB); `Checkers - Lily's Game Night.html` back to its original 125,665 B / 244-check build. The room-diorama / 3D-pieces / props / animals / party-option experiment was rejected by the owner and removed completely.
- **`Petal Four - Lily's Game Night.html` (renamed from "Connect 4" for trademark safety):** the classic four-in-a-row table game now has an original name - no Hasbro mark anywhere in the title, header, help, lines or file name. Rules, AI and the `window.PetalConnect4` API are unchanged; suite 111/111 after the rename.
- **`Cheat - Lily's Game Night.html` (Desktop prototype):** keeps the card-physics polish from the revision - cards with real thickness tumbling, bouncing and colliding onto a 3D pile, staggered flip reveals, piles swept to the challenger, seat reactions; 5 optional table scenes and 3 optional party rules (Liar's Gamble, Quick Draw, Jokers Wild - all off by default). Decorative corner props (candle, mug, stacks, the floating "THE ASSISTANT" corner icon) and any animals were stripped. 273/273 checks, 0 console errors.
- **`Mini Golf - Lily's Game Night.html` (Desktop prototype):** work stopped for now at the owner's request and saved as-is (canvas 3D terrain with hills, windmill / pendulum / sweeping gates, critters, multi-rival scorecard for up to 7 players, flower-coloured balls). The latest build is syntax-clean and boots with 0 console errors in a hidden-window smoke check; the full harness pass was cut short - notes in `minigolf-test\STATUS.md`.
- **Character line pass (personality consistency):** 276 lines rewritten across all 10 Desktop games so every friend sounds like themselves everywhere (from `Friends - Personality Consistency Audit (draft).md`): Noah got his "..." cadence back (Chess 0% -> 100%, Petal Four 5% -> 95%, Mini Golf 4% -> 92%) and shorter lines; Lily's exclamation marks dialled back (Chess 55% -> 25%, Checkers 80% -> 30%, Petal Four 67% -> 29%, Mini Golf 96% -> 27%, Petal Fleet 89% -> 37%); Ren trimmed; Iris's "~" brought from 80-100% down to 52-70% and no longer used by Lily; Violet got "darling" back in Pool and Petal Drop; no two characters share a line any more. All 10 files pass the JS syntax check and boot with 0 console errors in a hidden-window smoke test.
- **Personality follow-up after owner feedback:** Iris's "~" dialled down again (from 52-70% to 24-38% of her lines) and her reflexive "sorry" cut from up to 10 lines per game to 1-2 - she reads as confident, polite and sly instead of apologetic (no typecasting); Violet's mock-outrage lines in Petal Drop, Petal Fleet and Mini Golf rewritten so the drama is clearly pantomime aimed at luck, never real grievance or anger at people (her "This table is RIGGED!" stays as playful theatre); the Character Bible 7d carries the representation guardrail, and The Assistant picked up two "keeping the receipts" lines in Cheat. All 10 games re-checked: syntax OK, hidden-window boot 0 errors.
- **three.js licence notice:** Petal Fleet's inlined three.js r160 now carries the full MIT copyright/permission notice in the HTML header (build.cjs updated and rebuilt).
- **Petal Fleet track redesigns parked:** track ideas saved under `petalfleet\agents\<map>\IDEAS.md` (loft, curves, speedway, ridge); the shipped Petal Fleet build changed only by the licence notice.
- **Petal Four P.S.** "Connect 4" has left the building; Petal Four sends its regards and the flower discs are staying.
- **Petal Four P.P.S.** Noah would like it noted that he was always counting - he simply forgot to say "..." out loud. He has fixed that. All ten times.


## 2026-12-31 (late, part 3) - Game Night prototypes: Bingo calling pace + Petal Fleet v3 (local prototype only)

- **`Bingo - Lily's Game Night.html` (Desktop prototype, not part of the repo):** calling speed re-tuned for fun - **Slow is now 10 seconds per ball** and **Normal is 5 seconds per ball** (it was 3 s / 2 s), and the **Fast** option is gone (Bingo is for fun, not a reaction test). The setup buttons, the "N s per call" readout and the help text all show the new pace; an old saved `fast` preference falls back to Slow automatically. The 75-ball game, patterns, auto-daub / manual daubing, rival daub delays and records are unchanged. Verified in Electron: two speed buttons only (Slow · 10 s, Normal · 5 s), default Slow 10 s, clicking Normal saves `normal` and reads "5 s per call", saved `fast` reloads as Slow, `startWith(..., 'normal')` runs at 5000 ms (a real Normal round called ball 1 -> ball 2 after 5.04 s), `fast` is ignored, 0 console errors.
- **Bingo: everyone plays - no table cap, nobody left out.** The old 5-rival limit is gone and all six friends (Lily, Noah, Violet, Iris, Ren and Oren) are at the table by default: six rival mini cards plus your card, seven cards in the round, labelled "full table!" on the setup screen. You can still toggle someone off for a smaller game; your custom table is remembered (an old saved table from the 5-rival build is ignored once, so nobody stays left out on first launch). Setup label, pick counter and the help bullet updated. Verified in Electron: default table = all 6, 6 cast buttons lit, "6 rivals + you = 7 cards · full table!", old saved "lily,iris,oren" reloads as all 6, toggling Noah off saves the custom 5 and survives reload, toggling back restores 6, a full-house round starts with 6 rival cards + your 25-cell card, no page overflow, 0 console errors (screenshot `…\Temp\opencode\bingo-speed\bingo-all6-fullhouse.png`).
- **Bingo P.S.** The Assistant will now give you ten whole seconds between numbers, which is exactly enough time to read the ball, find it on your card, and still get beaten by Iris. Also, the whole friend group gets to play now - seven cards on the table, so at least one of them has to be happy about it.
- **Bingo P.P.S.** Nobody's fast fingers were harmed in the removal of Fast mode. They can go back to being fast at something else.
- **`Petal Fleet - Lily's Game Night.html` (Desktop prototype, not part of the repo) - now v3:** the five circuits got roughly 1.7-1.8x longer (**Rainy Loft Loop** 5,677 px, **Blossom Speedway** 6,133, **Conservatory Curves** 5,415, **Fireside Ridge** 5,140, **Moonlit Meander** 5,136 in a new 2400x1500 design space) and every track now has a **shortcut** with barrier gates that open in the wall where the trail leaves and rejoins the road: Cave Cut (loft, saves ~35%), Petal Pass trail (speedway, 26%), Fern Trail (curves, 48%), Ember Cave (ridge, 30%) and Moonlit Grotto (meander, 32%). A straight-line pass at the mouth no longer pulls you in - a shortcut only engages when you steer through the gate heading into it.
- **Petal Fleet v3 - jump ramps, cleverer hazards and a real hotbar.** 2-3 striped kickers per track launch the car for a ~0.9 s hop with a landing boost; the old lucky blocks and zap perks are gone and replaced by **typed pickups** - rocket, shield, turbo - that fill a **hotbar in the top-left** (up to 5 items, keys 1/2/3 or click). Rockets fly straight at 700 px/s for 1.5 s, slow the first car they hit and are blocked by a shield bubble; shields last 6 s and turbo gives 2.4 s of boost. New hazards join the sweepers and crates: rolling barrels, pulsing geyser vents, sticky sap slicks and boing bumpers (plus more sweepers/crates per track).
- **Petal Fleet v3 - harder AI.** Rivals now have higher top-speed, acceleration and cornering multipliers, aim for and use boost pads, jump ramps and the new shortcuts, grab pickups and actually fire rockets / pop shields / hit turbo - and steer around every hazard type. Full 6-car, 2-lap test races (You on autopilot) finished with winners Violet on Rainy Loft (38.5 s), Noah on Blossom Speedway (44.4 s) and Conservatory Curves (39.6 s), Ren on Fireside Ridge (34.2 s) and Violet on Moonlit Meander (35.5 s), 0 console errors, no NaN and no stuck cars; rivals used 0-5 items each and took the shortcuts (e.g. Lily cut through Petal Pass).
- **Petal Fleet v3 - new 3D kit.** Caves and trails are proper 3D corridors with their own roofs/mouths and themed lighting, ramps are striped kickers, pickups are floating rocket/shield/turbo pickups, rockets are glowing 3D darts with trails, and rollers / vents / slicks / boing blooms each got their own 3D mesh + animation. Hotbar UI, help text and subtitle were rewritten to match.
- **Petal Fleet v3 P.S.** The shortcut gates now demand a little commitment - they will not drag you in for driving near the mouth any more. Lily has already forgiven the old version and is cutting through Petal Pass again.
- **Petal Fleet v3 P.P.S.** The AI got better at everything, including stealing the turbo the moment you look at it. Consider it motivation.

## 2026-12-31 (late, part 2) - Bug fixes: thinking-model "Thinking Process" leak + push-to-talk eating typed letters (local only, not pushed)

- **Push-to-talk no longer swallows its own key while you type.** With Push to talk on and the key set to **F**, typing a normal message lost every F - "for of coffee" came out as "or o coee" - because the chat window listens for the hotkey on `window` in the capture phase and called `preventDefault()`/`stopPropagation()` on it wherever the caret was. Now typing wins: while any text field has the caret (the message box, a note box, any text input / textarea / contenteditable) the key is an ordinary character and never starts a recording. Everywhere else in the chat window (header, messages, buttons) holding the key still talks as before, and holding the mic button still talks even from inside the message box. Releasing a key-started recording always stops it, and a plain F keyup while typing is left alone. The mic settings note and the usage guide spell it out ("While you are typing in the message box, F just types - hold the mic button to talk instead"). Verified in Electron with real key/mouse input against the real `chat.html`/`chat.js` (fake mic, backend calls blocked): typed "for of coffee" -> exactly "for of coffee" with no recording, holding F in the box -> no recording, F outside a text box -> records and stops on release, button focused -> records, mic button held with the caret in the box -> records, rebinding to G -> "good" typed and G records outside the box; 0 console errors. The same harness run against the pre-fix `chat.js` reproduced the report exactly ("or o coee" and F recording while typing).

- **"Their own thoughts" musings (and the diary / memory helpers) no longer read out their working.** With the new default `lily-qwen35` (a thinking model - Qwen3.5 opens its reasoning by default), the short helper calls that write her spontaneous musings, memory follow-ups, diary line and memory-journal facts went to Ollama **without** `think: false` (only the main chat paths sent it). So the model printed its reasoning straight into the visible line: "Thinking Process: 1. *Analyze the Request ... *Persona:* Lily ...". A/B on the same ambient prompt: thinking left on = a 10,007-character reasoning dump after 108 s; `think: false` = a 59-character musing in 19.5 s. Fix: new shared `backend/thinking.js` (one `/api/show` capability lookup, cached per Ollama URL) used by `backend/spontaneous.js`, `backend/diary.js`, `backend/memory.js`, `backend/server.js` and `src/llama.js`; `think: false` is only added for models that actually advertise `thinking`, so every other model's payload is byte-identical to before. Belt-and-braces `stripThinkingLeak()` cuts any closed/unclosed thinking block, leaked "Thinking Process:" / "Reasoning:" section or numbered "1. *Analyze..." outline from replies and helper lines (a line that was only reasoning collapses to nothing and counts as a silent SKIP); the chat paths log how many characters were dropped, never the content. Verified with a mock-Ollama harness (19 checks: thinking-capable model gets `think:false`, plain model gets no `think` field, leaked text stripped for musings / follow-up / SKIP / diary / journal, plain answers untouched) and live against Ollama (`lily-qwen35:latest`).

## 2026-12-31 (late) - Game Night prototypes: table views for Pool + Bouquet + Petal Drop (local prototype only)

- **`Bouquet - Lily's Game Night.html` (Desktop prototype, not part of the repo):** the same optional **Table view** button now sits in the top bar and cycles **2D** (classic flat table, still the default) -> **3D** (elevated view - the table tilts back into perspective, the wooden slab gets a visible edge, and the deck, discard pile and turn card stand up in depth) -> **3D POV** (you are standing at your seat looking across the table, with your hand fanned in front of you). Rival seats follow a depth arc (smaller across the table, a touch larger at the sides), and in 3D POV the view leans gently toward whoever's turn it is, then settles back to straight ahead on yours. Pick a view on the start screen or cycle it mid-game; the choice is remembered. Every rule plays the same in all three views - FFA, 2 vs 2, wild color picker, the lot - and the help modal has a short note about it.
- **Bouquet P.S.** The played card really does fly to the discard pile in 3D too - we measured the landing and it hits the pile to within a pixel. Nobody's hand was folded in the making of this perspective.
- **`Assistant.exe - Petal Drop - Lily's Game Night.html` (Desktop prototype, not part of the repo):** the same optional **Table view** button now sits in the top bar and cycles **2D** (classic flat wells, still the default) -> **3D** (elevated view - every well is a real box you look down into: back wall, floor, side walls, golden front lip, and each block is a little flower-faced cube with its own top and side faces) -> **3D POV** (leaning over your own well, with the well mouth wide in front of you and the rivals' wells angled in from either side). The falling piece, the ghost outline, garbage rows, danger glow, the Sunflower's row-and-column burst and the K.O. stamp all redraw in the same projection; the Hold and Next previews become shaded cubes too, and rival wells get the same box treatment in miniature. Pick a view on the start screen (under the room backgrounds) or cycle it mid-game; the choice is remembered. On shorter desktop windows the 3D wells shrink to fit so the whole well and the controls stay in frame, and narrow windows step the well width down instead of overflowing. Rules, keys, scoring and garbage are untouched and play exactly the same in all three views; the help modal has a short note about it.
- **Petal Drop ghost-piece fix:** in 3D and 3D POV the landing ghost was drawn before the stack, so the top faces of the blocks it was about to land on painted straight over it. The ghost now draws after the settled stack and before the falling piece, as a proper dashed 3D outline with front, top and side faces - it sits clearly on top of whatever is underneath, while the piece you are steering still paints over it.
- **Petal Drop P.S.** In 3D POV you can genuinely see the bottom of the well - which is great for spotting trouble, and slightly less great for pretending you did not see it coming. Nobody dropped a piece on the floor building this.
- **`Pool - Lily's Game Night.html` (Desktop prototype, not part of the repo):** table view button on the right cycles **2D** (default, classic top-down) -> **3D** (elevated perspective) -> **3D POV** (standing at the table with your cue in hand). Choice is remembered. Both 3D views keep one fixed camera for the whole shot - no top-down cut-away after a shot. 2D aiming is direct again; the elevated 3D view aims by the on-screen drag from the cue ball. Ball-in-hand in 3D POV steps back for a full-table placement view.
- **Pool big-screen layout:** the game now stretches to fill the whole window instead of a 1320 px box, and the **At the table** panel is pinned to the far right edge. On a 1920x1040 window the table grew from 966x580 to 1390x834 (about twice the area); the canvas renders at native screen resolution so it stays crisp when stretched. The speech bubble lives in a reserved slot so a new line never nudges the table. Stacked layout under 1020 px still works, and nothing scrolls at 1280x720 or larger. The game got bigger and nobody had a cue.
- **Space shoots again:** after clicking **Table view** (or Aim guide, New game...) with the mouse, the button kept keyboard focus - so pressing Space on a later turn pressed that button again, flipping the table view mid-aim (or mid-rally) instead of charging your shot. Mouse clicks on buttons now hand the keyboard back to the table: hold Space to charge, release to shoot. Keyboard players who Tab to a button keep their focus and Enter still clicks it.
- **3D POV turns with your aim:** standing at the table, your view now orbits the cue ball to follow your aim - like turning on the spot instead of swivelling the stick. The cue and cue ball stay put in the same spot on screen while the table and balls swing around you. Slide the pointer left/right to turn, pull down to load power, release to shoot; **<** **>** and the arrow keys / A D turn you too, and the view moves with them. The camera locks to where you stood for the whole shot, the rival's turn stands behind their aim line, and ball-in-hand still steps back to the full-table placement view.
- **Pool ball-in-hand camera (3D + 3D POV):** when the white ball is in hand - yours after a scratch, or the rival's - the 3D views no longer park on a fixed table; the camera goes with the ball. **3D:** while you place, the elevated camera leans toward the ghost cue ball as you move the pointer, easing back along the same view axis just enough that the near corners never leave the frame; the moment you click it down, the lean locks onto the placed ball and holds rock-steady through the aim and the whole shot (you still watch the balls roll from one fixed camera), then drifts back to the home view on the next turn. When the rival has ball-in-hand it leans to their cue ball and holds through their shot. **3D POV:** the full-table placement view leans toward the ghost the same way, and a faint dashed line from a legal ghost previews the shot the standing view will be looking down (aimed at the nearest legal ball, the same gold-ring targets); once you click it down the camera walks round behind the ball (~0.3 s ease) instead of cutting, when the rival places from hand it walks behind their cue ball on their aim line, and after their shot it walks to your new spot. The lean is a pure pan + pull-back along the same view axis, so the view direction never changes: the ghost stays glued under the pointer (0.00 drift through the projection, under 0.4 px visual) and a click lands exactly where the ghost was (0.00 error in 3D, 0.03 / 0.02 px in POV); the whole table slab stays on the canvas at full lean in both views. The help modal bullet, a `PetalPool.pov()` hook (adds `walk`, `lean`, `orbit`, `follow`, `focal`/`cx`/`cy`, `pointerScreen`, `unproj`) and `PetalPool.setCamFollow(false)` (restores the old parked cameras for A/B tests) came along; `forceBallInHand(1)` now really schedules the rival's think, and `scheduleAi` replaces its pending timer instead of stacking two.
- **Pool ball-in-hand P.S.** In 3D POV you now genuinely walk round the table to the spot you picked, which is as close as this game gets to chalking your hands and circling it twice. All four table corners stayed in frame at full lean - we counted them, and none of them fell off.
- P.S. If Pool Night ever seems to open and close itself for a second, that is just our test copy checking the felt. Nobody is racking up a high score behind your back.

## 2026-12-31 (early) - 6 GB-card performance pass (local only, details private)

- Local responsiveness pass for 6 GB GPUs: smoother voice + chat when Ollama and a GPU voice engine share the card (implementation notes kept privately per owner). Security suite 97/97 pass. Synced to DEMO.

## 2026-12-30 (evening) - Layered personality WIP (local only, not pushed): baked soul + user add-ons + roleplay

- **New `backend/characters.js`** — the single layered system-prompt builder for every path (server.js desktop+phone, llama.js bridge, personality window, phone):
  1. `HONESTY_GUARDRAIL` (always on, global)
  2. baked character sheet — `LILY_SHEET` (locked canon = `PERSONA_EXAMPLE` minus its honesty paragraph, exact wording) and new `NOAH_SHEET` (from Bible v2 + Line Bank + roster: calm, kind, observant, dry; the quiet builder; built the VR room; "I'm not quiet. I'm rendering."; clover green; Pebble; sparse "…" cadence); Violet/Iris/Ren/Oren/Assistant join `CHARACTERS` later
  3. user add-ons — whatever is in `data/persona.json` prompt, wrapped by `ADDON_PREAMBLE` ("adds to your story; never replaces who you are")
  4. `ROLEPLAY_RULE` — actions go both ways: the person can write `*high fives you*`; the character may answer with a short `*action*` of its own (italic in chat, spoken without asterisks)
- **`data/persona.json` is now ADD-ONS ONLY.** Empty box = full baked friend. `normalizeAddon()` strips legacy saves (old full `PERSONA_EXAMPLE`, old honesty sentence, guardrail v1/v2) on read + save so nothing doubles up. "Load example" loads `ADDON_EXAMPLE` (Sam / pizza / Captain). Personality window copy + placeholder + statuses updated ("layers on top of who they already are").
- **Roleplay render + speech:** chat bubbles render `*action*` as italic `<em class="msg-action">` (plain text nodes only — no HTML); `splitForSpeech()` reads actions aloud without the asterisks and drops stray `*`.
- **Sheet rule tweak:** "Never use asterisks, stage directions, emojis, or bullet points" → "Never use emojis or bullet points" in both sheets (the global `ROLEPLAY_RULE` owns actions now). Old weak `SYSTEM_PROMPT` ("warm and curious companion") in `src/llama.js` deleted; `src/llama.js` uses `buildSystemPrompt` + the character's name for `Noah:` prefixes.
- **Character switch test hook:** `"character": "noah"` in `data/persona.json` (preserved by both persona savers) or `LILY_CHARACTER=noah` env → baked Noah; default `lily`.
- **Verified:** `security-test.mjs` 96 → **97/97** (new "layered personality" check); live with `lily-qwen35`: empty persona + `*high fives you*` → `*scoots over and hands you the mug* ...`; add-on "Sam / pizza / Captain" → reply knows Sam / pizza / Captain + `*leans back and grins*`; `character: noah` → in-character VR-room answer with `*action*`; legacy `PERSONA_EXAMPLE` save → GET returns `''` add-on. Synced to `E:\DEMO\lily-desktop`.

## 2026-12-30 - LLM upgrade WIP (local only, not pushed): lily-qwen35 default + honesty pass

- **New default model `lily-qwen35:latest`** (Qwen3.5-4B abliterated, Q4_K_M, 2.7 GB,
  same 6 GB-card slot as lily-g4b; `Modelfile.lily-qwen35`, FROM
  `hf.co/mradermacher/Qwen3.5-4B-abliterated-GGUF:Q4_K_M` - the hletrd "Uncensored"
  repo is gated, swap the FROM line if it is ever ungated). Measured ~3.0 GB in
  Ollama, 100% GPU at num_ctx 4096, 4.7 GB total GPU use with the desktop open.
  lily-g4b stays installed as the rollback model.
- **Honesty stress test** `scripts/honesty-stress.mjs` (14 prompts: false premises,
  myths, knowledge controls; `--via backend|ollama|bridge`, `--think on|off`).
  Baseline lily-g4b: false-premise 3/6, control 3/4 (played along with Reykjavik,
  invented a dog name and a "dream-recording mode", did not know Canberra).
  lily-qwen35: 6/6 / 2/2 / 4/4, 0 FAIL, ~3.7 s/reply, on both the backend and the
  llama.js bridge path.
- **Honesty guardrail shared** - moved to `backend/honesty.js`; `src/llama.js` now
  prepends the same guardrail (it previously only lived in server.js), with a concrete
  scuba-mode worked example + "not sure? say so" wording. Both chat paths.
- **Thinking off by default for thinking models** - `think: false` is sent to Ollama
  only when `/api/show` advertises `thinking` (Qwen3.5 opens a hidden thinking block
  by default which eats the reply); other models' payloads unchanged.
- **Defaults:** `DEFAULT_MODEL` in backend/server.js + src/llama.js -> lily-qwen35;
  chat model picker prefers lily-qwen35/lily-g4b over the old gemma4:e4b fallback;
  setup-lily.bat builds lily-qwen35; pocket `LilyConfig.MODEL` -> lily-qwen35 (needs
  the next APK rebuild; the installed APK keeps using lily-g4b, still installed).
  security-test.mjs expectations updated: 96/96 pass.

## 2026-12-29 - Lily Desktop v1.1.0 shipped on GitHub

- Shipped the v1.1.0 feature build (tag `v1.1.0`, source ZIP `lily-desktop-v1.1.0.zip`):
  Lily's Extras panel (Notes / Rain / Cosmetic / Study / Doodles / Keep), Rain v3 (3-track
  lo-fi playlist + Fireplace), Decorate chat themes & color wheels, Read with me draggable
  player bar + timestamped bookmark notes, Doodles opt-in + ★ 2-in-1 picker, Keepsakes,
  Voice engine Off, message timestamps, Chat text size (accessibility), honesty rule +
  always-on guardrail + "Lily is not perfect" disclaimer, optional Chatterbox Nano test
  engine. Release notes include both original comics (The Lily Pitch Meeting — Issue #2 and
  Bug Fixes (With Receipts) — Issue R1). Security suite 96/96.

## 2026-12-29 — Beta-test feedback pass 2 on the v1.1.0 feature build (local WIP, not pushed)

- **Rain tab v3 (ambience state version 3; old saves ignored):**
  - **Café murmur retired** (owner: sounded like Animal Crossing villagers). New **Fireplace**
    layer: synthesized crackling embers + warm low roar, ~12 s loop, pure JS DSP (`synthFire`).
  - **Lo-fi radio is now a 3-track playlist** (Rainy Window 72 bpm, Late Study 66 bpm, Slow Sunday
    76 bpm) — 12 bars / ~38-44 s per track, ~2 minutes of unique music before it repeats, cycling
    automatically. Track 1 renders on first click, tracks 2-3 render in the background.
  - **Presets:** Off / Rain on the window / Cozy night (rebalanced: less wind, more lo-fi, touch
    of fireplace) / Fireside. **"Focus rain" preset removed** (duplicate of Rain); the auto
    "Focus rain" toggle still starts/stops the rain mix with Focus Mode.
- **Parallel Play removed** (owner: it fights Free Spirit, clutters the UI; the right-click Pose
  menu is simpler). Study tab is just Read with me; `settings.extras.parallelPlay` dropped;
  Journaling pose stays on the right-click Pose menu and its **hands are lowered onto her lap**
  (they still read as "up" after the first tweak).
- **Read with me:**
  - Player bar is **draggable** as well as clickable (grab the knob and drag back/forward; click
    jumps; releasing commits the seek; works with mouse/touch/pen).
  - **Bookmarks** button beside Chat about this: add timestamped notes (optional text), jump to a
    bookmark, or delete it. Saved per document in `data/reading.json` (≤100 bookmarks, ≤200-char
    note, time/chunk clamped); auto-place bookmark still resumes where you stopped.
- **Honest disclaimer + persona BOM fix:** README, usage guide, release-notes draft and the gear
  settings panel now carry the "Please note — Lily is not perfect" disclaimer: *"Although Lily
  is your friend, she is not a replacement for knowledge: she can give incorrect or confused
  answers, so always do your research and verify important information with proper resources.
  She is not an encyclopedia, and what she knows is limited to whichever GGUF model you use or
  download."*
  `loadPersona()` now strips a UTF-8 BOM before JSON.parse so Windows-saved persona.json files
  are actually applied (fixes a silent empty-persona fallback).
- **Chat text size (accessibility):** gear settings → "Chat text size" row with − / + / Reset
  (10–22 px, default 13 px), resizes conversation bubbles, timestamps and the message box;
  saved in localStorage (`lily.chat.textSize`).
- **Honesty guardrail (always on):** backend now prepends a short guardrail to the system field
  for every model/persona — never invent facts, features or memories to agree with a false
  premise ("whales on the moon", a made-up phone feature); say you're confused / don't think
  that's real and ask the user to explain. Persona starter text + both Modelfiles updated with
  the same example. Prompt-level steer, not a hard guarantee; security suite still 96/96.
- Docs: README / usage guide updated for the new layers, presets, Study changes, bookmarks, and
  honesty guardrail; Hangout preview removed from public README/usage guide until it's working;
  release-notes draft updated (Blunder Log rows added). Feature build still local-only.

## 2026-12-29 — Beta-test feedback pass on the v1.1.0 feature build (local WIP, not pushed)

- **Cosmetic tab (was Desk) + clean default:** Desk Drawer props AND Mochi/Lumi roommates now
  default **OFF** (clean desktop with just Lily; no unticking while orbiting); tab renamed
  "Cosmetic". settings.extras default deskProps = [].
- **Decorate chat (new, Cosmetic tab):** chat color presets (Default blue/black always kept +
  Midnight purple, Forest, Rosé, Amber, Mint, Deep ocean, Mono) and background + accent color
  wheels; chat.css converted to --chat-* custom properties; foreground/overlay tint auto-picked for
  dark or light backgrounds; reset button. Saved per-PC in localStorage.
- **Desk prop polish:** polaroid + book stack spaced further apart; coffee mug now sits on a slim
  matte-steel/light-oak modern side table (was a chunky "medieval" pedestal); journaling
  (Parallel Play) pose hands lowered into her lap so they no longer float awkwardly.
- **Rain tab v2 (ambience state version 2):** "Lamp crackle" renamed **Wind**; "Room hum" replaced
  by a **Lo-fi radio** layer — a tiny generative lo-fi track (e-piano chords, bass, boom-bap
  drums, vinyl dust) synthesized in JS into a seamless 4-bar loop; **Café murmur** rebuilt as
  formant-synthesized background chatter (distant syllabic voices with pauses) instead of noise.
  Presets: Off / Rain on the window / Cozy night / Café murmur / Focus rain. Old saved mixes are
  ignored cleanly.
- **Read with me:** speed slider removed (always 1.0×); ⏪ / ⏩ buttons now rewind / forward
  **5 seconds**; new clickable YouTube-style player bar with current/total time (click anywhere
  to jump; after finishing, click a part to hear it again). Per-chunk durations recorded on decode
  for an accurate timeline; place still bookmarked.
- **Doodles opt-in:** new "Lily can send doodles?" toggle (default **OFF**); with it off the
  backend neither teaches the [DOODLE:id] tag nor lets tokens through (her replies stay plain
  text); user can always send doodles. Security test updated for the opt-in gate.
- **Composer 2-in-1 ★ button:** the pencil is now a plain ★ that opens a popup with two tabs:
  **Doodle** (13 stickers) and **Sticky note** (write + pin to the notes layer). Extras button
  icon replaced with our own inline SVG keepsake-drawer (no sparkle/star glyph resembling other
  apps).
- Feature build remains on the local WIP branch only (DEMO beta test); v1.0.0 on GitHub is
  unchanged by this pass. Suite still 96/96.

## 2026-12-28 — Lily's extras (✨ panel in chat) + Hangout preview + Chatterbox Nano test engine — LOCAL BUILD, not pushed

**Lily's extras — one new button in the chat header, right under the settings gear**
(nothing added to Lily's right-click menu; all six tabs live in `src/renderer/extras.js`):

- **Notes (sticky notes + recall + routines):** translucent notes tray above the chat with your
  Remind-Me clipboard notes, open loops (`[LOOP: ...]` capture from chat) and Lily's gentle notes;
  check one off (counted for the evening check-in) or dismiss it. Morning / evening routines claim
  once per day per slot and summarize notes + completed wins; skippable, no guilt.
- **Rain ("Rain on the window"):** procedural WebAudio ambience (`src/renderer/ambience.js`) — rain
  on glass, lamp crackle, room hum, café murmur; per-layer mix + volume; optional Focus rain that
  follows Focus Mode; the Hangout rooms use the same trick for per-room sound.
- **Desk (Desk Drawer — free catalogue, not a shop):** procedural Three.js props in the avatar
  window (`pet.js`): desk lamp (click cycles Lighting presets), coffee mug (steams when you send a
  message), plant (grows slowly over ~8 weeks from `firstRunAt`), polaroid, books, seashell;
  default lamp + mug. **Mochi & Lumi roommates** load the bundled pet VRMs; tap a pet for a hop.
  Prefs live in `settings.extras` (main process) and ride a `desk` command to the pet window.
- **Study:** Parallel Play (Lily settles into her journaling pose while a Focus block runs) and
  **Read with me** — load a PDF/txt/article, have her read it aloud chunk by chunk with
  play/pause, previous/next, 0.75–1.5× speed and a bookmark (`data/reading.json`), plus
  "Chat about this".
- **Doodles:** procedural inline-SVG doodles (`src/renderer/doodles.js`, 13 allowlisted ids) —
  sketchbook tab + ✎ picker beside `+`; messages carry `[doodle:id]` tokens; Lily can doodle back
  (`[DOODLE: id]` → validated token, anything else stripped).
- **Keepsakes:** Question Jar (one fixed question a day, saved), Reply to her diary (margin replies
  in `data/keepsakes.json`; referenced on diary-flavoured turns in the system field), and
  **"Our Year with Lily"** (`src/year-keepsake.js` → HTML-escaped, script-free
  `data/our-year-YYYY.html` opened in the default viewer).
- **Message timestamps** in desktop chat (restored history now carries `ts`).
- **Honesty rule** added to `src/persona-example.js`, `Modelfile.lily-g4b`, `Modelfile.partner-qwen4`
  + a false-premise example (Reykjavik test); this PC's `data/persona.json` got the rule appended
  (backup `.bak-honesty`). Existing installs: rebuild with `ollama create lily-g4b -f Modelfile.lily-g4b`.
- Backend: new `backend/extras.js` + routes (`/api/notes`, `/api/routines/claim`, `/api/sketchbook`,
  `/api/keepsakes`, `/api/keepsakes/jar`, `/api/keepsakes/diary-reply`, `/api/reading`); `[LOOP:]` and
  `[DOODLE:]` markers in `/api/chat`; `listDiaryEntries()` in `diary.js`. All stores are env-overridable
  temp files for tests, content-blind logs, strict caps.
- Security suite: **83 → 96 checks** (D26 section: bounds, CSRF/415 on all new write routes,
  content-blind logs, marker allowlists, backend↔renderer doodle allowlist sync, DOM-safe static
  checks, year-keepsake XSS escaping, 401 wall on all 27 endpoints). `npm test` → **96 passed**.

**Lily Hangout preview (M1 + ambience, uncommitted):** loopback-only 360° room viewer at `/hangout`
(5 WebP rooms, gyro/drag look, Cardboard stereo split, fullscreen, strict CSP, vendored Three.js),
now with a per-room procedural ambience toggle (off by default, tap to start). Avatar/voice/controller
come in M2+.

**Chatterbox Nano (optional desktop test engine, local only):** engine id `chatterbox-nano`
("Chatterbox Nano (110M)") in the voice-engine dropdown via `LILY_CHATTERBOX_NANO=1` and
`from_pretrained(device, nano=NANO)`. Installed on this PC by copying ResembleAI master's
`chatterbox` package over the venv's 0.1.7 (PyPI 0.1.7 lacks `nano`); weights downloaded to the HF
cache. `requirements/tts-chatterbox.txt` + `setup-chatterbox.ps1` still install PyPI 0.1.7, so a
fresh PC shows Nano as "(not installed)" until the installer is updated. Turbo stays the main voice
(Nano drifts more — the country-girl accent test). Not pushed.

**Late-night follow-up (same local build): fresh-install fixes, Voice engine Off, tidy launcher layout**

- **Fresh-PC setup bugs fixed (found on a clean Legion Go run):**
  - `scripts\setup-stt.ps1` + `scripts\setup-chatterbox.ps1`: Windows PowerShell 5.1 turns a native
    exe's stderr into a terminating `NativeCommandError` when `$ErrorActionPreference = 'Stop'` and
    the call redirects output (`*>` / `2>&1`). On a fresh PC the "is it installed?" import probe
    prints a `ModuleNotFoundError` traceback to stderr before the packages exist, so setup aborted
    at the probe before installing anything. Every exe call now goes through a small
    `Invoke-Native` helper (relaxes the preference for the length of the call, streams pip output
    via `Out-Host`, callers read `$LASTEXITCODE`). The separate `py -3.x --version` probes were
    removed too — `New-LilyVenv` simply tries `py -3.12`, `py -3.11`, then `python` to create the
    venv. Once a venv exists Lily always uses its own `python.exe`, so installing a newer Python
    later never changes what Lily runs. Same stderr trap hardened in `add-firewall-rule.ps1`
    (netsh) and `wireguard-install.ps1` (wireguard.exe).
  - `requirements\stt-whisper.txt` re-frozen from a fresh Python 3.12 venv: the first capture (56
    packages) carried experimental extras (`luxtts-onnx`, `piper_phonemize`, `librosa`, ...) the STT
    worker never imports, and `luxtts-onnx==0.1.1` no longer installs on Python 3.12 — the next
    fresh-PC failure after the crash fix. Now 27 STT-only packages (faster-whisper 1.2.1, ctranslate2
    4.9.3, onnxruntime, av, soundfile, numpy, tokenizers, huggingface_hub + their deps).
  - Verified in throwaway empty-folder sandboxes (no venv, no models, no pip cache): `setup-stt.ps1`
    fresh = exit 0 in ~35s (venv + packages + Whisper base.en model; sandbox worker transcribed a
    real test WAV correctly), rerun = instant "already present"; `setup-chatterbox.ps1` fresh =
    exit 0 in ~3.5 min (venv, CUDA PyTorch, full package list, "GPU voice engine ready"), rerun =
    "already installed". Sandboxes deleted afterwards.
  - `setup-lily.bat` / `INSTALL.md` / `setup-chatterbox.ps1`: honest antivirus note — Norton and
    similar tools sometimes flag `setup-chatterbox.ps1` / `setup-stt.ps1` because they download and
    install Python packages (PyTorch etc.); they are plain readable scripts that only run pip
    against python.org / pytorch.org / PyPI. Restore/allow that file only if you trust the source;
    never disable antivirus. Setup self-test wording updated 78 → 96 checks.
- **Voice engine: Off (free VRAM/RAM):** new "Off (no voice - frees memory)" choice at the top of
  the gear's Voice engine dropdown. No TTS worker is started or kept warm; picking Off POSTs
  `{ engine: "off" }` to the existing `/api/tts/warm` endpoint, which calls `tts.unload('')` (stops
  every TTS worker and clears the client map) and `sfx.cancelWarmups()` (drops pending 20 s giggle
  warm-up timers). `speakText` / `speakReply` / the Read with me reader / the voice preview
  short-circuit while Off (preview shows an info line), the reply mute toggle shows "Off" and is
  disabled, and the chat window pushes `engine` with its voice-state so head pats/laughs stay
  visual only (no `/api/sfx/giggle` fetch, no giggle command from main). Setup still installs
  PocketTTS / Chatterbox; this is just the switch. Verified live in Electron + temp backend:
  warm PocketTTS worker → pick Off → worker gone + log `[TTS] voice off - stopped pockettts` →
  preview while Off spawns nothing → back on works. No new endpoint; D26 CSRF check extended.
- **Tidy launcher layout:** project root now holds only the double-click `.bat` launchers
  (`setup-lily.bat`, `Start Lily.bat`, `Start Lily Phone.bat`, `Stop Lily.bat`,
  `Erase Lily's Memories.bat`, `wireguard-setup.bat`) plus docs/config — the four root PowerShell
  scripts moved into `scripts\` (`start-lily.ps1`, `start-lily-phone.ps1`, `stop-lily.ps1`,
  `erase-lily-memories.ps1`). Each moved script now computes `$root` as the parent of
  `$PSScriptRoot`; `start-lily-phone.ps1` finds `docked-network.ps1` and `erase-lily-memories.ps1`
  finds `stop-lily.ps1` next to itself; `.bat` wrappers call `%~dp0scripts\<name>.ps1`; local
  `.lnk` shortcuts updated (gitignored). `stop-lily.ps1` now also closes the backend's
  `cmd.exe /k node server.js` parent window (it used to look for a cmd child of node and leave the
  window open). Verified live: `Stop Lily.bat` closed app, backend, cmd window, workers; ports
  free. Security suite's D26 static check asserts no `.ps1` in the root, every `.bat` points into
  `scripts\`, moved scripts resolve `$root` correctly, and the fresh-PC setup helpers/STT freeze
  stay intact (suite stays **96 passed**).
- **Start Lily.bat first-launch fix:** the launcher now opens the Electron app itself with the project
  folder as an absolute app path, waits and verifies that an Electron process from this folder is
  actually alive, falls back to `npm start` if the direct launch did not catch, and otherwise exits 1
  with a clear message (so Start Lily.bat pauses) instead of printing "[ok] Lily launched." On a
  fresh PC the old bare `Start-Process electron.exe ... '.'` could silently do nothing, leaving a
  new user with only the backend window and no avatar window. Same hardened launch block in
  `scripts\start-lily-phone.ps1`. Verified live in DEMO from a neutral folder (exit 0 in ~5 s,
  backend ready, Electron window "Lily" open).

## 2026-12-27 — Docked mode (USB cable) support + double-click `.bat` launchers · Desktop v1.1.0 / Pocket v0.3.0

- **Docked mode (decision D24, SECURITY-REVIEW §8.17):** Lily Pocket can now talk to the PC
  over just a USB cable (Android USB tethering), with no Wi-Fi, mobile data or internet —
  even with the PC's Wi-Fi off or the phone in airplane mode; blue **· Docked** light,
  phone charges while plugged in. Desktop-side changes:
  - `scripts/generate-tls-cert.ps1` adds **`DNS=lily-pc`** to the certificate SANs (stable
    name for the Docked door; `LilyConfig.USB_TLS_NAME` on the phone verifies the cert
    against it with Android's default hostname verifier). Existing installs: re-run with
    `-Force` and pick the new `lily-cert.pem` in Lily Pocket once.
  - NEW `scripts/docked-network.ps1`: finds ONLY the active USB-tether (RNDIS/USB Ethernet)
    adapter and, if Windows marked its network Public, asks for UAC once and switches that
    one adapter to **Private** so the existing Private-profile TCP 3443 firewall rule
    applies. `start-lily-phone.ps1` runs it at launch (no-op when no tethered phone).
- **Double-click `.bat` launchers (fresh-download UX fix):** the `.lnk` shortcuts are
  gitignored (local only), so GitHub downloads had no clickable Start/Stop. Added
  `Start Lily.bat`, `Start Lily Phone.bat`, `Stop Lily.bat`, `Erase Lily's Memories.bat`
  (thin wrappers around the existing `.ps1` scripts, `%~dp0`, pause on error) and updated
  README / INSTALL / usage-guide / launcher messages to reference the `.bat` files.
- **Phone-only follow-ups folded into Pocket v0.3.0 (same day; desktop app code unchanged):**
  - **Docked UI truthfulness (owner bug report):** unplugging the cable or turning USB
    tethering off clears the Docked door and drops the light to "· reconnecting" at once
    (`LilyApi.onUsbDoorCleared()` + watcher update + refresh on app resume / `resumeTick`);
    blue **· Docked** only shows while the verified USB door answered, and an amber waiting
    hint ("Docked mode on · USB tethering off — tap to turn it on" / "plug in the USB cable
    to dock") replaces the old blue pill. Airplane-mode Docked confirmed live.
  - **BlackBerry KEYone / Android 8.1:** `UsbDock.kt` also recognizes CDC-NCM tether
    interfaces (`ncm*`, KEYone uses `ncm0`), and `openTetherSettings` tries the AOSP
    `com.android.settings/.TetherSettings` screen for Android 8.x where
    `android.settings.TETHER_SETTINGS` resolves to nothing (verified on KEYone: amber pill
    opens Tethering & Mobile Hotspot directly). KEYone pairing + hint + deep link verified;
    Docked on KEYone is **not verified end-to-end** because Windows 10 on the test PC had no
    CDC-NCM driver bound for it (Device Manager "CDC NCM" Code 28 → no USB network adapter;
    inbox `usbncm.inf` matches only `USB\MS_COMP_WINNCM`, KEYone exposes generic
    `USB\Class_02&SubClass_0d&Prot_00`). The Samsung daily phone remains the verified
    Docked device.
  - **Version note:** the phone release stays single-numbered **v0.3.0** (rebuilt asset,
    `versionCode 6`, `versionName "0.3.0"`, `LilyPocket-0.3.0.apk` 20,935,883 B); interim
    v0.3.1 / v0.3.2 GitHub releases were pruned to keep Releases tidy.
- **Security suite (78 checks, count unchanged):** pairing static check extended
  (`USB_TLS_NAME = "lily-pc"`, default hostname verifier against `lily-pc`, no trust-all
  verifier, `usbDoor` flag, `ConnectionMode.USB`, `UsbDock.kt`, `onUsbDoorCleared()`,
  watcher drops USB door on `UsbDock.isTetherUp()` false, waiting hint follows tether/
  cable state, ON_RESUME refresh, `ncm` prefix, AOSP tether-settings fallback) — **78
  passed, 0 failed, 0 skipped, 78 checks**.
- **README/INSTALL:** "Why Docked mode?" (owner's copy), "What is USB tethering?", how-to
  steps, blue-light door list, cert SAN note, KEYone/device note, D1–D24, Desktop Release
  v1.1.0 zip.
- **Verified:** `npm test` **78 passed, 0 failed, 0 skipped, 78 checks**; APK v0.3.0
  rebuilt **20,935,883 B** (versionCode 6, versionName 0.3.0), 124 entries, scanned clean
  (0 personal-data hits); owner live-tested Docked over USB on Samsung Android 16 with
  phone Wi-Fi/data off, PC Wi-Fi off, and airplane mode; KEYone pairing/hint/deep-link
  tested. Desktop Release **v1.1.0** asset `lily-desktop-v1.1.0.zip`; Pocket Release
  **v0.3.0** asset `LilyPocket-0.3.0.apk` (rebuilt).

## 2026-12-27 (late night, 2) — Universal Lily Pocket APK + first-run pairing screen (F1 resolved): no token, certificate or PC IP compiled into the phone app

- **Why:** owner wants a downloadable public APK on GitHub so end users just install it
  (source build stays optional), with nothing personal inside. The old APK was bound to
  this PC three ways — token via `BuildConfig`, certificate via `res/raw/lily_cert.der`,
  LAN IP via `LilyConfig.LAN_BASE_URL` — so the token had to be stripped *and* replaced by
  a real pairing flow (the parked "pairing screen" item).
- **Pocket app (decision D23, SECURITY-REVIEW §8.16):** `app/build.gradle.kts` token
  injection + BuildConfig removed (`versionCode 2` / `0.2.0`); `LilyConfig.kt` keeps only
  `TUNNEL_BASE_URL` (`https://10.66.0.1:3443`) + `PORT` + model/voice defaults; new
  `data/LilyPairing.kt` (app-private token / LAN IP / imported PC certificate, validates
  self-signed + valid X.509, builds a TrustManager that trusts only that certificate);
  new `ui/PairingScreen.kt` first-run "Connect to your PC" screen (LAN IP, token,
  "Choose certificate file…" via system picker, SHA-256 fingerprint shown, plain error
  messages) + menu **Connection → Pairing…**; `data/LilyApi.kt` routes every request
  through one `connect()` helper (`require` https://, pinned `sslSocketFactory`,
  hostname verification left ON) and adds live `verifyPairing()` (2xx / 401 / TLS error /
  unreachable). `network_security_config.xml` now has empty `<trust-anchors />` (cleartext
  still blocked everywhere); `res/raw/lily_cert.der` removed.
- **Desktop scripts:** `scripts/generate-tls-cert.ps1` no longer copies the cert into
  `lily-pocket` (old `-PocketDir` / `-SkipPhoneCopy` still accepted, ignored) and prints
  the copy-`lily-cert.pem`-to-phone + pair steps; `setup-lily.bat` phone checklist rewritten
  (install the APK — Releases or self-built — copy the public cert, pair with LAN IP +
  token + cert; LAN-IP change = re-pick cert, no rebuild); `start-lily-phone.ps1` comment
  updated. `scripts/security-test.mjs` Android static checks rewritten for the new design
  (empty trust anchors; no BuildConfig/token/LAN IP/res/raw cert; single pinned
  `openConnection()` inside `connect()`; pairing gate in MainActivity) — suite stays
  **78 checks**.
- **Docs:** README (phone setup, honest details/F1 resolved, security section residuals,
  D1–D23), INSTALL (phone setup + troubleshooting), pocket README (privacy, setup, honest
  limits, status), `WIREGUARD.md`, `WIREGUARD-SETUP.md`, `SECURITY-DECISIONS.md` (D21
  note, D23, footer), `SECURITY-REVIEW.md` §8.16 + footer, both CHANGELOGs, RESUME-HERE.
- **Verified:** `npm test` **78 passed, 0 failed, 0 skipped, 78 checks**; `gradle
  :app:assembleDebug` BUILD SUCCESSFUL → universal APK **20,919,495 B** (versionCode 2 /
  0.2.0). Extracted all 124 APK entries and byte-scanned every file: **0 hits** for the
  live token, placeholder token, owner username, the PC's former LAN IP, PC cert DER, or
  `LILY_PAIRING_TOKEN`; no `res/raw` entries; no cert-like resources; `LilyPairing` in
  dex. Installed `-r` on the connected daily phone (`Success`), started once with no
  FATAL/AndroidRuntime logs (device was on its lock screen; full pairing is the owner's
  on-device check with Start Lily Phone running).
- **Note for the owner's phone:** after this universal build the app opens on the
  "Connect to your PC" screen — enter LAN IP, token from `tunnel\pairing-token.txt`, pick
  `tunnel\tls\lily-cert.pem`, tap Connect. After that, cert/token/IP changes only need
  re-pairing in the app, never a rebuild.
- **v0.2.1 fix (live test, same night) — green light with WireGuard on:** pairing over
  LAN worked on the first try (yellow light + chat). After `wireguard-setup.bat` and the
  phone's WireGuard app were on, the PC tunnel was confirmed healthy (service Running,
  `lily-pc` Up at 10.66.0.1, UDP 51820 listening, ping to the phone's tunnel IP
  10.66.0.2 answered ~57 ms) but the phone light stayed yellow: the first pairing build's
  `health()` probed the LAN door first, so at home with both doors answering it chose
  LAN. Fixed: `health()` probes the **tunnel first** (green wins whenever it answers),
  then the home-LAN fallback; `LilyPairing.doors()` comment clarified. Pocket
  `versionCode 3` / `0.2.1`; APK rebuilt **20,919,495 B**, re-scanned (0 personal-data
  hits across 124 entries), installed `-r` on the daily phone (pairing data kept).
  `WIREGUARD.md`, pocket CHANGELOG, `SECURITY-REVIEW.md` §8.16 updated to the
  tunnel-first wording.
- **README install walkthrough (owner request):** new **"Install - do these in order"**
  section before the manual steps: 1) double-click `setup-lily.bat` first, 2) `Start Lily`
  (or `Start Lily Phone`), 3) phone: install the APK from Releases, copy
  `lily-cert.pem`, pair (LAN IP + token + cert), 4) optional extra security: install
  WireGuard on PC + phone, run `wireguard-setup.bat`, scan Lily Home/Away QR in the
  WireGuard app, turn it on → green light. Kept the manual desktop block right below.
- **README reordered for resume/skim readers (owner request):** top of README now runs
  Title/badges/hardware story → What is this? → **Engineering & Security Highlights**
  (new 3-bullet callout: local-first architecture, tested security, encrypted phone link)
  → Architecture → Security & self-review → The privacy stance → Features → Install — do
  these in order → Phone mode → Why I built this → Credits & notes. Prose untouched
  (only "(see Quick start)" → "(see Install — do these in order)"); highlight wording is
  factual/self-assessed (OWASP self-review; 0 npm audit at publish time).
- **README "Make her yours" section (owner request):** added a customization/philosophy
  block after Features in both READMEs (any VRM, any voice clip, animated photo/GIF
  backgrounds exclusive to Lily Pocket, any Ollama model/persona, Free Spirit poses, and
  the "Nothing locked, nothing rented" no-paywall/no-tiers statement in the owner's
  voice). Desktop README notes the GIF background is a Lily Pocket (Android) exclusive;
  the "Why desktop-first?" story phrase now says "on the phone" for that background.
- **Optional tip jar (owner):** added `.github/FUNDING.yml` (handle now redacted for privacy)
  so GitHub shows the Sponsor button on the repo, plus one optional **"Support Lily"** line
  at the bottom of README (Lily stays free for personal/educational/research use under
  PolyForm Noncommercial; no tiers, rewards, or paywalled features).
- **Desktop GitHub Release v1.0.0 (owner request):** added a Releases entry for `lily-desktop`
  with a source ZIP asset (`lily-desktop-v1.0.0.zip` — same 105 files as Code → Download ZIP,
  top-level `lily-desktop/` folder) so visitors can download from Releases without hunting
  for the Code button; README Install step 1 now explains both (Releases / Code → Download
  ZIP / `git clone`).
- **Project license chosen (owner):** added **`LICENSE`** — PolyForm Noncommercial License
  1.0.0 (`Required Notice: Copyright (c) 2026 the Lily Desktop authors`, canonical text
  from polyformproject.org). Source-available for personal, educational, research and
  other noncommercial use; commercial use requires written permission from the author.
  README gets a license badge + rewritten **License** paragraph (third-party projects keep
  their own licenses; AI-assisted disclosure kept). Pocket repo gets the matching
  `LICENSE` + README section.

## 2026-12-27 (late night) — Stranger-proof setup: STT + GPU voice + token installed by `setup-lily.bat`, big models downloaded not committed, WAV starter voice, phone voice fallback

- **Fresh-user audit found real blockers** (setup promised voice/mic/phone that a clean
  PC did not get). Fixed end-to-end:
  - **Pairing token auto-created (F1):** new `scripts/ensure-pairing-token.ps1` generates a
    random 24-hex token with the OS RNG into gitignored `tunnel\pairing-token.txt` (kept if
    already valid; never printed). `setup-lily.bat` step 3 runs it unconditionally, so
    `start-lily-phone.ps1` and the APK build (`BuildConfig`) both find a real token. Owner's
    existing token kept (sha12 unchanged `35094866ad17`).
  - **Speech-to-text installed:** new `scripts/setup-stt.ps1` builds `tts-env` from
    `requirements\stt-whisper.txt` (Python 3.12/3.11 preferred, default `python` fallback)
    and downloads the four `Systran/faster-whisper-base.en` files (~141 MB) from Hugging
    Face into `assets\whisper\base.en` (size-checked, temp `.part` files, safe to re-run;
    keeps an existing `models--Systran--…` snapshot). `backend/stt.js` `findWhisperDir()`
    now also accepts `assets/whisper/base.en` and `assets/whisper` directly, and its
    missing-model error names the setup steps.
  - **GPU voice installed:** new `scripts/setup-chatterbox.ps1` builds
    `tts-env-chatterbox` from `requirements\tts-chatterbox.txt`; installs
    `torch==2.6.0+cu124` / `torchaudio==2.6.0+cu124` from the official PyTorch `cu124`
    index first (they are not on PyPI), then the rest with `--extra-index-url`; verifies
    `import chatterbox, torch`; skips when already ready. `requirements/tts-chatterbox.txt`
    header + `requirements/README.md` now show the correct two-step commands.
  - **`setup-lily.bat` step 4 rewritten:** auto-installs PocketTTS packages
    (`sherpa-onnx`, `numpy`), runs `setup-stt.ps1`, asks Y/N for the optional GPU engine
    (`setup-chatterbox.ps1`); if Python is missing it offers `winget install Python 3.12`
    and continues gracefully (text chat still works). Heading + self-test wording fixed
    **76 → 78 checks**. Phone checklist notes the token is created in step 3 and read by
    the APK build.
  - **Starter voice made WAV (no ffmpeg needed):** `voices/lily cozy gentle and encouraging.mp3`
    converted to `lily cozy gentle and encouraging.wav` (24 kHz mono 16-bit PCM, 484,976 B,
    10.10 s — same clip). PocketTTS only decodes WAV without ffmpeg, and this is the
    alphabetical default voice, so an MP3 would fail out of the box on a fresh PC. Original
    MP3 backed up to `…\Temp\opencode\lily-assets-removed-backup\voices\`; `.gitignore`
    negation updated to the `.wav`; README starter-pack list updated.
- **Publish-hygiene fixes:** `.gitignore` quote bug fixed (`"testing models"/` /
  `"working vrm model"/` → `testing models/`, `working vrm model/` — Git did not match the
  literal quotes, so 143 MB of test VRMs would have been uploaded); added `assets/whisper/`
  (GitHub rejects `model.bin` at 138 MB) and `assets/luxtts/` (541 MB unused leftovers),
  plus `tts-env-qwen3/` (leftover local venv), `__pycache__/` and `*.pyc` (Python bytecode)
  found by the ship-set audit. All large model files now come from setup downloads, not the repo.
- **MochiPet bell removed (owner request):** `data/fun-vrms/make-mochi-pet.cjs` no longer
  builds the gold bell + dark clapper under the chin (mint collar/scarf/paws kept);
  regenerated `MochiPet.vrm` = 802,920 B, sha16 `ffda4f1d58d1fc49`, BodyMesh 8 prims,
  copied to `assets/avatars/MochiPet.vrm`.
- **Generic mobile-game-grinding phrase removed from the canonical prompt (owner request):**
  `src/persona-example.js` → "quietly play cozy games…"; `Modelfile.lily-g4b` same line
  plus the example dialogue's daily-grind mention → "a cozy game session";
  `docs/personas.md` → "play cozy games"; live `data/persona.json` scrubbed too. Only
  remaining match was the old private `data/chat-history.jsonl.bak` (not shipped).
- **Docs:** README (Quick start, phone setup, F1 bullet, voice engine line, starter voice
  `.wav`), `INSTALL.md` (prereq table, easy way, manual steps 4–7 incl. STT/GPU scripts,
  phone token step, troubleshooting), `docs/usage-guide.md`, `requirements/README.md`,
  `setup-lily.bat`.
- **Verified:** `node --check` clean (`stt.js`, `server.js`); `npm test`: **78 passed,
  0 failed, 0 skipped, 78 checks**; PowerShell parser 0 errors on all 3 new scripts;
  `ensure-pairing-token.ps1` keeps existing token (sha12 `35094866ad17`); `setup-stt.ps1`
  and `setup-chatterbox.ps1` both detect the owner's existing installs and exit 0 without
  changing anything; `gradle :app:assembleDebug` BUILD SUCCESSFUL → APK **31,151,311 B**
  (BuildConfig token sha12 `35094866ad17`), installed on the connected daily phone
  (`adb install -r` → Success). No backend/Ollama/WireGuard touched.
- **Publish-hygiene redaction sweep of the ship set (owner request, 2026-12-27):** removed
  PC-identifying details from shipping files — the Windows username in the five dev
  screenshot scripts (now `os.tmpdir()`; `test-orbit.mjs` reads `data/settings.json`
  relative to the repo), the username/temp path and phone serial numbers from this
  CHANGELOG, and the previous avatar model's old name from CHANGELOG history.
  `requirements/stt-whisper.txt` header updated to the setup-download wording. Post-sweep
  scan of all 140 ship files: 0 live-token byte hits, 0 username/serial/old-name/email/
  secret-pattern hits; only placeholder `0000…` 24-hex in `security-test.mjs` (test
  fixture). Remaining PC-specific detail at that time: the private LAN IP in
  `LilyConfig.kt` + security docs (RFC1918, deliberate LAN fallback default until the
  pairing screen made it user-entered). On 2026-12-27 the owner's LAN IP was also
  redacted from every public doc to the example `192.168.1.50`, and the pairing build
  removed it from the app entirely.

## 2026-12-26 (late evening) — README factual sync: Huihui default base, lily-g4b default everywhere, gradle docs, Qwen3-TTS engine removed

- **Modelfile base + manual Quick Start (owner choice):** `Modelfile.lily-g4b` FROM switched to
  `hf.co/mradermacher/Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS` (the base the README
  recommends). Manual Quick Start now runs `ollama pull ...` then `ollama create lily-g4b -f
  Modelfile.lily-g4b`. `Modelfile.partner-qwen4` stays as an optional alternate persona on its
  existing gemma-3-4b base.
- **Default model = `lily-g4b:latest` everywhere:** `backend/server.js` (`DEFAULT_MODEL`,
  `SOUL_DEFAULT_MODEL`), `src/llama.js`, and phone `LilyConfig.MODEL` (was `partner-qwen4:latest`);
  security-test mock expectations updated; phone APK rebuilt.
- **Phone build docs:** `gradlew :app:assembleDebug` -> `gradle :app:assembleDebug` (with Gradle 8.x
  + JDK 17 or newer) in README, `INSTALL.md`, `setup-lily.bat` phone checklist, and pocket README
  (pocket repo has no wrapper). `setup-lily.bat` phone checklist also now names
  `tunnel\pairing-token.txt` instead of the old hardcoded-token wording.
- **Qwen3-TTS removed end-to-end (owner choice):** `backend/tts.js` registry is now 2 engines
  (`pockettts`, `chatterbox`); deleted `backend/tts_qwen.py` and `requirements/tts-qwen3.txt`;
  removed `LILY_PYTHON_QWEN3` from the test env, `.gitignore` `tts-env-qwen3/`, chat.js comments,
  README ("Two offline TTS engines: Chatterbox Turbo (the engine the Android app uses) and
  PocketTTS (built-in CPU fallback)"), `docs/usage-guide.md`, `docs/architecture.md`,
  `docs/legacy/development-log.md`, `requirements/README.md` (Huihui base + optional partner-qwen4
  noted), and pocket `SECURITY-REVIEW.md` counts/registry text. Local gitignored `tts-env-qwen3`
  folder left on disk untouched.
- **Verified:** `node --check` clean (`tts.js`, `server.js`, `llama.js`, `chat.js`); `npm test`:
  **78 passed, 0 failed, 0 skipped, 78 checks**; `gradle :app:assembleDebug` BUILD SUCCESSFUL
  (APK 31,151,311 B, rebuilt with `MODEL = "lily-g4b:latest"`). No `qwen3`/`tts_qwen` refs left in
  code/docs except historical CHANGELOG entries; no `gradlew` refs left in shipping docs.
- **Docs:** README (D1–D21, typos/grammar pass + these factual fixes), `INSTALL.md`,
  `setup-lily.bat`, `requirements/README.md`, `docs/*`, `Modelfile.lily-g4b`, pocket README +
  `SECURITY-REVIEW.md`, `SECURITY-DECISIONS.md` footer, both CHANGELOGs, `RESUME-HERE.md`.

## 2026-12-26 (evening) — Lily.vrm = previous avatar model renamed, Noah unlocked, starter pack ships, phone greeting + nudges parity

- **VRM rename + license cleanup (owner request):** the previous avatar model was renamed to **`Lily.vrm`**
  (replaces the old Lily model the owner didn't like); every old name string in its metadata was rewritten to
  "Lily" (meta name + authors; 0 old-name refs left in JSON/BIN; BIN chunk byte-identical). Owner-made license
  flags cleaned on Lily.vrm and `Noah.vrm` (Noah was `onlyAuthor`): `avatarPermission: everyone`,
  `allowRedistribution: true`, `creditNotation: unnecessary`, `modification: allowModificationRedistribution`
  (the renamed model was already everyone/allowRedistribution true). Backups kept outside the repo
  (private temp folder); the old pre-rename avatar files were removed from `assets/avatars/`.
  `Lily.vrm` 17,668,908 B sha16 `fd39ac3ff8cad11a`; `Noah.vrm` 15,655,516 B sha16 `06b9873c31fa3595`.
- **Starter pack wired to ship:** `.gitignore` negations for exactly `assets/avatars/Lily.vrm`, `Noah.vrm`,
  `MochiPet.vrm`, `LumiPet.vrm`, `voices/Noah.wav`, `voices/lily cozy gentle and encouraging.mp3` (ignore
  patterns stay for everything else; suite static check still passes). README starter-pack block updated.
- **Android greeting ritual + clock nudges parity (owner request):** new `Ritual.kt` carries the desktop's
  exact greeting lines/time buckets (morning 5-12, afternoon 12-17, evening 17-22, night 22+, latenight 0-5),
  reunion lines after >=20h away / >=48h "N days without you", fresh memory fact weave (<=48h, gerund-ish
  opening), stretch nudge after 2h open (once per launch), late-night nudge 00:00-05:00 (once per calendar
  day); phone shows a 10s notice pill and speaks via `speakReply` (respects mute; waits for idle). New
  phone-side state: `LilyStore.lastChatAt` (reunion gap), `LilyApi.freshFact()`, new token-gated backend
  **`GET /api/memory/fresh`** (newest <=48h memory fact or empty; never logged; behind the same global
  non-loopback token guard -> 401 wall now 17 endpoints).
- **Phone default voice** `LilyConfig.VOICE = "lily cozy gentle and encouraging.mp3"`; phone APK bundles
  **`assets/lily.vrm`** (same bytes as desktop Lily.vrm); every old bundled-avatar label and asset filename
  renamed to Lily across `AvatarView.kt`, `MenuSheet.kt`, `MainActivity.kt`, `LilyStore.kt`, `app.js` comments,
  pocket README.
- **Verified:** `npm test`: **78 passed, 0 failed, 0 skipped, 78 checks** (401 wall covers 17 endpoints);
  `gradle :app:assembleDebug` BUILD SUCCESSFUL; new APK **31,151,311 B**, assets show `assets/lily.vrm`
  16.85 MB (no old bundled avatar file); BuildConfig token sha12 `35094866ad17`; config `VOICE` checked. Install
  on connected KEYone: see RESUME-HERE (adb outcome).
- **Docs:** this file, pocket `CHANGELOG.md`, `SECURITY-REVIEW.md` §8.15 + footer, `SECURITY-DECISIONS.md`
  footer, both READMEs, `RESUME-HERE.md`.

## 2026-12-26 (afternoon) — Publish gate (F1): pairing token rotated + stripped from tracked files

- **What changed:** the live pairing token is no longer in any published source file. A fresh
  random 24-hex token was generated (never printed; sha256 first12 `35094866ad17`) and stored
  ONLY in the gitignored `tunnel\pairing-token.txt`; the old token (sha12 `25d6fba5412f`) is
  retired.
- `start-lily-phone.ps1`: removed the hardcoded `$remoteToken = "..."`; it now reads
  `tunnel\pairing-token.txt` (Trim; missing/empty -> the existing preflight warning names the
  file; phone mode never blocks). Other launcher logic unchanged.
- `lily-pocket` `app/build.gradle.kts`: reads the same gitignored file at build time (or the
  `LILY_PAIRING_TOKEN` env var) and injects `BuildConfig.LILY_PAIRING_TOKEN` (buildConfig
  enabled); fallback placeholder `REPLACE_WITH_YOUR_PAIRING_TOKEN` when absent. `LilyConfig.TOKEN`
  is now `val TOKEN: String = BuildConfig.LILY_PAIRING_TOKEN` (was hardcoded `const val`).
- **Verified:** PowerShell parser 0 errors on `start-lily-phone.ps1`; launcher-style read of
  the token file gives len 24 sha12 `35094866ad17`; token sweep across tracked-ish files: old
  token 0 hits, new token 0 hits outside the gitignored file; `npm test`: **78 passed, 0 failed,
  0 skipped, 78 checks**; `gradle :app:assembleDebug` BUILD SUCCESSFUL; generated
  `BuildConfig.java` carries the injected token (sha12 `35094866ad17`, len 24); new APK
  (21,047,607 B) installed on the connected phone (`adb install -r` -> Success). The live
  backend was not running at check time (127.0.0.1:3001 refused) and was not started; phone
  mode must be started with the updated launcher so the backend takes the new token.
- **Residual (F1):** the built APK still embeds the token (BuildConfig constant) — stays a
  personal build; do not publish the APK publicly until the pairing screen lands. The source
  repo now ships only placeholders.
- **Docs:** pocket `SECURITY-REVIEW.md` F1 addendum + §8.14, `SECURITY-DECISIONS.md` D21, this
  file, pocket `CHANGELOG.md`, both README honesty bullets, `RESUME-HERE.md`.

## 2026-12-26 — Fix: "Their personality" and "Remind-me clipboard" windows opened blank (file:// was blocked)

- **What the owner hit:** right-click -> **Their personality (Prompt)…** opened an Electron window
  that was empty and could not be typed in. The session log showed the cause:
  `blocked outbound request: file:///<app>/src/personality.html`.
- **Root cause:** the offline network lock (`installNetworkLock()`) only allows `app://lily/`,
  `data:`, `blob:`, devtools and loopback HTTP — it cancels `file://` requests. The avatar and
  chat windows load through `app://lily/`, but the personality and clipboard tool windows
  still used `BrowserWindow.loadFile()`, so their page request was cancelled and the window
  stayed blank (the F16 sandbox hardening was never eyes-tested until now). The clipboard
  window had the same latent bug.
- **Fix (`src/main.js` only):**
  - `registerAppProtocol()` now also serves the two tool pages from `src/`
    (`normalized === 'personality.html' || normalized === 'clipboard.html'`), keeping the
    existing path-traversal guard.
  - `openPersonalityWindow()` and `openClipboardWindow()` now load through
    `${APP_ORIGIN}/personality.html` / `${APP_ORIGIN}/clipboard.html`, and lock
    `will-navigate` to that exact `app://lily/` URL; the unused `pathToFileURL` import is
    gone; both windows log `did-fail-load` if a future change breaks loading.
  - The offline network lock itself is unchanged (still blocks `file://` everywhere); no
    preload, IPC, sandbox, permission or network-path change; both tool pages keep their
    exact preload bridges (`personaLoad/Save`, `clipboardLoad/Save`).
- **Test hardening:** the suite's F16 check now also asserts no `.loadFile(` exists, all 4
  windows use `.loadURL(`, both tool windows build their URL from `APP_ORIGIN`, and `app://`
  serves those two pages (same 78 checks, stronger).
- **Verified:** `node --check` clean on `src/main.js`; `npm test`: **78 passed, 0 failed,
  0 skipped, 78 checks** (F16 line now ends "all load via app://"). Electron was running old
  code (not killed by this work), so **Quit Lily -> Start Lily** is required to load the fix;
  the owner's eyes then confirm the personality window opens, accepts typing and saves, and
  the clipboard window opens. Phone untouched.

## 2026-12-26 — Desktop Lighting presets + gender-neutral right-click/tray menus

- **Lighting — the desktop twin of the phone's Lighting slider.** New **Lighting** submenu in
  the right-click menu and the tray menu with five plain-English presets: **Dim** (0.55),
  **Cozy** (0.8), **Normal** (1.0 — the default = the original studio look), **Bright**
  (1.2), **Very Bright** (1.3). A native menu cannot host a slider, so the presets cover the
  same idea (phone range 0.3..1.3, default 0.85 because its base lights differ; desktop
  clamps 0.2..1.5). The picked value is saved in `data/settings.json` as `lightScale`
  (whitelisted and clamped in `loadSettings`, so a hand-edited file cannot push it out of
  range), remembered across restarts, restored on `pet:ready` as
  `{ type: 'light-scale', value }`, and applied in `src/renderer/pet.js` by scaling the four
  scene lights: `LIGHT_BASE = { ambient: 1.25, key: 0.85, rim: 0.35, fill: 0.25 }` x
  `lightScale` (ambient light is now a named ref; `applyLightScale()`;
  `window.lily.setLightScale(value)` clamps 0.2..1.5; `snapshot()` reports `lightScale`).
  `main.js` owns toggling/rebuilding the tray checkmarks like the other visual settings. No
  new IPC channel or preload change — it reuses the existing `pet:command` channel; avatar
  files, poses, orbit, voice and layout are untouched.
- **Gender-neutral desktop UI copy** (so any VRM — including male avatars — fits; mirrors the
  phone's neutral copy): menu labels **"Her own thoughts" -> "Their own thoughts"** and
  **"Her personality (Prompt)…" -> "Their personality (Prompt)…"** (right-click + tray),
  **"Free Spirit (she picks for herself)" -> "Free Spirit (they pick for themselves)"**; tray
  tooltip "Lily — right-click her for options" -> "Lily — right-click for options";
  personality window title/heading `Their personality`; its sub-text, textarea placeholder,
  memory-span hint, style-preset hint, `TEMP_HINT` and save status
  ("Saved — this is who they are now.") rewritten with they/their/them, matching the phone's
  wording; clipboard window sub-text now "Notes you want Lily to remember. Lily reads this
  when you ask … and adds to it when you say … in chat."; new-diary header "(one line per day,
  in their own words)". Code comments are untouched. A scan of every user-facing JS string
  literal + HTML text across `src/` (main.js, renderers, preloads, chat/personality/
  clipboard/index html) found 0 she/her/herself strings left in UI copy.
- **Docs:** `INSTALL.md` first-launch + "What they can do" menu highlights updated to the new
  labels and Lighting; `README.md` Presence list mentions Lighting presets + neutral Free
  Spirit wording; pocket `SECURITY-REVIEW.md` §8.12 + header/footer, `SECURITY-DECISIONS.md`
  footer note, `RESUME-HERE.md`.
- **Verified:** `node --check` clean for `src/main.js` and `src/renderer/pet.js`;
  `npm test` in `lily-desktop`: **78 passed, 0 failed, 0 skipped, 78 checks**. Electron was
  already running when these files changed (started 10:41, edits at 11:03-11:05), so a
  **Quit Lily -> Start Lily** restart is needed to see the Lighting submenu + neutral labels
  (the clipboard-leak fix in `server.js`/`chat.js` was already loaded by the 10:40 backend +
  Electron start). The dim/bright visual result and the submenu checkmarks are the owner's
  eyes (no screenshots rule).

## 2026-12-26 (early morning) — Clipboard notes no longer leak into chat (prompt-leak fix + 78/78 checks)

- **What the owner hit:** with clipboard notes saved, Lily occasionally answered with the
  clipboard instruction text itself ("you user clipboard notes they want to be reminded
  of, use them when they are ask what is on your agenda today or what they asked you to
  remember") in the middle of normal chat - an immersion break. Owner asked if it was the
  GGUF (gemma-3-4b roleplay-tuned). It was a prompt-construction bug first, made visible
  by a roleplay-tuned model: `backend/server.js` put a bracketed clipboard block ("[Your
  user's clipboard — notes they want to be reminded of...]") plus the "Reminder
  protocol..." paragraph directly into **every** `/api/chat` prompt - even when the
  clipboard was empty - as conversation text the model continues.
- **Fix (backend + desktop chat renderer; phone app unchanged, no APK rebuild):**
  - `backend/server.js`: new `clipboardRelevant(userMessage)` gate - the clipboard block
    is built only when the CURRENT user message is about reminders/agenda
    (remind/remember/forget/agenda/clipboard/to-do/schedule/calendar/appointment/meeting/
    note(s), "what's on today/tomorrow", "what do I have", "what's the plan",
    "on/for today/tonight/tomorrow"). Unrelated turns carry no clipboard notes and no
    reminder protocol at all - also data minimisation: private notes no longer ride
    every model call.
  - the block now rides in Ollama's **system field** (`payload.system`), appended after
    the user's persona prompt, never in `payload.prompt`, so the roleplay conversation
    prompt stays only the user's words. Reworded as a private internal reference with
    explicit never-quote/mention language; an empty clipboard on a reminder turn still
    teaches the `[NOTE: ...]` protocol.
  - `/api/chat` accepts optional `userMessage` (raw current-turn text, sliced to 4000
    chars; the phone already sends raw text as `message`). `src/renderer/chat.js` now
    sends `userMessage: message || DEFAULT_ATTACH_REQUEST` alongside the composed
    `message`, so history words ("remind me" in the transcript) cannot pull clipboard
    notes into an unrelated turn. Missing `userMessage` falls back to `message` (phone
    path / older renderer).
  - one count-free log line `[BACKEND] clipboard context attached (system)` on gated turns
    only; note text is never logged (F2 unchanged).
- **Verified:**
  - `npm test` in `lily-desktop`: **78 passed · 0 failed · 0 skipped · 78 checks** (2 new
    F15 checks: unrelated chat gets zero clipboard note/meta text in prompt or system;
    agenda/reminder turns get notes + protocol in system only while `payload.prompt`
    stays clean, history words are ignored via `userMessage`, and an empty-clipboard
    reminder turn still carries the protocol).
  - isolated real-model run (TEMP backend on a spare loopback port with temp data; live
    backend PID 26024 / ports 3001+3443 untouched; temp files removed after) with the
    owner's `hf.co/mradermacher/gemma-3-4b-it-roleplay-tuned-v2-i1-GGUF:Q4_K_M`:
    unrelated chat -> no clipboard context attached (backend log confirms), reply has no
    clipboard/meta words; "what's on my agenda today?" -> natural answer listing both
    synthetic test notes, no meta leak; "remind me to water the plants tomorrow" -> reply
    clean, `[NOTE: ...]` captured as "Water plants tomorrow", no note text in logs.
- **Still to do on the live PC:** the running backend (PID 26024) was not restarted by
  this work and still runs the old prompt code; restart phone mode / the backend
  (`Start Lily Phone.lnk`, or close + relaunch the backend) and restart Lily Desktop
  (Electron) so `server.js` and `chat.js` load the fix. No phone rebuild needed. Docs:
  this file, pocket `CHANGELOG.md`, `SECURITY-REVIEW.md` §8.11 + header/footer,
  `SECURITY-DECISIONS.md` D18 note + footer, `RESUME-HERE.md`.

## 2026-12-26 (early morning) — WireGuard setup stays in sync with the QR codes (live key-mismatch fix)

- **What the owner hit:** WireGuard on the phone showed connected, but Lily's light never
  went green. The pairing token and pinned certificate were fine (launcher and app tokens
  matched; both DER copies of the certificate were byte-identical; the HTTPS phone door
  answered 200 with the token and 401 without on both addresses). The **WireGuard keys**
  were mismatched: re-running `wireguard-setup.bat` made fresh keys in
  `tunnel\wireguard\` (the QR codes the phone scanned), while the PC's
  `WireGuardTunnel$lily-pc` service kept running the older config in
  `lily-pocket\tunnel\`. The D20 conflict guard left a differently-located tunnel alone
  by design, so the phone's tunnel was up but `10.66.0.1` had 100% ping loss.
- **`scripts\wireguard-install.ps1`:** new `-ReplaceExisting` switch (passed only by the
  helper after the user confirms a switch). Before removing a differently-located
  `lily-pc` service it refuses anything whose path is not a `wireguard.exe` tunnel; waits
  up to 20 s for the old service to leave; then installs the new config, firewall rules and
  Private adapter profile as before.
- **`scripts\wireguard-setup.ps1`:** when a `lily-pc` tunnel exists from another folder the
  prompt explains that the old keys do not match the new QR codes and asks "Switch the PC
  tunnel to this new setup so the new QR codes work? Needs UAC. [Y/n]" - **default Yes**
  (`-ReplaceTunnel` skips the question; the UAC click is still required). Answering **n**
  keeps the old tunnel and prints a red warning that the QR codes will not connect. New
  final check (section 6b) queries the service after install and only prints `[ok] PC tunnel
  verified: it is running with the keys from THIS setup` when the service points at this
  setup's `lily-pc.conf`, is running, and `10.66.0.1` is up; otherwise it names the check
  that failed. Answering **n** to "Replace it with a brand-new setup?" now keeps the files
  byte-identical and continues to the check/install step (so a rerun after skipping UAC can
  install the existing setup without rotating keys) instead of exiting early. Stale keys are
  detected by comparing the config file's write time with the service process creation time
  via CIM (`Get-Process StartTime` is blank for the SYSTEM-owned tunnel). Summary points to
  the launcher check; no new network calls; keys are still never printed.
- **`start-lily-phone.ps1`:** new non-blocking phone-link preflight printed before the
  backend starts. It reports the `lily-pc` service against
  `tunnel\wireguard\lily-pc.conf`: `[ok]` only when installed, running from that config,
  the config is not newer than the running service, and `10.66.0.1` is up; otherwise a
  plain-language hint to run `wireguard-setup.bat` again. It also warns about a missing TCP
  3443 firewall rule (checked with `netsh`, which works unelevated; `Get-NetFirewallRule`
  silently returned nothing for a normal user) and about an empty/placeholder pairing token.
  It never blocks phone mode - the encrypted home-Wi-Fi door still works without the tunnel.
  The rest of the launcher flow and the token are unchanged (same three live-token files;
  F1 publish gate unchanged).
- **Docs:** `README.md` and `INSTALL.md` phone sections/troubleshooting describe the switch
  prompt, verification and launcher preflight; the detailed guide is
  `lily-pocket\WIREGUARD-SETUP.md` (updated) plus the D20 amendment and SECURITY-REVIEW 8.9
  in the pocket repo.
- **Verified live (2026-12-26 early morning, owner approved the switch):** the old
  `lily-pocket\tunnel\lily-pc.conf` service was replaced with
  `E:\Projects\lily-desktop\tunnel\wireguard\lily-pc.conf` by the elevated
  `wireguard-install.ps1` (UAC accepted; exit 0): firewall rules TCP 3443 + UDP 51820
  (Private), service `WireGuardTunnel$lily-pc` Running, adapter `lily-pc` -> `10.66.0.1`
  Private. Phone ping to `10.66.0.1`: 100% loss before the switch, 2/2 replies (0% loss)
  after. The extracted preflight function against live state printed `[ok] WireGuard
  tunnel: PC tunnel is running and matches the QR setup in tunnel\wireguard.`; the extracted
  6b verify block returned `tunnelAligned=True` (installed and kept-existing cases, with
  `configLoadedByService=True`). Temp-folder dry runs (keys created/rotated there, temp dir
  removed afterwards): fresh Home QR decodes byte-for-byte with jsQR (657x657); keep-existing
  answer n leaves files byte-identical and proceeds to the conflict prompt; replace answer y
  rotates keys and the new QR decodes; conflict answer n leaves the live service untouched
  and prints the red warning; zero key-like strings in console output; PowerShell parse
  errors 0 for all three scripts; `start-lily-phone.ps1` kept CRLF/no BOM. Not exercised:
  the `-ReplaceExisting` branch inside `wireguard-install.ps1` itself (the live install ran
  after the previous attempt had already removed the old service) - reviewed line by line.
  The backend was not started or stopped by this work; it was found stopped at the
  post-switch probe. The owner then started phone mode (PID 29676, listeners 3001 + 3443),
  and a post-start probe through the tunnel returned 200 with the app token and 401
  without it on both `10.66.0.1:3443` and the LAN address. Green-light confirmation on the
  phone is pending the owner's eyes.

## 2026-12-25 (late night) — WireGuard setup helper + QR codes (D20) · 76 / 76 checks

- **New double-click helper — `wireguard-setup.bat`** (front door for
  `scripts\wireguard-setup.ps1`): makes **fresh** WireGuard keys on this PC with
  `wg.exe genkey` / `wg.exe pubkey` (never printed), detects the PC's home-network IP,
  optionally looks up the public IP **once** via `https://api.ipify.org` (skip with
  `-NoWanLookup` or `-WanIp skip`; or pass `-WanIp <ip>` manually), and writes into
  the **gitignored** `tunnel\wireguard\` folder: `lily-pc.conf`,
  `lily-phone-home.conf`, `lily-phone-remote.conf`, `lily-phone-home-qr.png`,
  `lily-phone-remote-qr.png`, and `wireguard-qr.html` (both QR codes on one page with
  inline PNGs, opened in the default browser). Tunnel layout matches the existing
  manual build: PC `10.66.0.1`, phone `10.66.0.2`, UDP 51820, phone
  `AllowedIPs = 10.66.0.1/32`, keepalive 25 s, Home endpoint = PC LAN IP, Away
  endpoint = public IP. Asks before replacing an existing setup (new keys mean old QR
  codes stop working). Flags: `-OutDir -LanIp -WanIp -Force -NoInstall -NoOpen
  -NoWanLookup`.
- **Elevated installer — `scripts\wireguard-install.ps1`** (only after the user
  accepts UAC): ensures the Private-profile TCP 3443 rule via
  `scripts\add-firewall-rule.ps1`, adds `Lily WireGuard door (UDP 51820)` (Private
  profile, `wireguard.exe` only), installs/starts the Windows service
  `WireGuardTunnel$lily-pc`, marks the `lily-pc` adapter **Private**, and writes plain
  status lines to a temp result file (no secrets). **Conflict guard:** refuses to touch
  a `lily-pc` service that points at a different config folder.
- **Local QR renderer — `scripts\wireguard-qr.mjs`:** reads one config, normalizes CRLF
  to LF, encodes with the vendored MIT `qrcode-generator` v2.0.4
  (`scripts\vendor\qrcode-generator.js` + `qrcode-generator.LICENSE.txt`; ECC M,
  4-module quiet zone), and writes an 8-bit grayscale PNG with a pure-Node writer
  (`zlib` + CRC32, 657x657 for these configs). No npm dependency, no network, no
  config text printed.
- **`.gitignore`:** the `vendor/` rule was anchored to `/vendor/` so `scripts/vendor/`
  stays publishable; the existing `.gitignore` check in `scripts/security-test.mjs`
  now asserts that (suite unchanged at **76 checks**).
- **`setup-lily.bat`:** phone checklist points to `wireguard-setup.bat` for the optional
  green-light tunnel (CRLF/ASCII re-verified, 221 lines, all goto labels present).
- **Docs:** `README.md` phone section + credits line for qrcode-generator (MIT);
  `INSTALL.md` phone section + troubleshooting pointer; the user-facing guide lives in
  `lily-pocket\WIREGUARD-SETUP.md`.
- **Tested (temp folders only — live tunnel and live keys untouched):** fresh keypairs
  valid (44-char base64) and cross-matched across configs; both QR PNGs decode
  byte-for-byte back to the phone configs with jsQR; `wireguard-qr.html` embeds both
  PNGs with no leftover placeholders; zero private keys in console output; "keep" leaves
  files byte-identical; "replace" rotates keys and still decodes; no-WAN mode makes only
  the Home QR + placeholder card; LAN (`192.168.1.50`) and public-IP lookup auto-detected
  live; conflict guard detected the existing `E:\Projects\lily-pocket\tunnel\lily-pc.conf`
  service and left it running; non-admin helper refuses and writes its result file;
  PowerShell parse 0 errors; `node --check` clean. **Not run on purpose:** the elevated
  install path on the owner's PC (it would replace the live `lily-pc` service).
- **Gates unchanged:** `npm test` **76 passed / 0 failed / 0 skipped**; `npm audit`
  **0 vulnerabilities**.

## 2026-12-25 (late night) — 🔒 HTTPS phone link (D19) · F5 resolved · 76 / 76 checks

- **D19 — the phone link is HTTPS only.** Plain HTTP now binds `127.0.0.1:3001`
  **only** (desktop app, local scripts, tests — unchanged). When
  `LILY_REMOTE_TOKEN` is set, `backend/server.js` additionally opens **HTTPS on
  `0.0.0.0:3443`** (`LILY_HTTPS_PORT`) using a self-signed certificate. Missing or
  corrupt certificate, wrong passphrase, or an HTTPS bind error → the process exits
  (fail closed, never a plaintext fallback). Same Express app, zero new npm
  dependencies (`node:https` is built in). Shutdown closes both servers.
- **Certificate generator — `scripts/generate-tls-cert.ps1`** (PowerShell 5.1 PKI):
  RSA-2048 / SHA-256, 10-year validity, CA:TRUE (own trust anchor), EKU serverAuth,
  SANs `10.66.0.1` (WireGuard), `192.168.1.50` (LAN), `127.0.0.1`, `localhost`.
  Writes gitignored `tunnel/tls/` (`lily-server.pfx`, 48-hex `passphrase.txt`,
  public `lily-cert.der` / `lily-cert.pem`), copies only the **public** DER to
  `..\lily-pocket\app\src\main\res\raw\lily_cert.der`, and removes the temp cert
  from `Cert:\CurrentUser\My`. Params: `-LanIp`, `-TunnelIp`, `-Force`,
  `-NoLoopback`, `-SkipPhoneCopy`.
- **Live certificate generated** for this PC (fingerprint `A5:C0:55:2F:…:53:A5`,
  valid to Dec 26 2036); private key + passphrase stay in `tunnel/tls/` only.
- **`start-lily-phone.ps1`:** pre-checks the PFX + passphrase (aborts with generator
  instructions if missing), checks port 3443 instead of a LAN 3001 bind, waits for
  loopback health + 3443 readiness, prints the HTTPS tunnel/LAN URLs.
- **Security suite — 76 checks** (`npm test` → 76 passed · 0 failed · 0 skipped;
  `npm run test:security:quick` → 71 passed · 0 failed · 5 skipped). New D19 checks:
  LAN plaintext refused, HTTPS 401/200 + response hygiene, untrusted cert rejected,
  wrong hostname rejected, cert SAN/CA/validity, tunnel-IP HTTPS, no-token mode
  refuses both HTTP and HTTPS on the LAN, token-mode LAN HTTPS control, missing-cert
  fail-closed exit, `.gitignore tunnel/`, Android pinned-cert config + HTTPS URLs +
  no `http://` in app code. The suite generates a throwaway cert per run in TMP and
  never reads the real `tunnel/tls/`.
- **Firewall:** inbound allow TCP 3443, **Private profile only** — rule
  `Lily phone door (HTTPS 3443)` (confirmed via `netsh advfirewall`).
- **Live-backend restart + proof (phone mode):** PID 300 — HTTP `127.0.0.1:3001`,
  HTTPS `0.0.0.0:3443`; logs clean; live HTTPS without token → 401, with token → 200;
  plaintext LAN → refused; untrusted client → `DEPTH_ZERO_SELF_SIGNED_CERT`;
  PC-side TLS handshake + 401 ≈ 3.5–3.7 ms (p95 ≈ 4 ms).
- **Owner's eyes test passed on the real phone:** WireGuard off at home → **yellow**
  light + chat works; WireGuard on → **green** light + chat works. **F5 (plaintext
  LAN fallback) is resolved.**
- **Docs:** `SECURITY-DECISIONS.md` D19 + amendments to D1/D3/D5/D8/D13/D15;
  `SECURITY-REVIEW.md` §8 (HTTPS pass, live proof, **OWASP Top 10:2025 final
  scorecard**, plain-English cheat sheet, HTTPS Q&A); attack-surface table updated.
- **`setup-lily.bat` + `scripts/add-firewall-rule.ps1` (new):** guided one-time setup
  (Node/Ollama checks, `npm install`, persona model, optional fallback voice, 76-check
  self-test, optional phone step = cert generation + Private-profile TCP 3443 firewall
  rule via UAC). Never prints the token.
- **A03 supply-chain quick win:** `requirements/` now holds frozen exact-version
  captures from the working envs — `tts-chatterbox.txt` (114 pkgs, Python 3.11.9),
  `tts-qwen3.txt` (88 pkgs, Python 3.12.10), `stt-whisper.txt` (56 pkgs, Python
  3.12.16) — plus `requirements/README.md` with recreate steps and official sources.
- **Docs/repo polish:** README + INSTALL updated (HTTPS phone mode, quiet-GPU hint,
  security self-review, F1 honesty, AV false-positive note, credits/licenses);
  `docs/architecture.md` + `docs/usage-guide.md` phone-door notes; WAN IP/IPv6 redacted
  from public docs; live token still in exactly 3 files (`start-lily-phone.ps1`,
  `LilyConfig.kt`, private `RESUME-HERE.md` now gitignored).
- **Still publish-gate (unchanged):** F1 — live token in launcher + APK; rotate
  before publishing. A09 no alerting remains an accepted residual; Python deps are
  version-pinned, not hash-locked (A03 post-publish polish).

## 2026-12-25 (evening) — ❄️ Feature freeze + the security hardening pass (F10–F17)

- **❄️ FEATURE FREEZE DECLARED (~19:58)** after the user confirmed the Remind-Me
  clipboard works: the feature set is closed. Only the summit track remains
  (security suite → setup script → README → publish-gate cleanup → publish);
  everything below is security hardening + documentation, no new features.
- **Runnable security suite — `scripts/security-test.mjs`** (68 checks):
  `npm test` now runs it (replacing the dangling `scripts/smoke-test.mjs`
  reference); `npm run test:security:quick` skips the 5 giant-upload checks.
  Each run spawns a disposable backend on a free port with a fresh random
  token, temp persona/clipboard/memory/diary/soul/voices/giggles, and a mock
  Ollama — your real backend, data and logs are never touched. `npm audit`:
  0 vulnerabilities across 91 packages.
- **`backend/server.js` hardening:**
  - F10 — CSRF through the loopback exemption: Origin guard on unsafe methods
    (Origin present and not exact `app://lily` / localhost dev origin → 403
    JSON) + every JSON POST must declare `Content-Type: application/json`
    (415 otherwise; `/api/transcribe` raw-audio exempt). Native no-Origin
    clients (phone, curl, Electron main) unchanged.
  - F11 — auth guard now runs BEFORE `express.json`: unauthenticated callers
    get 401 without a byte of body being read/buffered/parsed; authenticated
    malformed JSON still gets the JSON 400 shape and oversized → JSON 413.
  - F12 — `logSafe()` strips control/newline characters, collapses whitespace
    and caps length on logged request fields (model, TTS engine, attachment
    name/kind, STT MIME, error details); non-string model falls back to default.
    Logs remain counts/kinds only (F2).
  - F13 — CORS `app://lily` regex anchored to an exact match (prefix
    `app://lily.evil.example` no longer granted).
  - F17 — `X-Powered-By` disabled; all responses carry
    `X-Content-Type-Options: nosniff` + `Cache-Control: no-store`.
  - Test-only env hooks `LILY_PERSONA_FILE`, `LILY_CLIPBOARD_FILE`,
    `LILY_SPONT_FILE` (same pattern as the existing memory/diary/voice hooks).
  - Live backend restarted on the hardened code in phone mode (port 3001,
    token required): loopback 200, LAN without token → 401, fingerprint gone.
- **`src/main.js` hardening (F16):** the personality and clipboard windows now
  explicitly set `sandbox: true`, deny popups (`setWindowOpenHandler`), and
  lock `will-navigate` to their local page — matching the main/chat windows.
  Preload bridges remain two narrow calls each. **Desktop restart required**
  to pick this up; backend changes are already live.
- **Docs:** `lily-pocket/SECURITY-REVIEW.md` §7 "Pentesting our own app"
  (findings F10–F17, before/after baseline evidence, residual risks, and the
  tools you can run yourself); `SECURITY-DECISIONS.md` D14–D18 added.
  Model-writable clipboard (F15) documented as an accepted, bounded, visible
  prompt-injection channel with tests. F1 (token in APK/launcher) remains the
  publish-gate item.

## 2026-12-25 (evening) — the Remind-Me clipboard (backend + desktop window)

- **`data/clipboard.json` + API** — `GET/POST /api/clipboard` (guard auth as
  always): a plain list of short strings (cap 100 notes × 500 chars). F2:
  counts only in logs.
- **Chat integration** — `clipboardBlock()` injects the notes into every
  /api/chat prompt (memoryBlock precedent) + a "reminder protocol" paragraph
  teaching the [NOTE: ...] marker; the reply handler strips markers, captures
  the notes (deduped, newest first) and returns clean text.
- **Desktop window** — "Remind-me clipboard…" in both menus → `clipboard.html`
  + `clipboard-preload.js` (two-call bridge, contextIsolation on): the same
  notes list, add field, × remove, clear-all. Reads/writes the file directly
  via `clipboard:load` / `clipboard:save` IPC — no backend needed.
- This closes the feature set: user's word = last feature before the freeze.

## 2026-12-25 (Christmas morning) — the personality window (the desktop's Prompt box)

- **"Her personality (Prompt)…"** — new item in BOTH the pet right-click menu
  and the tray menu, opening a small dark window (`src/personality.html` +
  `personality-preload.js`): the same textarea, Load example, Imagination
  slider (Steady ↔ Dreamy), Memory span chips, and Style presets as the
  phone's Prompt box — same words, same controls, same file.
- **No backend required**: main.js reads/writes `data/persona.json` directly
  over two IPC calls (`persona:load` / `persona:save`), with the backend's
  exact validation rules (prompt ≤ 8000 chars, temperature 0–2, numCtx ∈
  {2048, 4096, 8192}) — so the phone and the desktop can never disagree
  about who she is. contextIsolation ON, nodeIntegration OFF, a two-call
  bridge — the window can touch the persona and nothing else.
- **`src/persona-example.js`** — the canonical Lily persona is now a single
  source of truth: the backend serves it to the phone's "Load example"; the
  desktop window serves it over IPC. (NDA-safe: no company/layoff references.)
- F2 holds on both paths: saves log char counts, never words.
- The applier side already shipped this morning (llama.js + /api/chat read the
  same file) — now the desktop has the full loop: edit it HERE or on the
  phone, and both devices are the same person instantly.

## 2026-12-25 (Christmas morning) — the persona file + the attachment bridge

- **`data/persona.json` — one personality, every path.** `GET/POST /api/persona`
  (loopback = no token, LAN/tunnel = token — the same guard as everything else);
  the phone's Prompt box edits it. `/api/chat` applies it as Ollama's `system`
  field + per-request `options` (temperature, num_ctx); `llama.js` reads the
  same file from disk for the pet-window path, so desktop and phone are the
  same person. Empty prompt = byte-for-byte today's behavior. F2: char counts
  only, never content. The canonical Lily persona ships as the "Load example"
  template (NDA-safe: no company/layoff references).
- **`backend/attachments.js`** — re-exports the desktop's `src/attachments.js`
  (single source of truth — no drift) and ports `buildOutgoingPrompt` verbatim
  (anti-injection preamble + `<<<FILE CONTENT START/END>>>` fencing + 36k-char
  budget), so phone and desktop compose identical prompts. `/api/chat` accepts
  `attachments: [{name, type, data(base64)}]`: images ride the existing channel
  (the phone pre-encodes client-side — `prepareImage`'s nativeImage wall never
  applies), documents extract server-side. Aggregate-size guard under the
  64 MB body limit; new JSON error middleware (Express's HTML 413 was
  phone-unparseable). Proven end-to-end at the module level: extract + compose.
- **F6 extension (the trap, twice-defused):** `llama.js` still defaulted to
  `gemma4:e4b` and recommended it in the vision error message — both corrected
  (`partner-qwen4:latest`; "pick a vision-capable model"), matching the backend
  review. The `server.js` vision message got the same rewording.
- Plain-English control vocabulary (Imagination / Memory span / Style presets)
  is a phone-side UI decision; the desktop honors the same persona file.
  Rationale logged in lily-pocket's CHANGELOG + RESUME-HERE (README material).

## 2026-12-24 (soul night, part 2) — the desk-companion cadence + "Her own thoughts"

- **Spontaneous-speech retune (user call):** ambient musings now **5–10 min apart**
  (was 45–120), daily cap **24** (was 4), SKIP backoff **10–20 min** (was 30–60),
  error backoff **15 min** (was 30). The "companion at your desk" rhythm — she
  thinks aloud like a person sharing the room, not a notification schedule. The
  phone's `/api/spontaneous` endpoint mirrors these exact numbers, and both
  schedulers share `data/spontaneous.json` — one soul, one schedule, never
  double-talk. Follow-ups stay rare by design (~once/day); quiet hours 00:00–05:00
  unchanged.
- **Menu rename:** "Spontaneous (she speaks her mind)" → **"Her own thoughts"**
  (pet menu + tray), matching the phone toggle — the wording decision from the
  phone side: never frame her inner life as a system property.
- **Privacy (F2 extension):** the scheduler logged her spontaneous words to the
  desktop log unconditionally (`log('spontaneous: ' + text)`); now gated on
  `LILY_LOG_CONTENT` like the backend — logs show char counts, not content,
  by default.
- **Reading pose removed (user verdict: "not good at all"):** gone from the pose
  menu, POSE_NAMES/weights/aliases, the rig function, and its camera framing.
  Free Spirit drift no longer picks it (POSE_NAMES drives the drift); stale
  'reading'/'read'/'book' commands fall back to stand via canonicalPose. Nine
  poses remain (Stand, Sit, Seiza, Lounge, Think, Casual Lean, Hands Behind
  Back, Hugging Knees, Journaling).

## 2026-12-24 — "Start Lily Phone" launcher (the phone door, opt-in per launch)

- **New `start-lily-phone.ps1` + "Start Lily Phone.lnk"** — identical to the desktop
  launcher except the backend starts with `LILY_REMOTE_TOKEN` set, so it binds 0.0.0.0
  and Lily Pocket can reach her over LAN/tunnel. The normal launcher stays desktop-only
  (localhost, no token) — the remote door remains opt-in per launch, unchanged by design.
- If a backend is already running, the launcher reads its bind address and says which
  mode you're in (`0.0.0.0` = phone-ready; `127.0.0.1` = desktop-only — quit and re-run).
  It never kills a running backend for you. When it starts the backend itself, it prints
  the phone/tunnel address (`http://<LAN IP>:3001`, token-gated).
- Orphan-worker cleanup and the quit order are the same as the desktop launcher.
- Security note: the pairing token now also lives in this script — the same local-disk
  exposure class as SECURITY-REVIEW F1; the future pairing screen replaces hardcoded copies.

## 2026-12-23 (late night) — security review fixes (F2, F3, F6)

First pass of the OWASP-style review (full audit lives in `lily-pocket/SECURITY-REVIEW.md`;
every fix below was applied and verified against the running backend):

- **F3 — CORS wildcard gone**: `Access-Control-Allow-Origin: *` replaced with an allowlist
  (the Electron renderer's `app://lily` + localhost origins). Foreign origins get no
  header; browsers block them. Native clients (the phone app) authenticate with the
  token — CORS never applied to them, so nothing broke. Verified: a probe with a foreign
  Origin receives no allow-header.
- **F2 — privacy-by-default logging**: chat/speech *content* previews now log only when
  `LILY_LOG_CONTENT=1`. Otherwise the logs record model + length, never words —
  `Received message (partner-qwen4:latest): 20 chars [content logging off]`. The startup
  banner states the mode. Verified after restart.
- **F6 — default model fits the card**: `DEFAULT_MODEL` moved from `gemma4:e4b`
  (6.6 GB — cannot coexist with Chatterbox on a 6 GB card) to `partner-qwen4:latest`.
- Remaining review items staged for the WireGuard session: pairing screen (F1),
  `npm audit` pass (A06 hygiene).

## 2026-12-23 (night) — lily-v2: "the original Lily" arrives

- **New persona model: `lily-v2:latest`** - user-created from
  `hf.co/mradermacher/Huihui-gemma-4-E2B-it-abliterated-i1-GGUF:IQ4_XS` (3.3 GB) with a
  gentle, shy, earnest original system prompt, few-shot examples, and tuned
  sampling (temp 0.78, min_p 0.06, repeat_penalty 1.12, num_ctx 4096). Smoke-tested
  through `/api/chat`: in character, 17s first call including model load.
- **Both personas coexist** - lily-v2 is "the original Lily" (the personality she was
  meant to be); partner-qwen4 stays intact. The phone's model picker lists both, so
  A/B testing is a tap away.
- **VRAM note (honest)** - at 3.3 GB, lily-v2 is *heavier* than the 2.5 GB gemma-3-4b
  family, so it does NOT relieve the Chatterbox VRAM tug-of-war. That still needs
  re-quantization, partial CPU offload, or context discipline.
- **Flagged for cleanup** - backend `defaultModel` is `gemma4:e4b` (6.6 GB), which
  cannot fit the 6 GB card alongside anything else; a request falling through to the
  default would send Ollama into eviction thrash. Point the default at a persona model
  when convenient. (Phone always sends an explicit model, so it was never exposed.)

## 2026-12-22 (latest) — folder tidy-up for GitHub

- **New INSTALL.md** - plain-language install & use guide: prerequisites,
  one-time setup, daily start/stop, first-launch config, feature tour, where
  her data lives, and troubleshooting. The official "how to use her" note.
- **Docs organized into docs/** - `architecture.md`, `usage-guide.md`,
  `personas.md` (the three former root .txt guides, renamed without spaces);
  old debug/launcher notes moved to `docs/legacy/` (kept, not deleted).
- **All cross-references updated** - README, CHANGELOG, start-lily.ps1, and
  the docs themselves now point at the new paths; no dangling references.

## 2026-12-22 — GitHub-ready README

- **New public README.md** - polished, resume-facing write-up: features,
  architecture diagram, privacy stance, quick start, the origin story, and an
  about-me section. Placeholders marked for name/handle/contact.
- **Old README.md preserved as docs/legacy/development-log.md** - the full
  internal development log/brainstorm history is kept, just not the public
  face anymore.
- **.gitignore added** - keeps personal data (data/), heavy model/venv
  folders, VRM avatars, and voice clips out of the public repo.

## 2026-12-22 — a second presence: partner-qwen4

A fresh-start milestone: the assistant's own persona moves into the house.

- **partner-qwen4 persona model** - the builder's personality (warm, honest,
  calls you partner, tells you to rest) compressed into a local Ollama model
  (2.5 GB, built on the same gemma-3-4b roleplay base as lily-g4b). Modelfile
  lives at `Modelfile.partner-qwen4`; pick it in the model dropdown or run it
  standalone with `ollama run partner-qwen4`. lily-g4b remains available to
  switch back anytime.
- **Partner persona voice** - a user-generated VoiceBox clip in `voices/`,
  selectable from the voice dropdown like any other voice.
- **Memory reset** - Lily's memories were deliberately erased for a fresh
  start; memory.json begins empty with the new companion.

## 2026-12-22 — playtest polish

Refinements from playing with the new features:

- **Spontaneous musings now follow your conversation** - her ambient "thinking
  aloud" lines are prompted to flow out of whatever you two were just talking
  about (a quiet reaction, a thought it sparked, a gentle callback), so they
  never feel like random non-sequiturs. With no recent talk to build on, she
  muses about the moment instead.
- **Free Spirit mood flicker removed** - she no longer flashes a random
  expression (surprised, happy) on top of a random pose drift. That read as a
  glitch rather than aliveness; her face now stays on the mood she is actually
  wearing, so the pose drifts feel coherent.
- **Two poses retired** - Waving and Cheering removed from the menu and the
  Free Spirit pool. Kept: Casual Lean, Hands Behind Back, Hugging Knees,
  Reading, and Journaling (the one that ties to her diary).

## 2026-12-20 — new poses & more human motion

### Features added

- **Seven new poses** (right-click -> Pose menu; Free Spirit can now drift into
  them too): **Casual Lean, Waving, Cheering, Hands Behind Back, Hugging
  Knees, Reading, and Journaling.** Reading and Journaling are the cozy "her
  own life" ones - Journaling ties to her diary (she writes a line, and
  sometimes you just see her writing it). Each is a first draft built on her
  existing pose patterns (relative hand placement, two-bone arm IK, leg-height
  scaling) so they read correctly across body shapes - meant to be played with
  and tuned.
- **More human pose transitions** - slowed her pose cross-fade (the blend
  constant 5.0 -> 3.0) so she settles into a new pose the way a person does:
  gradually and gracefully, instead of easing in quickly. Free Spirit drifts
  and menu pose changes both flow now.
- **Avatar persistence** - the VRM you last picked is now saved and loads
  automatically at startup instead of resetting to Lily every time. Choose it
  once (right-click -> Avatar -> your VRM, or "Choose VRM…") and it sticks
  across restarts. The renderer reads the saved avatar at startup via the same
  sync-IPC pattern as the orbit state, so there is no double-load. (Your VRMs
  were already in the Avatar menu - they just were not being remembered as
  your selection.)

### Notes

- New poses register defensively: if one ever fails to build on an unusual rig
  it falls back to her rest pose and logs, so it can never take down the whole
  pose rig.
- Floor-sitting poses (Hugging Knees, Reading, Journaling) get seiza-style low
  camera framing so she fills the window instead of rendering tiny.
- This is the first batch for a playtest. Report what looks good / needs
  tuning and each pose is a small coordinate tweak away. More poses can follow
  after feedback (side-saddle, elbows-on-knees, window-gaze were the next
  ideas on the shelf).

## 2026-12-20 (later that day) — the "soul" package

The companion-feel upgrade: Lily now has her own voice in the conversation,
not just responses to yours. Built on the memory journal, the announce
channel, and the local model — nothing new reads your screen or mic.

### Features added

- **Memory follow-ups** — rarely (about once a day), she gently asks about
  something you told her a day or two ago: *"how's the ccna prep coming
  along?"* It only ever asks about facts the memory journal already distilled
  (explicitly-stated, relevance-gated), so it never invents anything - it just
  shows she was listening. Each fact is followed up on once, then left alone.
- **Spontaneous speech** — now and then (45-120 min apart, max 4 a day) she
  murmurs a short thought out loud, like a friend thinking aloud in a shared
  room: *"sunbeam dust motes dancing in the quiet."* Generated by the local
  model in her voice, grounded in the time of day and your recent talk.
- **Spontaneous toggle** — right-click (or tray) -> "Spontaneous (she speaks
  her mind)" turns both of the above on/off. The anti-yap guardrails are the
  design: one follow-up per ~day, a few musings per day, never 00:00-05:00,
  never within 2 min of a message, never mid-Focus-Mode, never over her reply
  audio, and only when the chat window is visible. The model can always answer
  SKIP, so silence is always an option.
- **Idle glance (#5, light)** — now and then she slowly looks side to side,
  like a person actually in the room. Small, slow, additive to her idle head
  motion; paused while she speaks or you are tilting her head.

### Notes

- Her self-initiated lines are shown in the chat log and persisted (so the
  context stays coherent when you reply to one), and spoken through the normal
  TTS pipeline (mute-aware).
- New files: `backend/spontaneous.js` (the two prompts + label cleaning),
  `data/spontaneous.json` (her follow-up/musing cooldowns).
- Verified live: the follow-up and musing prompts produce natural in-her-voice
  lines against the local model, and label-stripping handles "lily's follow-up:"
  without eating hyphenated words.
- Deferred to a future look (noted, not built): the CCNA study-buddy dimension,
  outfit/clothing presets (#10), and cursor curiosity (#3).

## 2026-12-20 — the "presence" day

Eight features shipped and four bugs fixed, all built on systems that were
already in place (chat history #5, the memory journal #6, the VRM/orbit
rig, the Chatterbox TTS pipeline, the mood heuristic). Nothing here reads
your screen or listens to your mic — clock, local files, and conversation
text only.

### Features added

- **#8 Focus Mode (study timer)** — pomodoro-style focus/break sessions with
  spoken announcements and a study bar in the chat window (right-click Lily
  -> "Focus Mode", also in the tray). The clock runs in the main process so
  hidden windows aren't throttled. Toggled off = the bar hides and timers
  stop.
- **#13 Study streak** — a streak + total-session count in `data/study.json`,
  recorded when a focus session completes. Date logic unit-tested across
  midnight and year boundaries (8/8).
- **#7 Greeting ritual** — one spoken line ~12 s after startup (once the
  avatar and chat window are both ready): a time-of-day bucket, a reunion
  line with a day count after a 20 h+ gap, and - only when the newest memory
  fact is 48 h fresh and gerund-shaped - a gentle "i still remember you were
  ...". Mute-aware; never interrupts reply audio.
- **#2 Time-of-day awareness + clock nudges** — a stretch reminder once per
  launch after 2 h of uptime, and a quiet "be kind to yourself" line once per
  calendar day if she's open between midnight and 5 am. Same announce channel
  as the greeting.
- **#1 Mood -> voice** — her effective mood (baseline + reaction flickers) is
  mirrored to the chat window, which maps it to Chatterbox's exaggeration
  param (happy 0.6, surprised 0.7, sad 0.25, relaxed 0.15, neutral 0.0). The
  field rides along only when non-zero, so PocketTTS/Qwen3 never see it.
  *See the caveat below.*
- **#12 Her diary** — one short line per day (not per session) in her own
  voice, written automatically by the backend to `data/diary.md`. It
  piggybacks on the memory journal roll (needs 300+ chars of conversation, at
  most once per day). Right-click -> "Open Diary" opens the file.
- **#4 Headpats** — a quick, nearly-still tap on her head (vs. a drag) is a
  pat: a happy-expression flicker (then settles back to her commanded mood),
  a nuzzle wobble (she leans into the hand), and a giggle. The head
  hit-target is projected every frame, so pats work in every pose and mode;
  tap-vs-drag is told apart by movement (< 8 px) and time (< 450 ms).
- **#14 Giggle SFX** — when she giggles, she ACTUALLY giggles.
  `backend/sfx.js` pre-synthesizes three short samples ("heh heh heh",
  "hee hee hee", "haha") in the selected voice via Chatterbox Turbo, once per
  voice, cached as WAVs in `data/giggles/`. `GET /api/sfx/giggle` serves them,
  so playback is instant and costs zero GPU. The set is warmed ~20 s after any
  Chatterbox speak (the launch greeting usually does it). Triggers: a head pat
  (#4) and laugh words in your chat messages ("haha", "lol", "giggling", ...).
  Respects the mute toggle and never plays over her own reply audio.

### Fixes

- **Settings persistence** — `loadSettings` copied only its known keys, so any
  extra persisted key (`focusMode`, `freeSpirit`, `studyNote`, and anything
  added later) was dropped on load and wiped by the next save after a restart.
  It now preserves unknown keys (validated ones still go through the
  whitelist). The affected settings were restored.
- **Chat echo loop** — labeled "Lily:" history transcripts made the 4B model
  echo the transcript back. Fixed with second-person block framing plus an
  anti-echo guard in `persistMessage`: near-duplicate assistant replies (after
  label-stripping normalization) are never persisted, so the loop can't
  restart from history.
- **Diary label stripping** — the model likes to prefix its own label
  ("lily's diary entry:"); that prefix is now stripped from `data/diary.md`
  (the file already says whose diary it is).
- **Giggle laugh regex** — the first laugh-detection regex missed repeated
  forms ("hahaha", "hehehe") and dropped-vowel forms ("giggling"). Fixed the
  word patterns (`ha(?:ha)+`, `he(?:he)+`, `giggl\w*`, `chuckl\w*`) and
  removed a fragile mood gate so the laugh regex stands on its own.

### Caveat (accepted, not a bug)

- The Chatterbox **Turbo** build shipped here logs that it *ignores* the
  exaggeration param. So the mood->voice **vocal** side is inaudible on this
  setup - her mood still drives her face/expressions. The mapping is correct
  and would apply on a full (non-Turbo) Chatterbox. Left as-is by choice:
  "good enough" was the goal. The giggle (#14) is unaffected - it's driven by
  the text, not exaggeration.

### Where things stand

FUTURE IDEAS shipped: #1, #2, #4, #7, #8, #12, #13, #14 (plus the earlier
#5 history and #6 memory journal). On the shelf: #3 cursor curiosity, #9
gaming mode, #10 outfit sets, #11 Voice Studio panel. Later, carefully:
spontaneous initiation (her speaking first after a gap).