// Lily's extras — everything behind the ✨ button under the gear in the chat
// window. One panel, six small tabs:
//   Notes     sticky-notes layer (Remind-Me clipboard + open loops + gentle
//             notes), plus the once-a-day morning / evening check-ins
//   Rain      "Rain on the window" procedural ambience (./ambience.js):
//             rain / wind / 3-track lo-fi radio / fireplace
//   Cosmetic  Desk Drawer (all OFF by default for a clean desktop), Mochi &
//             Lumi roommates, Decorate chat (theme presets + color wheels),
//             message timestamps - avatar/window prefs go through the preload
//             bridge to the main process; the chat theme is local CSS vars
//   Study     "Read with me" (chunked TTS reader with play / pause,
//             rewind/forward 5 s, draggable player bar, auto-place bookmark +
//             timestamped note bookmarks)
//   Doodles   Lily's sketchbook + sticker/note picker (./doodles.js); "Lily can
//             send doodles?" is opt-in and OFF by default
//   Keepsakes Question Jar, replies to her diary, and the "Our Year" keepsake
//
// Security notes: all rendering is DOM APIs + textContent (no innerHTML with
// data); doodles are allowlisted ids drawn by doodles.js; every backend call
// goes to the local loopback backend (same origin rules as the rest of chat).

import { DOODLES, DOODLE_IDS, createDoodleSvg, doodleLabel } from './doodles.js';
import { createAmbienceEngine, AMBIENCE_LAYERS, AMBIENCE_PRESETS } from './ambience.js';

const API_BASE = 'http://localhost:3001';
const PREF = {
  notesLayer: 'lily.extras.notesLayer',
  routines: 'lily.extras.routines',
  focusAuto: 'lily.extras.focusAuto',
  ambience: 'lily.extras.ambience',
  lilyDoodles: 'lily.extras.lilyDoodles',
  chatTheme: 'lily.chat.theme',
  chatTextSize: 'lily.chat.textSize',
  deskFallback: 'lily.extras.deskFallback',
};

// Accessibility: chat conversation text size (px), stored per PC.
const CHAT_TEXT_DEFAULT = 13;
const CHAT_TEXT_MIN = 10;
const CHAT_TEXT_MAX = 22;

// "Decorate chat" presets. The default blue/black is always first; custom
// colors from the color wheels are saved separately (localStorage).
const THEME_PRESETS = [
  { id: 'default', name: 'Default', bg: '#0c101c', accent: '#78aaff' },
  { id: 'midnight', name: 'Midnight purple', bg: '#150f26', accent: '#b088ff' },
  { id: 'forest', name: 'Forest', bg: '#0c1812', accent: '#7fd6a4' },
  { id: 'rose', name: 'Rosé', bg: '#24121a', accent: '#ff8fb8' },
  { id: 'amber', name: 'Amber', bg: '#1d150a', accent: '#ffb75e' },
  { id: 'mint', name: 'Mint', bg: '#0b1a1b', accent: '#6fe3d2' },
  { id: 'ocean', name: 'Deep ocean', bg: '#071726', accent: '#5cc8ff' },
  { id: 'mono', name: 'Mono', bg: '#101114', accent: '#cfd3dc' },
];
const DEFAULT_THEME = { bg: THEME_PRESETS[0].bg, accent: THEME_PRESETS[0].accent };

const GENTLE_LINES = [
  'you did good today.',
  'drink some water, love.',
  'unclench your jaw. roll your shoulders.',
  'it is okay to do the next small thing.',
  'i am glad you are here.',
  'you do not have to earn a break.',
  'one thing at a time. i am right here.',
  'look away from the screen for a second.',
  'you are allowed to take up space today.',
  'whatever today was, you got through it.',
];

const DOODLE_CAPTIONS = {
  rain: ['rain on the window', 'cozy rain', 'listen to that'],
  heart: ['just because', 'for you', 'a little heart'],
  cat: ['a little kitty', 'kitty says hi', 'soft paws'],
  coffee: ['iced coffee, obviously', 'coffee break?', 'one cup of motivation'],
  us: ['you and me', 'us', 'my favorite person'],
  star: ['you did good today', 'a gold star for you', 'shiny'],
  moon: ['goodnight when you are ready', 'the moon is up', 'sleepy sky'],
  flower: ['something growing', 'a flower for your desk', 'tiny bloom'],
  book: ['read with me?', 'one more chapter', 'bookmark this'],
  cloud: ['sleepy cloud', 'take a little rest', 'soft day'],
  sun: ['good morning', 'a little sunshine', 'bright side'],
  leaf: ['a small leaf', 'something green', 'gentle day'],
  tea: ['tea time?', 'warm cup', 'breathe for a sec'],
};

const READER_CHUNK_CHARS = 240;
const MAX_READ_CHARS = 400000;

const $ = (id) => document.getElementById(id);

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export function initExtras(api) {
  const bridge = api && api.bridge ? api.bridge : null;

  // ---- element handles -----------------------------------------------------
  const extrasToggleEl = $('chat-extras-toggle');
  const extrasPanelEl = $('extras-panel');
  const tabButtons = Array.from(document.querySelectorAll('.extras-tab'));
  const tabSections = {
    notes: $('extras-tab-notes'),
    ambience: $('extras-tab-ambience'),
    desk: $('extras-tab-desk'),
    study: $('extras-tab-study'),
    doodles: $('extras-tab-doodles'),
    keepsakes: $('extras-tab-keepsakes'),
  };
  const notesTrayEl = $('notes-tray');
  const notesLayerToggle = $('notes-layer-toggle');
  const notesAddInput = $('notes-add-input');
  const notesAddBtn = $('notes-add-btn');
  const notesGentleBtn = $('notes-gentle-btn');
  const routinesToggle = $('routines-toggle');
  const ambiencePresetsEl = $('ambience-presets');
  const ambienceVolumeEl = $('ambience-volume');
  const ambienceLayersEl = $('ambience-layers');
  const ambienceFocusAutoEl = $('ambience-focus-auto');
  const deskPropsEl = $('desk-props');
  const deskPetsEl = $('extras-tab-desk');
  const timestampsToggleEl = $('timestamps-toggle');
  const themePresetsEl = $('theme-presets');
  const themeBgEl = $('theme-bg');
  const themeAccentEl = $('theme-accent');
  const themeResetBtn = $('theme-reset');
  const themeStatusEl = $('theme-status');
  const chatTextMinusBtn = $('chat-text-minus');
  const chatTextPlusBtn = $('chat-text-plus');
  const chatTextResetBtn = $('chat-text-reset');
  const chatTextSizeLabel = $('chat-text-size-label');
  const readerBookmarksBtn = $('reader-bookmarks-btn');
  const readerBookmarksEl = $('reader-bookmarks');
  const readerBmNoteEl = $('reader-bm-note');
  const readerBmAddBtn = $('reader-bm-add');
  const readerBmListEl = $('reader-bm-list');
  const readerPickBtn = $('reader-pick');
  const readerFileInput = $('reader-file-input');
  const readerDocNameEl = $('reader-doc-name');
  const readerPrevBtn = $('reader-prev');
  const readerPlayBtn = $('reader-play');
  const readerNextBtn = $('reader-next');
  const readerProgressEl = $('reader-progress');
  const readerBarEl = $('reader-bar');
  const readerBarFillEl = $('reader-bar-fill');
  const readerBarKnobEl = $('reader-bar-knob');
  const readerTimeEl = $('reader-time');
  const readerTextEl = $('reader-text');
  const readerChatBtn = $('reader-chat');
  const readerClearBtn = $('reader-clear');
  const readerStatusEl = $('reader-status');
  const sketchbookNewBtn = $('sketchbook-new');
  const sketchbookPickerBtn = $('sketchbook-picker-btn');
  const sketchbookListEl = $('sketchbook-list');
  const lilyDoodlesToggleEl = $('lily-doodles-toggle');
  const jarQuestionEl = $('jar-question');
  const jarAnswerEl = $('jar-answer');
  const jarSaveBtn = $('jar-save');
  const jarStatusEl = $('jar-status');
  const jarHistoryEl = $('jar-history');
  const diaryListEl = $('diary-list');
  const yearBtn = $('year-btn');
  const yearStatusEl = $('year-status');
  const chatDoodleBtn = $('chat-doodle');
  const doodlePickerEl = $('doodle-picker');

  // ---- tiny helpers --------------------------------------------------------
  const storeGet = (key) => { try { return api.storageGet(key); } catch (e) { return null; } };
  const storeSet = (key, val) => { try { api.storageSet(key, val); } catch (e) {} };
  const errText = (e) => (e && e.message) ? e.message : String(e || 'unavailable');

  async function apiGet(path) {
    const res = await fetch(API_BASE + path);
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data || {};
  }

  async function apiPost(path, body) {
    const res = await fetch(API_BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data || {};
  }

  function makeBtn(label, cls, title) {
    const b = document.createElement('button');
    b.type = 'button';
    if (cls) b.className = cls;
    b.textContent = label;
    if (title) b.title = title;
    return b;
  }

  // =========================================================================
  // Panel open / close / tabs
  // =========================================================================
  let activeTab = 'notes';
  let panelOpen = false;

  function activateTab(name) {
    if (!tabSections[name]) return;
    activeTab = name;
    for (const b of tabButtons) {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const [key, sec] of Object.entries(tabSections)) {
      if (sec) sec.classList.toggle('hidden', key !== name);
    }
    if (name === 'ambience') syncAmbienceUi();
    if (name === 'keepsakes') refreshKeepsakes();
    if (name === 'doodles') refreshSketchbook();
    if (name === 'notes') refreshNotes();
  }

  function setPanelOpen(open) {
    panelOpen = !!open;
    if (extrasPanelEl) extrasPanelEl.classList.toggle('hidden', !panelOpen);
    if (extrasToggleEl) {
      extrasToggleEl.classList.toggle('open', panelOpen);
      extrasToggleEl.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    }
    if (panelOpen) {
      closeDoodlePicker();
      if (api.closeSettings) api.closeSettings();
      activateTab(activeTab);
    }
  }

  if (extrasToggleEl) {
    extrasToggleEl.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelOpen(!panelOpen);
    });
  }
  for (const b of tabButtons) {
    b.addEventListener('click', () => activateTab(b.dataset.tab));
  }
  document.addEventListener('pointerdown', (e) => {
    const target = e.target;
    if (panelOpen && extrasPanelEl && !extrasPanelEl.contains(target) && extrasToggleEl && !extrasToggleEl.contains(target)) {
      // Clicks inside the settings popover or the doodle picker have their own handlers.
      const inPicker = doodlePickerEl && doodlePickerEl.contains(target);
      const inDoodleBtn = chatDoodleBtn && chatDoodleBtn.contains(target);
      if (!inPicker && !inDoodleBtn) setPanelOpen(false);
    }
    if (doodlePickerEl && !doodlePickerEl.classList.contains('hidden')
        && !doodlePickerEl.contains(target) && chatDoodleBtn && !chatDoodleBtn.contains(target)) {
      closeDoodlePicker();
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pickerOpen = doodlePickerEl && !doodlePickerEl.classList.contains('hidden');
    if (pickerOpen) { closeDoodlePicker(); return; }
    if (panelOpen) setPanelOpen(false);
  });

  // =========================================================================
  // Notes: sticky-note layer + gentle notes + open loops + routines
  // =========================================================================
  const notesState = {
    clipboard: [],
    gentle: [],
    loops: [],
    doneToday: 0,
    routines: { morning: false, evening: false },
  };
  let routineNote = null; // { slot, line } shown once this session
  let lastGentle = '';
  const claimedSlots = new Set();

  function layerEnabled() {
    return storeGet(PREF.notesLayer) !== '0';
  }

  function routinesEnabled() {
    return storeGet(PREF.routines) !== '0';
  }

  function renderNotesTray() {
    if (!notesTrayEl) return;
    notesTrayEl.textContent = '';
    if (!layerEnabled()) {
      notesTrayEl.classList.add('hidden');
      return;
    }
    const addNote = (cls, icon, text, source, id) => {
      const row = document.createElement('div');
      row.className = 'sticky-note' + (cls ? ' ' + cls : '');
      const ic = document.createElement('span');
      ic.className = 'sticky-icon';
      ic.textContent = icon;
      const body = document.createElement('span');
      body.className = 'sticky-text';
      body.textContent = text;
      const done = makeBtn('✓', 'done', source === 'loop' ? 'Mark as done' : 'Done');
      done.setAttribute('aria-label', 'Done: ' + text);
      done.addEventListener('click', () => noteAct('complete', source, id, text));
      const dismiss = makeBtn('×', 'dismiss', source === 'loop' ? 'Drop this loop' : 'Dismiss');
      dismiss.setAttribute('aria-label', 'Dismiss: ' + text);
      dismiss.addEventListener('click', () => noteAct('dismiss', source, id, text));
      row.appendChild(ic);
      row.appendChild(body);
      row.appendChild(done);
      row.appendChild(dismiss);
      notesTrayEl.appendChild(row);
    };

    if (routineNote) {
      const row = document.createElement('div');
      row.className = 'sticky-note routine';
      const ic = document.createElement('span');
      ic.className = 'sticky-icon';
      ic.textContent = routineNote.slot === 'morning' ? '☀' : '☾';
      const body = document.createElement('span');
      body.className = 'sticky-text';
      body.textContent = routineNote.line;
      const notNow = makeBtn('not now', '', 'Skip this check-in for today');
      notNow.addEventListener('click', () => { routineNote = null; renderNotesTray(); });
      row.appendChild(ic);
      row.appendChild(body);
      row.appendChild(notNow);
      notesTrayEl.appendChild(row);
    }
    for (const l of notesState.loops) addNote('loop', '↻', l.text, 'loop', l.id);
    for (const n of notesState.clipboard) addNote('', '❏', n, 'clipboard', '');
    for (const g of notesState.gentle) addNote('', '♥', g.text, 'gentle', g.id);

    const empty = !routineNote && !notesState.loops.length && !notesState.clipboard.length && !notesState.gentle.length;
    notesTrayEl.classList.toggle('hidden', empty);
  }

  async function refreshNotes() {
    try {
      const snap = await apiGet('/api/notes');
      notesState.clipboard = Array.isArray(snap.clipboard) ? snap.clipboard : [];
      notesState.gentle = Array.isArray(snap.gentle) ? snap.gentle : [];
      notesState.loops = Array.isArray(snap.loops) ? snap.loops : [];
      notesState.doneToday = Number(snap.doneToday) || 0;
      notesState.routines = snap.routines || { morning: false, evening: false };
    } catch (e) { /* backend offline: keep what we have */ }
    renderNotesTray();
  }

  function applyNotesSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    notesState.clipboard = Array.isArray(snap.clipboard) ? snap.clipboard : [];
    notesState.gentle = Array.isArray(snap.gentle) ? snap.gentle : [];
    notesState.loops = Array.isArray(snap.loops) ? snap.loops : [];
    notesState.doneToday = Number(snap.doneToday) || 0;
    notesState.routines = snap.routines || notesState.routines;
    renderNotesTray();
  }

  async function noteAct(action, source, id, text) {
    try {
      const r = await apiPost('/api/notes', { action, source, id, text });
      applyNotesSnapshot(r.snapshot);
      if (action === 'complete') api.showStatus('Nice - checked off.', { info: true, clearAfter: 2200 });
    } catch (e) {
      api.showStatus('Notes: ' + errText(e), { info: true, clearAfter: 4000 });
    }
  }

  async function addClipboardNote() {
    if (!notesAddInput) return;
    const text = notesAddInput.value.trim();
    if (!text) return;
    try {
      const notes = [text].concat(notesState.clipboard).slice(0, 100);
      await apiPost('/api/clipboard', { notes });
      notesAddInput.value = '';
      await refreshNotes();
      api.showStatus('Note pinned.', { info: true, clearAfter: 2000 });
    } catch (e) {
      api.showStatus('Could not add the note: ' + errText(e), { info: true, clearAfter: 4000 });
    }
  }

  async function addGentleNote() {
    let text = pickOne(GENTLE_LINES);
    for (let i = 0; i < 6 && text === lastGentle; i++) text = pickOne(GENTLE_LINES);
    lastGentle = text;
    try {
      const r = await apiPost('/api/notes', { add: 'gentle', text });
      applyNotesSnapshot(r.snapshot);
      api.showStatus('Lily left you a little note.', { info: true, clearAfter: 2200 });
    } catch (e) {
      api.showStatus('Notes: ' + errText(e), { info: true, clearAfter: 4000 });
    }
  }

  if (notesLayerToggle) {
    notesLayerToggle.checked = layerEnabled();
    notesLayerToggle.addEventListener('change', () => {
      storeSet(PREF.notesLayer, notesLayerToggle.checked ? '1' : '0');
      renderNotesTray();
    });
  }
  if (routinesToggle) {
    routinesToggle.checked = routinesEnabled();
    routinesToggle.addEventListener('change', () => {
      storeSet(PREF.routines, routinesToggle.checked ? '1' : '0');
      if (routinesToggle.checked) maybeRoutine();
    });
  }
  if (notesAddBtn) notesAddBtn.addEventListener('click', addClipboardNote);
  if (notesAddInput) {
    notesAddInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addClipboardNote(); }
    });
  }
  if (notesGentleBtn) notesGentleBtn.addEventListener('click', addGentleNote);

  // Routines: once per day per slot, claimed server-side (skippable, no guilt).
  async function maybeRoutine() {
    if (!routinesEnabled()) return;
    const hour = new Date().getHours();
    const slot = (hour >= 5 && hour < 12) ? 'morning' : ((hour >= 17 && hour < 23) ? 'evening' : '');
    if (!slot) return;
    const key = new Date().toDateString() + ':' + slot;
    if (claimedSlots.has(key)) return;
    claimedSlots.add(key);
    try {
      const r = await apiPost('/api/routines/claim', { slot });
      if (r && r.show && r.line) {
        routineNote = { slot, line: String(r.line) };
        renderNotesTray();
        if (api.speakLine) api.speakLine(r.line);
      }
    } catch (e) { /* backend offline: no routine today */ }
  }

  // =========================================================================
  // Rain on the window: procedural ambience
  // =========================================================================
  const ambience = createAmbienceEngine();
  let focusAutoStarted = false;

  function saveAmbience() {
    try { storeSet(PREF.ambience, JSON.stringify(ambience.getState())); } catch (e) {}
  }

  function restoreAmbience() {
    let saved = null;
    try { saved = JSON.parse(storeGet(PREF.ambience) || 'null'); } catch (e) { saved = null; }
    // Only restore v3 saves (rain/wind/lofi/fire); older saves used retired
    // layer names (lamp crackle/room hum/café murmur) and are ignored so the
    // new defaults apply cleanly.
    if (!saved || typeof saved !== 'object' || saved.version !== 3) return;
    const vol = Math.max(0, Math.min(1, Number(saved.volume)));
    if (Number.isFinite(vol)) ambience.setVolume(vol);
    const mix = saved.mix && typeof saved.mix === 'object' ? saved.mix : null;
    if (saved.enabled && saved.preset && saved.preset !== 'custom' && saved.preset !== 'off'
        && AMBIENCE_PRESETS.some((p) => p.id === saved.preset)) {
      ambience.setPreset(saved.preset);
    } else if (mix) {
      for (const key of Object.keys(mix)) ambience.setLayer(key, Number(mix[key]) || 0);
    }
  }

  function syncAmbienceUi() {
    const st = ambience.getState();
    if (ambiencePresetsEl) {
      for (const btn of ambiencePresetsEl.querySelectorAll('button')) {
        const on = st.enabled ? btn.dataset.preset === st.preset : btn.dataset.preset === 'off';
        btn.classList.toggle('active', on);
      }
    }
    if (ambienceVolumeEl) ambienceVolumeEl.value = String(Math.round(st.volume * 100));
    if (ambienceLayersEl) {
      for (const key of Object.keys(st.mix)) {
        const input = ambienceLayersEl.querySelector('input[data-layer="' + key + '"]');
        if (input && document.activeElement !== input) input.value = String(Math.round(st.mix[key] * 100));
      }
    }
    if (ambienceFocusAutoEl) ambienceFocusAutoEl.checked = storeGet(PREF.focusAuto) !== '0';
  }

  function buildAmbienceUi() {
    if (ambiencePresetsEl) {
      ambiencePresetsEl.textContent = '';
      for (const p of AMBIENCE_PRESETS) {
        const b = makeBtn(p.name, 'extras-chip', p.name);
        b.dataset.preset = p.id;
        b.addEventListener('click', () => {
          const st = ambience.getState();
          if (p.id !== 'off' && st.enabled && st.preset === p.id) ambience.setPreset('off');
          else ambience.setPreset(p.id);
          focusAutoStarted = false;
          saveAmbience();
          syncAmbienceUi();
        });
        ambiencePresetsEl.appendChild(b);
      }
    }
    if (ambienceLayersEl) {
      ambienceLayersEl.textContent = '';
      for (const [key, label] of AMBIENCE_LAYERS) {
        const row = document.createElement('label');
        row.className = 'extras-slider-row';
        const span = document.createElement('span');
        span.textContent = label;
        const input = document.createElement('input');
        input.type = 'range';
        input.min = '0';
        input.max = '100';
        input.step = '1';
        input.dataset.layer = key;
        input.addEventListener('input', () => {
          ambience.setLayer(key, Number(input.value) / 100);
          focusAutoStarted = false;
          saveAmbience();
          if (ambiencePresetsEl) {
            for (const btn of ambiencePresetsEl.querySelectorAll('button')) btn.classList.remove('active');
          }
        });
        row.appendChild(span);
        row.appendChild(input);
        ambienceLayersEl.appendChild(row);
      }
    }
    if (ambienceVolumeEl) {
      ambienceVolumeEl.addEventListener('input', () => {
        ambience.setVolume(Number(ambienceVolumeEl.value) / 100);
        saveAmbience();
      });
    }
    if (ambienceFocusAutoEl) {
      ambienceFocusAutoEl.checked = storeGet(PREF.focusAuto) !== '0';
      ambienceFocusAutoEl.addEventListener('change', () => {
        storeSet(PREF.focusAuto, ambienceFocusAutoEl.checked ? '1' : '0');
      });
    }
  }

  function onStudyState(state) {
    if (!state || !state.focusMode) {
      if (focusAutoStarted) { ambience.setPreset('off'); focusAutoStarted = false; saveAmbience(); syncAmbienceUi(); }
      return;
    }
    const phase = state.phase || 'idle';
    const focusRunning = phase === 'focus' || phase === 'break' || phase === 'paused';
    const autoOn = storeGet(PREF.focusAuto) !== '0';
    if (phase === 'focus' && autoOn) {
      const st = ambience.getState();
      if (!st.enabled) {
        ambience.setPreset('rain');
        focusAutoStarted = true;
        saveAmbience();
        syncAmbienceUi();
      }
    } else if (!focusRunning && focusAutoStarted) {
      ambience.setPreset('off');
      focusAutoStarted = false;
      saveAmbience();
      syncAmbienceUi();
    }
  }

  // Browsers may keep the AudioContext suspended until a gesture; Electron is
  // configured to allow autoplay, but resuming on the first interaction is a
  // harmless belt-and-suspenders.
  const resumeAmbienceOnce = () => {
    if (ambience.getState().enabled) { ambience.setVolume(ambience.getState().volume); }
  };
  window.addEventListener('pointerdown', resumeAmbienceOnce, { once: true });
  window.addEventListener('keydown', resumeAmbienceOnce, { once: true });

  // =========================================================================
  // Cosmetic: Desk Drawer props, Mochi & Lumi roommates, Decorate chat, timestamps
  // =========================================================================
  const deskPrefs = {
    // Clean desktop by default (just Lily) - props/pets are opt-in here.
    deskProps: [],
    pets: { mochi: false, lumi: false },
  };

  // --- Decorate chat: theme presets + background/accent color wheels ---------
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  function relLuminance(rgb) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  let chatTheme = { ...DEFAULT_THEME };

  function applyChatTheme(theme) {
    const bg = hexToRgb(theme && theme.bg) || hexToRgb(DEFAULT_THEME.bg);
    const accent = hexToRgb(theme && theme.accent) || hexToRgb(DEFAULT_THEME.accent);
    const light = relLuminance(bg) > 0.42;
    const fg = light ? [22, 26, 36] : [232, 236, 245];
    const tint = light ? [0, 0, 0] : [255, 255, 255];
    const chatEl = document.getElementById('chat');
    if (chatEl) {
      chatEl.style.setProperty('--chat-bg', bg.join(', '));
      chatEl.style.setProperty('--chat-panel', bg.join(', '));
      chatEl.style.setProperty('--chat-accent', accent.join(', '));
      chatEl.style.setProperty('--chat-fg', fg.join(', '));
      chatEl.style.setProperty('--chat-tint', tint.join(', '));
    }
    if (themeBgEl) themeBgEl.value = rgbToHex(bg);
    if (themeAccentEl) themeAccentEl.value = rgbToHex(accent);
  }

  function syncThemeUi() {
    if (!themePresetsEl) return;
    for (const btn of themePresetsEl.querySelectorAll('button')) {
      const p = THEME_PRESETS.find((x) => x.id === btn.dataset.theme);
      const on = !!p && p.bg.toLowerCase() === String(chatTheme.bg).toLowerCase() && p.accent.toLowerCase() === String(chatTheme.accent).toLowerCase();
      btn.classList.toggle('active', on);
    }
  }

  function saveTheme(theme, note) {
    chatTheme = {
      bg: hexToRgb(theme && theme.bg) ? String(theme.bg).toLowerCase() : DEFAULT_THEME.bg,
      accent: hexToRgb(theme && theme.accent) ? String(theme.accent).toLowerCase() : DEFAULT_THEME.accent,
    };
    storeSet(PREF.chatTheme, JSON.stringify(chatTheme));
    applyChatTheme(chatTheme);
    syncThemeUi();
    if (note && themeStatusEl) {
      themeStatusEl.textContent = note;
      setTimeout(() => { if (themeStatusEl) themeStatusEl.textContent = ''; }, 1800);
    }
  }

  function loadTheme() {
    try {
      const saved = JSON.parse(storeGet(PREF.chatTheme) || 'null');
      if (saved && hexToRgb(saved.bg) && hexToRgb(saved.accent)) chatTheme = { bg: saved.bg, accent: saved.accent };
    } catch (e) { /* default theme */ }
    applyChatTheme(chatTheme);
  }

  function buildThemeUi() {
    if (themePresetsEl) {
      themePresetsEl.textContent = '';
      for (const p of THEME_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'extras-chip theme-chip';
        b.dataset.theme = p.id;
        b.title = p.name;
        const dot = document.createElement('span');
        dot.className = 'theme-dot';
        dot.style.background = p.bg;
        dot.style.borderColor = p.accent;
        b.appendChild(dot);
        b.appendChild(document.createTextNode(p.name));
        b.addEventListener('click', () => saveTheme({ bg: p.bg, accent: p.accent }, 'Theme: ' + p.name));
        themePresetsEl.appendChild(b);
      }
    }
    if (themeBgEl) themeBgEl.addEventListener('input', () => saveTheme({ bg: themeBgEl.value, accent: themeAccentEl ? themeAccentEl.value : chatTheme.accent }));
    if (themeAccentEl) themeAccentEl.addEventListener('input', () => saveTheme({ bg: themeBgEl ? themeBgEl.value : chatTheme.bg, accent: themeAccentEl.value }));
    if (themeResetBtn) themeResetBtn.addEventListener('click', () => saveTheme({ ...DEFAULT_THEME }, 'Back to default blue/black.'));
    syncThemeUi();
  }

  // --- Accessibility: chat text size (+ / - in the gear settings) -----------
  let chatTextSize = CHAT_TEXT_DEFAULT;

  function applyChatTextSize(px) {
    const v = Math.max(CHAT_TEXT_MIN, Math.min(CHAT_TEXT_MAX, Math.round(Number(px) || CHAT_TEXT_DEFAULT)));
    chatTextSize = v;
    const chatEl = document.getElementById('chat');
    if (chatEl) chatEl.style.setProperty('--chat-msg-size', v + 'px');
    if (chatTextSizeLabel) chatTextSizeLabel.textContent = v + ' px';
    if (chatTextMinusBtn) chatTextMinusBtn.disabled = v <= CHAT_TEXT_MIN;
    if (chatTextPlusBtn) chatTextPlusBtn.disabled = v >= CHAT_TEXT_MAX;
    return v;
  }

  function saveChatTextSize(px) {
    const v = applyChatTextSize(px);
    storeSet(PREF.chatTextSize, String(v));
  }

  function loadChatTextSize() {
    const saved = Number(storeGet(PREF.chatTextSize));
    applyChatTextSize(Number.isFinite(saved) && saved > 0 ? saved : CHAT_TEXT_DEFAULT);
  }

  function buildTextSizeUi() {
    loadChatTextSize();
    if (chatTextMinusBtn) chatTextMinusBtn.addEventListener('click', () => saveChatTextSize(chatTextSize - 1));
    if (chatTextPlusBtn) chatTextPlusBtn.addEventListener('click', () => saveChatTextSize(chatTextSize + 1));
    if (chatTextResetBtn) chatTextResetBtn.addEventListener('click', () => saveChatTextSize(CHAT_TEXT_DEFAULT));
  }

  function propInputs() {
    return deskPropsEl ? Array.from(deskPropsEl.querySelectorAll('input[data-prop]')) : [];
  }
  function petInputs() {
    return deskPetsEl ? Array.from(deskPetsEl.querySelectorAll('input[data-pet]')) : [];
  }

  function applyDeskPrefsToUi() {
    const props = new Set(Array.isArray(deskPrefs.deskProps) ? deskPrefs.deskProps : []);
    for (const input of propInputs()) input.checked = props.has(input.dataset.prop);
    for (const input of petInputs()) input.checked = !!(deskPrefs.pets && deskPrefs.pets[input.dataset.pet]);
  }

  function collectDeskPrefs() {
    return {
      deskProps: propInputs().filter((i) => i.checked).map((i) => i.dataset.prop),
      pets: Object.fromEntries(petInputs().map((i) => [i.dataset.pet, !!i.checked])),
    };
  }

  async function saveDeskPrefs() {
    const next = collectDeskPrefs();
    deskPrefs.deskProps = next.deskProps;
    deskPrefs.pets = next.pets;
    try {
      if (bridge && bridge.setExtrasPrefs) {
        await bridge.setExtrasPrefs(next);
      } else {
        storeSet(PREF.deskFallback, JSON.stringify(next));
      }
    } catch (e) {
      api.showStatus('Desk: ' + errText(e), { info: true, clearAfter: 3500 });
    }
  }

  for (const input of propInputs().concat(petInputs())) {
    input.addEventListener('change', saveDeskPrefs);
  }

  async function loadDeskPrefs() {
    let loaded = null;
    try {
      if (bridge && bridge.getExtrasPrefs) loaded = await bridge.getExtrasPrefs();
      else loaded = JSON.parse(storeGet(PREF.deskFallback) || 'null');
    } catch (e) { loaded = null; }
    if (loaded && typeof loaded === 'object') {
      if (Array.isArray(loaded.deskProps)) deskPrefs.deskProps = loaded.deskProps.slice();
      if (loaded.pets && typeof loaded.pets === 'object') deskPrefs.pets = { mochi: !!loaded.pets.mochi, lumi: !!loaded.pets.lumi };
    }
    applyDeskPrefsToUi();
  }

  if (timestampsToggleEl) {
    timestampsToggleEl.checked = api.isTimestampsOn();
    timestampsToggleEl.addEventListener('change', () => {
      if (api.onTimestampsChange) api.onTimestampsChange(timestampsToggleEl.checked);
    });
  }

  // =========================================================================
  // Study: Read with me (chunked TTS reader, 1.0x, clickable player bar,
  // rewind/forward 5 seconds, bookmark)
  // =========================================================================
  const reader = {
    doc: null,       // { name, kind, label, text, chunks: [] }
    index: 0,
    playing: false,
    runId: 0,
    sources: new Set(),
    waitTimer: null,
    finished: false,
    loaded: false,
    // timeline (seconds): actual durations are recorded as each chunk is
    // decoded; chunks not read yet are estimated from their text length.
    durations: new Map(),
    playStartedAt: 0,
    playDuration: 0,
    uiTimer: null,
    bookmarks: [],   // [{ t, chunkIndex, note }] saved with the document
    barDrag: null,   // { time } while the player bar is being dragged
  };
  const READER_RATE = 16; // chars per second (estimate before a chunk is heard)
  const READER_SKIP_SEC = 5;
  const READER_MAX_BOOKMARKS = 100;

  function chunkText(raw) {
    const clean = String(raw || '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) return [];
    const sentences = clean.replace(/\n+/g, ' ').match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [clean];
    const chunks = [];
    let cur = '';
    const push = () => { const t = cur.trim(); if (t) chunks.push(t); cur = ''; };
    for (const rawS of sentences) {
      const s = String(rawS).trim();
      if (!s) continue;
      if (cur && cur.length + 1 + s.length > READER_CHUNK_CHARS) push();
      if (s.length <= READER_CHUNK_CHARS) {
        cur = cur ? cur + ' ' + s : s;
        if (cur.length >= READER_CHUNK_CHARS) push();
        continue;
      }
      push();
      for (const word of s.split(/\s+/)) {
        if (!word) continue;
        if (cur && cur.length + 1 + word.length > READER_CHUNK_CHARS) push();
        cur = cur ? cur + ' ' + word : word;
        if (cur.length >= READER_CHUNK_CHARS) push();
      }
      push();
    }
    push();
    return chunks;
  }

  function setReaderStatus(text) {
    if (readerStatusEl) readerStatusEl.textContent = String(text || '');
  }

  function chunkDuration(i) {
    if (!reader.doc) return 0;
    const known = reader.durations.get(i);
    if (Number.isFinite(known) && known > 0) return known;
    return Math.max(1.2, String(reader.doc.chunks[i] || '').length / READER_RATE);
  }

  // Cumulative start time for every chunk + total estimated duration.
  function readerTimeline() {
    const starts = [];
    let total = 0;
    const n = reader.doc ? reader.doc.chunks.length : 0;
    for (let i = 0; i < n; i++) {
      starts.push(total);
      total += chunkDuration(i);
    }
    return { starts, total: Math.max(total, 0.001) };
  }

  function chunkAtTime(t) {
    const { starts, total } = readerTimeline();
    const clamped = Math.max(0, Math.min(total - 0.001, t));
    let idx = 0;
    for (let i = 0; i < starts.length; i++) {
      if (starts[i] <= clamped) idx = i; else break;
    }
    return idx;
  }

  // Current position in "audio time" (seconds) for the player bar.
  function currentReaderTime() {
    if (!reader.doc || !reader.doc.chunks.length) return 0;
    const { starts, total } = readerTimeline();
    const i = Math.max(0, Math.min(reader.doc.chunks.length - 1, reader.index));
    let t = starts[i] || 0;
    if (reader.playing) {
      const ctx = api.getAudioContext ? api.getAudioContext() : null;
      if (ctx) {
        const elapsed = Math.max(0, ctx.currentTime - reader.playStartedAt);
        t += Math.min(reader.playDuration || chunkDuration(i), elapsed);
      }
    } else if (reader.finished) {
      t = total;
    }
    return Math.max(0, Math.min(total, t));
  }

  function fmtReaderTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function showReaderBarAt(t) {
    const hasDoc = !!(reader.doc && reader.doc.chunks && reader.doc.chunks.length);
    const { total } = hasDoc ? readerTimeline() : { total: 1 };
    const cur = hasDoc ? Math.max(0, Math.min(total, t)) : 0;
    const pct = hasDoc ? Math.max(0, Math.min(100, (cur / total) * 100)) : 0;
    if (readerBarFillEl) readerBarFillEl.style.width = pct + '%';
    if (readerBarKnobEl) readerBarKnobEl.style.left = pct + '%';
    if (readerTimeEl) readerTimeEl.textContent = hasDoc ? fmtReaderTime(cur) + ' / ' + fmtReaderTime(total) : '0:00 / 0:00';
    if (readerBarEl) {
      readerBarEl.setAttribute('aria-valuemin', '0');
      if (hasDoc) {
        readerBarEl.setAttribute('aria-valuemax', String(Math.round(total)));
        readerBarEl.setAttribute('aria-valuenow', String(Math.round(cur)));
        readerBarEl.setAttribute('aria-valuetext', fmtReaderTime(cur) + ' of ' + fmtReaderTime(total));
      }
    }
  }

  function updateReaderProgressUi() {
    const hasDoc = !!(reader.doc && reader.doc.chunks && reader.doc.chunks.length);
    if (readerProgressEl) {
      readerProgressEl.textContent = hasDoc ? (reader.index + 1) + ' / ' + reader.doc.chunks.length : '0 / 0';
    }
    // While dragging the knob, keep showing the drag preview position.
    showReaderBarAt(reader.barDrag ? reader.barDrag.time : (hasDoc ? currentReaderTime() : 0));
  }

  function startReaderUiTimer() {
    stopReaderUiTimer();
    reader.uiTimer = setInterval(updateReaderProgressUi, 250);
  }

  function stopReaderUiTimer() {
    if (reader.uiTimer) { clearInterval(reader.uiTimer); reader.uiTimer = null; }
  }

  function updateReaderUi() {
    const hasDoc = !!(reader.doc && reader.doc.chunks && reader.doc.chunks.length);
    if (readerDocNameEl) readerDocNameEl.textContent = hasDoc ? reader.doc.name : 'nothing loaded';
    if (readerPlayBtn) {
      readerPlayBtn.textContent = reader.playing ? '⏸' : '▶';
      readerPlayBtn.classList.toggle('playing', reader.playing);
      readerPlayBtn.title = reader.playing ? 'Pause' : 'Play';
    }
    for (const btn of [readerPrevBtn, readerPlayBtn, readerNextBtn, readerChatBtn, readerBookmarksBtn]) {
      if (btn) btn.disabled = !hasDoc;
    }
    if (readerBmAddBtn) readerBmAddBtn.disabled = !hasDoc;
    if (readerClearBtn) readerClearBtn.disabled = !hasDoc && !reader.loaded;
    if (readerTextEl) {
      if (hasDoc) readerTextEl.textContent = reader.doc.chunks[reader.index];
      else readerTextEl.textContent = 'Pick a PDF, text or article and Lily will read it aloud a chunk at a time. Drag or click the bar to jump anywhere, ⏪ / ⏩ to skip 5 seconds. Your place is bookmarked automatically — add your own timestamped notes under Bookmarks.';
    }
    updateReaderProgressUi();
  }

  function stopReaderAudio() {
    reader.runId += 1;
    stopReaderUiTimer();
    if (reader.waitTimer) { clearTimeout(reader.waitTimer); reader.waitTimer = null; }
    for (const source of reader.sources) {
      try { source.onended = null; source.stop(); } catch (e) {}
      try { source.disconnect(); } catch (e) {}
    }
    reader.sources.clear();
    if (api.setReaderSpeaking) api.setReaderSpeaking(false);
  }

  function pauseReader() {
    const wasPlaying = reader.playing;
    reader.playing = false;
    stopReaderAudio();
    updateReaderUi();
    return wasPlaying;
  }

  // Pause when anything else takes over the speakers (a chat reply, a voice
  // preview, sending a message) — chat.js calls this hook from stopSpeaking().
  if (api.addStopHook) {
    api.addStopHook(() => {
      if (reader.playing || reader.sources.size) {
        reader.playing = false;
        stopReaderAudio();
        updateReaderUi();
      }
    });
  }

  function saveBookmark() {
    if (!reader.doc || !reader.doc.chunks.length) return;
    apiPost('/api/reading', { chunkIndex: reader.index }).catch(() => {});
  }

  function setReaderChunk(i, opts = {}) {
    if (!reader.doc || !reader.doc.chunks.length) return;
    const next = Math.max(0, Math.min(reader.doc.chunks.length - 1, Number(i) || 0));
    const changed = next !== reader.index;
    reader.index = next;
    if (changed) reader.finished = false;
    updateReaderUi();
    if (opts.save !== false && changed) saveBookmark();
  }

  async function startReader() {
    if (!reader.doc || !reader.doc.chunks.length) return;
    const engineId = api.getEngineId ? api.getEngineId() : 'pockettts';
    if (!engineId || engineId === 'off') {
      setReaderStatus('Voice engine is Off - pick PocketTTS or Chatterbox in the gear settings to use Read with me.');
      return;
    }
    const voiceId = api.getVoiceId ? api.getVoiceId() : '';
    if (!voiceId) { setReaderStatus('Pick a voice first (click + beside the voice list to add one).'); return; }
    const ctx = api.getAudioContext ? api.getAudioContext() : null;
    if (!ctx) { setReaderStatus('This system cannot play audio.'); return; }
    // Chat playback yields to the reader (this also pauses any other reader run).
    if (api.stopSpeaking) api.stopSpeaking();
    stopReaderAudio();
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch (e) {}
    const runId = reader.runId;
    const engineInfo = api.getEngineInfo ? api.getEngineInfo() : null;
    reader.playing = true;
    reader.finished = false;
    updateReaderUi();
    if (engineId !== 'pockettts') {
      setReaderStatus('Generating with ' + ((engineInfo && engineInfo.name) || engineId) + ' - the first chunk can take a moment.');
    } else {
      setReaderStatus('');
    }

    let i = reader.index;
    let nextStart = 0;
    let speakingStarted = false;
    let pending = api.requestSpeechChunk(reader.doc.chunks[i], voiceId, engineId);
    pending.catch(() => {});
    try {
      while (runId === reader.runId && i < reader.doc.chunks.length) {
        let blob;
        try { blob = await pending; } catch (e) {
          if (runId === reader.runId) {
            reader.playing = false; stopReaderAudio(); updateReaderUi();
            setReaderStatus('Read with me: ' + errText(e));
          }
          return;
        }
        if (runId !== reader.runId) return;
        if (i + 1 < reader.doc.chunks.length) {
          const p = api.requestSpeechChunk(reader.doc.chunks[i + 1], voiceId, engineId);
          p.catch(() => {});
          pending = p;
        }
        let buffer;
        try { buffer = await api.decodeSpeechBlob(ctx, blob); } catch (e) {
          if (runId === reader.runId) {
            reader.playing = false; stopReaderAudio(); updateReaderUi();
            setReaderStatus('Could not decode that audio chunk.');
          }
          return;
        }
        if (runId !== reader.runId) return;
        if (!buffer || !buffer.duration) { i += 1; continue; }
        // Remember the real duration so the player bar becomes accurate.
        reader.durations.set(i, buffer.duration);
        const now = ctx.currentTime;
        const startAt = nextStart > now + 0.02 ? nextStart : now + 0.03;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => { reader.sources.delete(source); try { source.disconnect(); } catch (e) {} };
        reader.sources.add(source);
        source.start(startAt);
        nextStart = startAt + buffer.duration;
        reader.playStartedAt = startAt;
        reader.playDuration = buffer.duration;
        if (!speakingStarted) {
          speakingStarted = true;
          if (api.setReaderSpeaking) api.setReaderSpeaking(true);
          setReaderStatus('');
          startReaderUiTimer();
        }
        // The chunk on screen / in the bookmark is the one now sounding.
        if (i !== reader.index) { reader.index = i; saveBookmark(); }
        updateReaderUi();
        const waitMs = Math.max(0, (nextStart - ctx.currentTime) * 1000);
        await new Promise((resolve) => {
          reader.waitTimer = setTimeout(() => { reader.waitTimer = null; resolve(); }, waitMs + 40);
        });
        if (runId !== reader.runId) return;
        i += 1;
        if (i < reader.doc.chunks.length) {
          reader.index = i;
          reader.playStartedAt = ctx.currentTime;
          reader.playDuration = 0;
          saveBookmark();
          updateReaderUi();
        }
      }
      if (runId === reader.runId) {
        reader.playing = false;
        reader.finished = true;
        stopReaderUiTimer();
        if (api.setReaderSpeaking) api.setReaderSpeaking(false);
        updateReaderUi();
        setReaderStatus('Finished. Click the bar or ⏪ to hear any part again, or "Chat about this".');
      }
    } catch (e) {
      if (runId === reader.runId) {
        reader.playing = false; stopReaderAudio(); updateReaderUi();
        setReaderStatus('Read with me: ' + errText(e));
      }
    }
  }

  function toggleReaderPlay() {
    if (!reader.doc || !reader.doc.chunks.length) return;
    if (reader.playing) { pauseReader(); return; }
    startReader();
  }

  // Jump to a position in "audio time" (seconds). Keeps playing if it was
  // playing; after the document finished, seeking (bar click / 5-second skip)
  // starts reading again from that spot so any part can be re-read.
  function seekReaderToTime(t, options = {}) {
    if (!reader.doc || !reader.doc.chunks.length) return;
    const { total } = readerTimeline();
    const target = Math.max(0, Math.min(Math.max(0, total - 0.05), t));
    const idx = chunkAtTime(target);
    const wasPlaying = reader.playing;
    const wasFinished = reader.finished;
    pauseReader();
    reader.finished = false;
    setReaderChunk(idx, { save: true });
    if (wasPlaying || (options.playIfFinished && wasFinished)) startReader();
  }

  function skipReader(deltaSec) {
    if (!reader.doc || !reader.doc.chunks.length) return;
    seekReaderToTime(currentReaderTime() + deltaSec, { playIfFinished: true });
  }

  function readerTimeFromPointer(e) {
    if (!readerBarEl) return 0;
    const rect = readerBarEl.getBoundingClientRect();
    if (!rect.width) return 0;
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return frac * readerTimeline().total;
  }

  // --- Bookmarks: explicit timestamped notes on the current document --------
  function renderReaderBookmarks() {
    if (!readerBmListEl) return;
    readerBmListEl.textContent = '';
    const hasDoc = !!(reader.doc && reader.doc.chunks && reader.doc.chunks.length);
    if (!hasDoc) {
      const empty = document.createElement('div');
      empty.className = 'extras-note';
      empty.textContent = 'Load a document first, then drop bookmarks with notes at any timestamp.';
      readerBmListEl.appendChild(empty);
      return;
    }
    if (!reader.bookmarks.length) {
      const empty = document.createElement('div');
      empty.className = 'extras-note';
      empty.textContent = 'No bookmarks yet — pause (or play) where you want to remember, type a note if you like, then press “Bookmark here”.';
      readerBmListEl.appendChild(empty);
      return;
    }
    reader.bookmarks.forEach((bm, i) => {
      const row = document.createElement('div');
      row.className = 'reader-bm-item';
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'reader-bm-jump';
      jump.title = 'Jump to this bookmark';
      jump.textContent = fmtReaderTime(bm.t) + (bm.note ? ' · ' + bm.note : '');
      jump.addEventListener('click', () => jumpToReaderBookmark(bm));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'reader-bm-del';
      del.title = 'Delete this bookmark';
      del.setAttribute('aria-label', 'Delete bookmark');
      del.textContent = '✕';
      del.addEventListener('click', () => deleteReaderBookmark(i));
      row.appendChild(jump);
      row.appendChild(del);
      readerBmListEl.appendChild(row);
    });
  }

  function setReaderBookmarkPanel(open) {
    if (!readerBookmarksEl) return;
    readerBookmarksEl.classList.toggle('hidden', !open);
    if (readerBookmarksBtn) readerBookmarksBtn.classList.toggle('open', !!open);
    if (open) renderReaderBookmarks();
  }

  function applyReaderBookmarksFrom(reading) {
    reader.bookmarks = (reading && Array.isArray(reading.bookmarks)) ? reading.bookmarks.slice(0, READER_MAX_BOOKMARKS) : reader.bookmarks.slice();
    renderReaderBookmarks();
  }

  async function addReaderBookmark() {
    if (!reader.doc || !reader.doc.chunks.length) return;
    const { total } = readerTimeline();
    const t = Math.max(0, Math.min(Math.max(0, total - 0.05), currentReaderTime()));
    const note = readerBmNoteEl ? readerBmNoteEl.value.trim() : '';
    try {
      const r = await apiPost('/api/reading', { bookmark: { t: Math.round(t * 10) / 10, chunkIndex: reader.index, note } });
      if (r && r.reading) applyReaderBookmarksFrom(r.reading);
      if (readerBmNoteEl) readerBmNoteEl.value = '';
      setReaderStatus('Bookmark saved at ' + fmtReaderTime(t) + '.');
    } catch (e) {
      setReaderStatus('Could not save bookmark: ' + errText(e));
    }
  }

  async function deleteReaderBookmark(index) {
    try {
      const r = await apiPost('/api/reading', { deleteBookmark: index });
      applyReaderBookmarksFrom(r && r.reading ? r.reading : { bookmarks: reader.bookmarks.filter((_, i) => i !== index) });
      setReaderStatus('Bookmark removed.');
    } catch (e) {
      setReaderStatus('Could not remove bookmark: ' + errText(e));
    }
  }

  function jumpToReaderBookmark(bm) {
    if (!reader.doc || !reader.doc.chunks.length || !bm) return;
    const { total } = readerTimeline();
    const t = Math.max(0, Math.min(Math.max(0, total - 0.05), Number(bm.t) || 0));
    const wasPlaying = reader.playing;
    const wasFinished = reader.finished;
    pauseReader();
    reader.finished = false;
    setReaderChunk(chunkAtTime(t), { save: true });
    if (wasPlaying || wasFinished) startReader();
    setReaderStatus('Jumped to ' + fmtReaderTime(t) + (bm.note ? ' — ' + bm.note : '') + '.');
  }

  async function loadReadingDocFromServer() {
    try {
      const r = await apiGet('/api/reading');
      const rd = r && r.reading ? r.reading : null;
      if (rd && rd.text) {
        const chunks = chunkText(rd.text);
        if (chunks.length) {
          reader.doc = { name: rd.name || 'Untitled', kind: 'text', label: 'document', text: rd.text, chunks };
          reader.durations = new Map();
          reader.index = Math.max(0, Math.min(chunks.length - 1, Number(rd.chunkIndex) || 0));
          reader.loaded = true;
          reader.bookmarks = Array.isArray(rd.bookmarks) ? rd.bookmarks.slice(0, READER_MAX_BOOKMARKS) : [];
          if (Number(rd.chunkCount) !== chunks.length) {
            apiPost('/api/reading', { name: rd.name || 'Untitled', text: rd.text, chunkCount: chunks.length, chunkIndex: reader.index, bookmarks: reader.bookmarks }).catch(() => {});
          }
          setReaderStatus('Bookmarked at chunk ' + (reader.index + 1) + ' of ' + chunks.length + '.');
        }
      }
    } catch (e) { /* backend offline: reader starts empty */ }
    renderReaderBookmarks();
    updateReaderUi();
  }

  async function openReaderFile(file) {
    if (!file) return;
    pauseReader();
    setReaderStatus('Reading ' + file.name + '…');
    let att = null;
    try {
      if (bridge && bridge.extractAttachment) {
        const data = new Uint8Array(await file.arrayBuffer());
        const result = await bridge.extractAttachment({ name: String(file.name || 'file'), type: String(file.type || ''), data });
        if (!result || !result.ok || !result.attachment) {
          setReaderStatus('Could not read “' + file.name + '”: ' + ((result && result.error) || 'unsupported file'));
          return;
        }
        att = result.attachment;
      } else if (/^text\//.test(file.type || '') || /\.(txt|md|markdown|html?|csv|json)$/i.test(file.name || '')) {
        att = { name: file.name, kind: 'text', label: 'text', text: await file.text() };
      } else {
        setReaderStatus('Reading files needs the desktop app.');
        return;
      }
    } catch (e) {
      setReaderStatus('Could not read “' + file.name + '”: ' + errText(e));
      return;
    }
    if (!att || att.kind === 'image' || typeof att.text !== 'string' || !att.text.trim()) {
      setReaderStatus('Pick a PDF, text or article - images cannot be read aloud.');
      return;
    }
    let text = att.text;
    if (text.length > MAX_READ_CHARS) text = text.slice(0, MAX_READ_CHARS);
    const chunks = chunkText(text);
    if (!chunks.length) { setReaderStatus('That document had no readable text.'); return; }
    reader.doc = { name: String(att.name || file.name || 'Untitled'), kind: String(att.kind || 'text'), label: String(att.label || 'document'), text, chunks };
    reader.durations = new Map();
    reader.index = 0;
    reader.loaded = true;
    reader.finished = false;
    reader.bookmarks = [];
    renderReaderBookmarks();
    updateReaderUi();
    try {
      await apiPost('/api/reading', { name: reader.doc.name, text, chunkCount: chunks.length, chunkIndex: 0 });
    } catch (e) { /* bookmark just won't persist this time */ }
    setReaderStatus('Loaded ' + chunks.length + ' chunk' + (chunks.length === 1 ? '' : 's') + ' - press ▶ to have Lily read it.');
  }

  function clearReader() {
    pauseReader();
    stopReaderUiTimer();
    reader.doc = null;
    reader.index = 0;
    reader.loaded = false;
    reader.finished = false;
    reader.durations = new Map();
    reader.bookmarks = [];
    renderReaderBookmarks();
    updateReaderUi();
    setReaderStatus('');
    apiPost('/api/reading', { clear: true }).catch(() => {});
  }

  function readerChatAbout() {
    if (!reader.doc || !reader.doc.chunks.length) return;
    pauseReader();
    const excerpt = reader.doc.chunks.slice(reader.index, reader.index + 8).join('\n\n').slice(0, 6000);
    const attachment = {
      name: reader.doc.name,
      kind: reader.doc.kind || 'text',
      label: reader.doc.label || 'document',
      text: excerpt,
      chars: excerpt.length,
      truncated: true,
    };
    setPanelOpen(false);
    if (api.sendMessage) {
      api.sendMessage('I\'m reading "' + reader.doc.name + '". Let\'s talk about what I just read:', { attachments: [attachment] });
    }
  }

  if (readerPickBtn && readerFileInput) {
    readerPickBtn.addEventListener('click', () => readerFileInput.click());
    readerFileInput.addEventListener('change', () => {
      const file = (readerFileInput.files || [])[0];
      readerFileInput.value = '';
      if (file) openReaderFile(file);
    });
  }
  if (readerPlayBtn) readerPlayBtn.addEventListener('click', toggleReaderPlay);
  if (readerPrevBtn) readerPrevBtn.addEventListener('click', () => skipReader(-READER_SKIP_SEC));
  if (readerNextBtn) readerNextBtn.addEventListener('click', () => skipReader(READER_SKIP_SEC));
  if (readerChatBtn) readerChatBtn.addEventListener('click', readerChatAbout);
  if (readerClearBtn) readerClearBtn.addEventListener('click', clearReader);
  if (readerBookmarksBtn) {
    readerBookmarksBtn.addEventListener('click', () => {
      if (!reader.bookmarks || !reader.bookmarks.length) renderReaderBookmarks();
      setReaderBookmarkPanel(readerBookmarksEl ? readerBookmarksEl.classList.contains('hidden') : false);
    });
  }
  if (readerBmAddBtn) readerBmAddBtn.addEventListener('click', addReaderBookmark);
  if (readerBmNoteEl) {
    readerBmNoteEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addReaderBookmark(); }
    });
  }
  if (readerBarEl) {
    // Player bar: click anywhere OR grab the knob and drag it back/forward
    // (pointer events cover mouse, touch and pen). Releasing commits the seek.
    const endBarDrag = (commit) => {
      if (!reader.barDrag) return;
      const t = reader.barDrag.time;
      reader.barDrag = null;
      readerBarEl.classList.remove('dragging');
      if (commit) seekReaderToTime(t, { playIfFinished: true });
      else updateReaderUi();
    };
    readerBarEl.addEventListener('pointerdown', (e) => {
      if (!reader.doc || !reader.doc.chunks.length) return;
      e.preventDefault();
      try { readerBarEl.setPointerCapture(e.pointerId); } catch (err) {}
      reader.barDrag = { time: readerTimeFromPointer(e) };
      readerBarEl.classList.add('dragging');
      showReaderBarAt(reader.barDrag.time);
    });
    readerBarEl.addEventListener('pointermove', (e) => {
      if (!reader.barDrag) return;
      reader.barDrag.time = readerTimeFromPointer(e);
      showReaderBarAt(reader.barDrag.time);
    });
    readerBarEl.addEventListener('pointerup', () => endBarDrag(true));
    readerBarEl.addEventListener('pointercancel', () => endBarDrag(false));
    readerBarEl.addEventListener('lostpointercapture', () => { if (reader.barDrag) endBarDrag(true); });
    readerBarEl.addEventListener('keydown', (e) => {
      if (!reader.doc || !reader.doc.chunks.length) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); skipReader(-READER_SKIP_SEC); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); skipReader(READER_SKIP_SEC); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleReaderPlay(); }
    });
  }

  // =========================================================================
  // Doodles: sketchbook + composer sticker picker
  // =========================================================================
  let sketchDoodles = [];
  let lastSketchId = '';

  function closeDoodlePicker() {
    if (doodlePickerEl) doodlePickerEl.classList.add('hidden');
    if (chatDoodleBtn) {
      chatDoodleBtn.classList.remove('open');
      chatDoodleBtn.setAttribute('aria-expanded', 'false');
    }
  }

  async function pinStickerNote(text) {
    try {
      const notes = [text].concat(notesState.clipboard).slice(0, 100);
      await apiPost('/api/clipboard', { notes });
      await refreshNotes();
      api.showStatus('Sticky note pinned.', { info: true, clearAfter: 2200 });
      return true;
    } catch (e) {
      api.showStatus('Could not pin note: ' + errText(e), { info: true, clearAfter: 4000 });
      return false;
    }
  }

  // 2-in-1 composer popup (the ★ button beside +): doodle stickers OR a quick
  // sticky note, so we don't spend two buttons of space in the input row.
  function openDoodlePicker() {
    if (!doodlePickerEl) return;
    setPanelOpen(false);
    if (api.closeSettings) api.closeSettings();
    doodlePickerEl.classList.toggle('hidden');
    const open = !doodlePickerEl.classList.contains('hidden');
    if (chatDoodleBtn) {
      chatDoodleBtn.classList.toggle('open', open);
      chatDoodleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (!open) return;
    doodlePickerEl.textContent = '';

    const tabs = document.createElement('div');
    tabs.className = 'sticker-tabs';
    const tabDoodle = makeBtn('Doodle', 'sticker-tab active', 'Send a doodle sticker');
    const tabNote = makeBtn('Sticky note', 'sticker-tab', 'Pin a sticky note above the chat');
    tabs.appendChild(tabDoodle);
    tabs.appendChild(tabNote);

    const grid = document.createElement('div');
    grid.className = 'doodle-grid';
    for (const [id, label] of DOODLES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'doodle-pick';
      b.title = 'Send ' + label;
      b.setAttribute('aria-label', 'Send doodle: ' + label);
      const svg = createDoodleSvg(id, { size: 26, title: label });
      if (svg) b.appendChild(svg);
      b.addEventListener('click', () => {
        closeDoodlePicker();
        if (api.sendMessage) api.sendMessage('[doodle:' + id + ']');
      });
      grid.appendChild(b);
    }

    const notePane = document.createElement('div');
    notePane.className = 'sticker-note hidden';
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.maxLength = 200;
    noteInput.placeholder = 'Write a sticky note…';
    noteInput.setAttribute('aria-label', 'Sticky note text');
    const noteAdd = makeBtn('Pin note', 'extras-btn', 'Pin this note above the chat');
    const noteHint = document.createElement('div');
    noteHint.className = 'extras-note';
    noteHint.textContent = 'Pins a note on the sticky-notes layer above the chat (same as the Notes tab).';
    notePane.appendChild(noteInput);
    notePane.appendChild(noteAdd);
    notePane.appendChild(noteHint);
    const addNote = async () => {
      const text = noteInput.value.trim();
      if (!text) { noteInput.focus(); return; }
      if (await pinStickerNote(text)) { noteInput.value = ''; closeDoodlePicker(); }
    };
    noteAdd.addEventListener('click', addNote);
    noteInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } });

    const showMode = (mode) => {
      const isNote = mode === 'note';
      tabDoodle.classList.toggle('active', !isNote);
      tabNote.classList.toggle('active', isNote);
      grid.classList.toggle('hidden', isNote);
      notePane.classList.toggle('hidden', !isNote);
      if (isNote) setTimeout(() => { try { noteInput.focus(); } catch (e) {} }, 0);
    };
    tabDoodle.addEventListener('click', () => showMode('doodle'));
    tabNote.addEventListener('click', () => showMode('note'));

    doodlePickerEl.appendChild(tabs);
    doodlePickerEl.appendChild(grid);
    doodlePickerEl.appendChild(notePane);
    showMode('doodle');
  }

  if (chatDoodleBtn) {
    chatDoodleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (doodlePickerEl && !doodlePickerEl.classList.contains('hidden')) closeDoodlePicker();
      else openDoodlePicker();
    });
  }
  if (sketchbookPickerBtn) {
    sketchbookPickerBtn.addEventListener('click', () => {
      setPanelOpen(false);
      openDoodlePicker();
    });
  }
  if (lilyDoodlesToggleEl) {
    // Opt-in: OFF by default so Lily's replies stay plain text unless asked.
    lilyDoodlesToggleEl.checked = storeGet(PREF.lilyDoodles) === '1';
    lilyDoodlesToggleEl.addEventListener('change', () => {
      storeSet(PREF.lilyDoodles, lilyDoodlesToggleEl.checked ? '1' : '0');
      api.showStatus(
        lilyDoodlesToggleEl.checked
          ? 'Lily can send doodles in her replies now.'
          : 'Lily will keep her replies to plain text.',
        { info: true, clearAfter: 2800 }
      );
    });
  }

  function shortDate(ts) {
    const d = ts ? new Date(ts) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    return mon + ' ' + d.getDate();
  }

  function renderSketchbook() {
    if (!sketchbookListEl) return;
    sketchbookListEl.textContent = '';
    if (!sketchDoodles.length) {
      const empty = document.createElement('div');
      empty.className = 'sketchbook-empty';
      empty.textContent = 'Nothing doodled yet - press "New doodle" or send one from the picker.';
      sketchbookListEl.appendChild(empty);
      return;
    }
    const recent = sketchDoodles.slice(-24).reverse();
    for (const item of recent) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sketch-item';
      b.title = 'Send this doodle' + (item.caption ? ' - ' + item.caption : '');
      const svg = createDoodleSvg(item.id, { size: 34, title: doodleLabel(item.id) });
      if (svg) b.appendChild(svg);
      if (item.caption) {
        const cap = document.createElement('span');
        cap.className = 'sketch-caption';
        cap.textContent = item.caption;
        b.appendChild(cap);
      }
      const date = document.createElement('span');
      date.className = 'sketch-date';
      date.textContent = shortDate(item.ts);
      b.appendChild(date);
      b.addEventListener('click', () => {
        if (api.sendMessage) api.sendMessage('[doodle:' + item.id + ']');
        setPanelOpen(false);
      });
      sketchbookListEl.appendChild(b);
    }
  }

  async function refreshSketchbook() {
    try {
      const r = await apiGet('/api/sketchbook');
      sketchDoodles = Array.isArray(r.doodles) ? r.doodles : [];
    } catch (e) { /* keep what we have */ }
    renderSketchbook();
  }

  async function newSketchbookDoodle() {
    let id = pickOne(DOODLE_IDS);
    for (let i = 0; i < 5 && id === lastSketchId; i++) id = pickOne(DOODLE_IDS);
    lastSketchId = id;
    const caption = pickOne(DOODLE_CAPTIONS[id] || ['a little doodle']);
    try {
      const r = await apiPost('/api/sketchbook', { id, caption });
      sketchDoodles = Array.isArray(r.doodles) ? r.doodles : sketchDoodles.concat([r.item]);
      renderSketchbook();
      api.showStatus('Lily doodled something: ' + caption, { info: true, clearAfter: 3000 });
    } catch (e) {
      api.showStatus('Sketchbook: ' + errText(e), { info: true, clearAfter: 4000 });
    }
  }

  if (sketchbookNewBtn) sketchbookNewBtn.addEventListener('click', newSketchbookDoodle);

  // =========================================================================
  // Keepsakes: Question Jar + Reply to her diary + Our Year
  // =========================================================================
  const keeps = { today: null, jar: [], diary: [] };
  const diaryDrafts = new Map();

  function renderJar() {
    const today = keeps.today || { question: '…', answer: '' };
    if (jarQuestionEl) jarQuestionEl.textContent = today.question || '…';
    if (jarAnswerEl && document.activeElement !== jarAnswerEl) jarAnswerEl.value = today.answer || '';
    if (jarHistoryEl) {
      jarHistoryEl.textContent = '';
      const older = keeps.jar.filter((j) => j && j.answer && (!keeps.today || j.date !== keeps.today.date)).slice(0, 16);
      for (const j of older) {
        const row = document.createElement('div');
        row.className = 'jar-history-item';
        const b = document.createElement('b');
        b.textContent = j.date + ' · ';
        row.appendChild(b);
        row.appendChild(document.createTextNode(j.question + ' — ' + j.answer));
        jarHistoryEl.appendChild(row);
      }
    }
  }

  function renderDiaryList() {
    if (!diaryListEl) return;
    diaryListEl.textContent = '';
    if (!keeps.diary.length) {
      const empty = document.createElement('div');
      empty.className = 'extras-note';
      empty.textContent = 'No diary entries yet - she writes one line on days you talk.';
      diaryListEl.appendChild(empty);
      return;
    }
    for (const entry of keeps.diary.slice(0, 12)) {
      const box = document.createElement('div');
      box.className = 'diary-entry';
      const date = document.createElement('div');
      date.className = 'diary-date';
      date.textContent = entry.date;
      const line = document.createElement('div');
      line.className = 'diary-line';
      line.textContent = entry.text;
      const row = document.createElement('div');
      row.className = 'diary-reply-row';
      const ta = document.createElement('textarea');
      ta.rows = 1;
      ta.maxLength = 1500;
      ta.placeholder = 'write back in the margin…';
      ta.value = diaryDrafts.has(entry.date) ? diaryDrafts.get(entry.date) : (entry.reply || '');
      ta.addEventListener('input', () => diaryDrafts.set(entry.date, ta.value));
      const save = makeBtn('Save', 'extras-btn', 'Save your reply for this day');
      save.addEventListener('click', async () => {
        const text = ta.value.trim();
        if (!text) { api.showStatus('Write a reply first.', { info: true, clearAfter: 2500 }); return; }
        try {
          const r = await apiPost('/api/keepsakes/diary-reply', { date: entry.date, text });
          entry.reply = (r.reply && r.reply.text) || text;
          diaryDrafts.delete(entry.date);
          save.textContent = 'Saved ✓';
          setTimeout(() => { save.textContent = 'Save'; }, 1600);
        } catch (e) {
          api.showStatus('Diary reply: ' + errText(e), { info: true, clearAfter: 4000 });
        }
      });
      row.appendChild(ta);
      row.appendChild(save);
      box.appendChild(date);
      box.appendChild(line);
      box.appendChild(row);
      diaryListEl.appendChild(box);
    }
  }

  async function refreshKeepsakes() {
    try {
      const r = await apiGet('/api/keepsakes');
      keeps.today = r.today || null;
      keeps.jar = Array.isArray(r.jar) ? r.jar : [];
      keeps.diary = Array.isArray(r.diary) ? r.diary : [];
      renderJar();
      renderDiaryList();
    } catch (e) { /* backend offline: leave the panel as-is */ }
  }

  if (jarSaveBtn) {
    jarSaveBtn.addEventListener('click', async () => {
      if (!jarAnswerEl) return;
      const answer = jarAnswerEl.value.trim();
      if (!answer) { if (jarStatusEl) jarStatusEl.textContent = 'write a little something first'; return; }
      try {
        const r = await apiPost('/api/keepsakes/jar', { answer });
        keeps.today = r.today || keeps.today;
        keeps.jar = [keeps.today].concat(keeps.jar.filter((j) => !keeps.today || j.date !== keeps.today.date));
        renderJar();
        if (jarStatusEl) jarStatusEl.textContent = 'Saved ✓';
        setTimeout(() => { if (jarStatusEl) jarStatusEl.textContent = ''; }, 2000);
      } catch (e) {
        if (jarStatusEl) jarStatusEl.textContent = errText(e);
      }
    });
  }

  if (yearBtn) {
    yearBtn.addEventListener('click', async () => {
      if (!bridge || !bridge.makeYearKeepsake) {
        if (yearStatusEl) yearStatusEl.textContent = 'Our Year is only available in the desktop app.';
        return;
      }
      if (yearStatusEl) yearStatusEl.textContent = 'Making your keepsake…';
      try {
        const r = await bridge.makeYearKeepsake();
        if (yearStatusEl) {
          yearStatusEl.textContent = (r && r.ok)
            ? 'Made ' + (r.name || 'our-year.html') + ' in data/ and opened it.'
            : ((r && r.error) || 'Could not make the keepsake.');
        }
      } catch (e) {
        if (yearStatusEl) yearStatusEl.textContent = 'Could not make the keepsake: ' + errText(e);
      }
    });
  }

  // =========================================================================
  // Boot
  // =========================================================================
  loadTheme();
  buildThemeUi();
  buildTextSizeUi();
  buildAmbienceUi();
  restoreAmbience();
  syncAmbienceUi();
  updateReaderUi();
  renderNotesTray();
  loadDeskPrefs();
  loadReadingDocFromServer();
  refreshNotes();
  refreshSketchbook();
  refreshKeepsakes();
  // Routines: try a few seconds after launch (after the greeting settles) and
  // re-check every ten minutes so an app left open from morning catches evening.
  setTimeout(() => { maybeRoutine(); }, 5500);
  setInterval(() => { maybeRoutine(); }, 10 * 60 * 1000);

  return {
    close() { setPanelOpen(false); closeDoodlePicker(); },
    onStudyState,
    pauseReader,
    stopReader() { reader.playing = false; stopReaderAudio(); updateReaderUi(); },
    refreshActiveTab() { activateTab(activeTab); },
    // Used by chat.js: only send doodleReplies:true to the backend when the
    // user turned on "Lily can send doodles?" (default OFF).
    lilyDoodlesEnabled: () => storeGet(PREF.lilyDoodles) === '1',
  };
}
