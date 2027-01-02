'use strict';

// Lily — offline desktop companion (core: VRM avatar on the desktop).
// No network code lives in this app. All resources are served from disk over a
// private `app://` protocol; outbound requests are blocked at the session layer
// as a belt-and-suspenders measure.
const {
  app, BrowserWindow, Menu, Tray, ipcMain, screen, protocol, session, nativeImage, dialog, shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { listModels, generateReply, generateReplyInfo } = require('./llama');
const { extractAttachment } = require('./attachments');
const { readMemory } = require('../backend/memory');
const { diaryFile } = require('../backend/diary');
const store = require('../backend/character-store');
const { composeFollowUp, composeAmbient } = require('../backend/spontaneous');
// Layered personality (guardrail + baked sheet + add-ons): one shared module
// with backend/server.js and src/llama.js. The persona file is add-ons only.
const { ADDON_EXAMPLE, normalizeAddon, normalizeCharacter, CHARACTERS, CHARACTER_ORDER } = require('../backend/characters');

// ---------------------------------------------------------------------------
// Paths & constants
// ---------------------------------------------------------------------------
const ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'assets');
const RENDERER_DIR = path.join(__dirname, 'renderer');
const DATA_DIR = path.join(ROOT, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LOG_FILE = path.join(DATA_DIR, 'session.log');
// Per-character data files live in data/characters/<activeCharacter>/ (character-store).
function historyFile() { return store.charFile(activeCharacter, 'history'); }
function spontFile() { return store.charFile(activeCharacter, 'spontaneous'); }
const HISTORY_MAX_BYTES = 2 * 1024 * 1024; // rotate past ~2 MB
const HISTORY_KEEP_LINES = 1200;           // ...keeping the newest of these
const HISTORY_LOAD_LINES = 60;             // entries restored into the window
const ICON_FILE = path.join(ASSETS_DIR, 'icon.png');
const VOICES_DIR = path.join(ROOT, 'voices');

const APP_SCHEME = 'app';
const APP_HOST = 'lily';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const BASE_W = 420;
const BASE_H = 560;
const CHAT_DEFAULT_W = 250;
const CHAT_DEFAULT_H = 360;
const CHAT_MIN_W = 210;
const CHAT_MIN_H = 180;
const CHAT_MAX_W = 900;
const CHAT_MAX_H = 900;
const MIN_SCALE = 0.5;
const MAX_SCALE = 1.8;
const DEFAULT_SCALE = 1.0;
const CUSTOM_SCALE_STEP = 0.02; // Ctrl + wheel increment in Custom size mode
const SCALE_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8];
const SCALE_PRESETS = [
  { label: 'Tiny (50%)', scale: 0.5 },
  { label: 'Small (75%)', scale: 0.75 },
  { label: 'Medium (100%)', scale: 1.0 },
  { label: 'Large (125%)', scale: 1.25 },
  { label: 'Extra Large (150%)', scale: 1.5 },
  { label: 'Huge (175%)', scale: 1.75 },
];
const MARGIN_X = 24;
const MARGIN_BOTTOM = 8;
const DEBUG = process.env.LILY_DEBUG === '1' || process.env.LILY_DEBUG === 'true';
// Test-only: never show any window (used by the hidden end-to-end cast/switch tests).
const TEST_HIDDEN = process.env.LILY_TEST_HIDDEN === '1';

// Chat replies may start speaking without a fresh click/keypress (e.g. a voice
// preview right after picking a file), so allow audio playback in our window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.vrm': 'model/gltf-binary',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

// ---------------------------------------------------------------------------
// Logging & settings
// ---------------------------------------------------------------------------
function ensureDataDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  if (DEBUG) console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) {}
}

function defaultSettings() {
  return {
    scale: DEFAULT_SCALE,
    x: null,
    y: null,
    alwaysOnTop: true,
    chatX: null,
    chatY: null,
    chatW: CHAT_DEFAULT_W,
    chatH: CHAT_DEFAULT_H,
    mode: 'normal',
    orbitYaw: 0,
    headYaw: 0,
    headPitch: 0,
    sizeCustom: false,
    // Last-picked VRM avatar (filename in assets/avatars/), persisted so the
    // avatar you chose is remembered across restarts instead of resetting to Lily.
    vrm: 'Lily.vrm',
    activeCharacter: 'lily',
    castPickerOnLaunch: true,
    // Spontaneous speech ("Her own thoughts"): rare memory follow-ups +
    // ambient musings, with hard cooldowns. Toggled in the right-click menu.
    spontaneous: true,
    // Her lighting / brightness (the desktop twin of the phone's "Lighting"
    // slider): a multiplier on the scene lights. 1.0 = the original studio
    // look, range 0.2..1.5. Chosen from the right-click/tray Lighting submenu
    // (or by clicking the desk lamp in her window) and remembered across restarts.
    lightScale: 1.0,
    // Extras panel prefs (the keepsake-drawer button in chat): Desk Drawer
    // props and Mochi & Lumi roommates. Kept here (not in the right-click
    // menu) and pushed to the avatar window as 'desk' commands.
    extras: {
      // Clean desktop by default (just Lily) - props/pets are opt-in from the
      // Cosmetic tab (also keeps orbiting mode uncluttered).
      deskProps: [],
      pets: { mochi: false, lumi: false },
    },
    // First launch (epoch ms) - the desk plant grows slowly over ~8 weeks from it.
    firstRunAt: null,
  };
}

// Desk Drawer catalogue: the only prop ids the avatar window knows how to draw.
// Free catalogue, no currency, no RNG, no paid anything.
const DESK_PROPS = ['lamp', 'mug', 'plant', 'frame', 'books', 'shell'];

function normalizeExtras(raw) {
  const base = { deskProps: [], pets: { mochi: false, lumi: false } };
  if (!raw || typeof raw !== 'object') return base;
  if (Array.isArray(raw.deskProps)) {
    base.deskProps = Array.from(new Set(raw.deskProps.filter((p) => DESK_PROPS.includes(p))));
  }
  if (raw.pets && typeof raw.pets === 'object') {
    base.pets = { mochi: !!raw.pets.mochi, lumi: !!raw.pets.lumi };
  }
  return base;
}

function loadSettings() {
  const base = defaultSettings();
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      const s = Number(raw.scale);
      base.scale = Number.isFinite(s) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) : DEFAULT_SCALE;
      base.x = Number.isFinite(Number(raw.x)) && raw.x !== null ? Math.round(Number(raw.x)) : null;
      base.y = Number.isFinite(Number(raw.y)) && raw.y !== null ? Math.round(Number(raw.y)) : null;
      base.alwaysOnTop = raw.alwaysOnTop !== false;
      base.chatX = Number.isFinite(Number(raw.chatX)) && raw.chatX !== null ? Math.round(Number(raw.chatX)) : null;
      base.chatY = Number.isFinite(Number(raw.chatY)) && raw.chatY !== null ? Math.round(Number(raw.chatY)) : null;
      const cw = Number(raw.chatW);
      base.chatW = Number.isFinite(cw) ? Math.min(CHAT_MAX_W, Math.max(CHAT_MIN_W, Math.round(cw))) : CHAT_DEFAULT_W;
      const ch = Number(raw.chatH);
      base.chatH = Number.isFinite(ch) ? Math.min(CHAT_MAX_H, Math.max(CHAT_MIN_H, Math.round(ch))) : CHAT_DEFAULT_H;
      base.mode = raw.mode === 'orbiting' ? 'orbiting' : 'normal';
      const oy = Number(raw.orbitYaw);
      base.orbitYaw = Number.isFinite(oy) ? oy : 0;
      const hy = Number(raw.headYaw);
      base.headYaw = Number.isFinite(hy) ? hy : 0;
      const hp = Number(raw.headPitch);
      base.headPitch = Number.isFinite(hp) ? hp : 0;
      base.sizeCustom = raw.sizeCustom === true;
      const ls = Number(raw.lightScale);
      base.lightScale = Number.isFinite(ls) ? Math.min(1.5, Math.max(0.2, ls)) : 1.0;
      base.spontaneous = raw.spontaneous !== false;
      base.vrm = typeof raw.vrm === 'string' && raw.vrm ? raw.vrm : 'Lily.vrm';
      base.activeCharacter = typeof raw.activeCharacter === 'string' ? raw.activeCharacter : '';
      base.castPickerOnLaunch = raw.castPickerOnLaunch !== false;
      base.extras = normalizeExtras(raw.extras);
      base.firstRunAt = Number.isFinite(Number(raw.firstRunAt)) && Number(raw.firstRunAt) > 0 ? Number(raw.firstRunAt) : null;
      // Preserve extra keys the whitelist above does not know about
      // (focusMode, freeSpirit, studyNote, focusMin, breakMin, and anything
      // added later). Silently dropping them used to lose persisted settings
      // on the first save after a restart: the in-memory object no longer
      // had the keys, and saveSettings writes the whole object.
      for (const key of Object.keys(raw)) {
        if (key === '__proto__') continue;
        if (!Object.prototype.hasOwnProperty.call(base, key)) base[key] = raw[key];
      }
    }
  } catch (e) {
    // first run or unreadable settings → defaults
  }
  return base;
}

let saveTimer = null;
function saveSettings() {
  ensureDataDir();
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  } catch (e) {
    log('settings save failed: ' + e.message);
  }
}

ensureDataDir();
try { fs.mkdirSync(VOICES_DIR, { recursive: true }); } catch (e) {}
try { fs.writeFileSync(LOG_FILE, ''); } catch (e) {}
const settings = loadSettings();
// Cast init: register custom (user-added) friends, run the one-time migration of the
// old single data files into data/characters/lily/, and resolve the active friend.
try { store.registerCustomCharacters(); store.ensureMigrated(); } catch (e) { log('character store init failed: ' + (e && e.message)); }
if (!CHARACTERS[settings.activeCharacter] || CHARACTERS[settings.activeCharacter].hidden) settings.activeCharacter = store.readActiveCharacter();
if (!CHARACTERS[settings.activeCharacter] || CHARACTERS[settings.activeCharacter].hidden) settings.activeCharacter = 'lily';
let activeCharacter = settings.activeCharacter;
function characterInfo(id) {
  const c = CHARACTERS[id || activeCharacter] || CHARACTERS.lily;
  return { id: c.id, name: c.name, color: c.color || '#e58aa8', flower: c.flower || 'star', tagline: c.tagline || '', voice: c.voice || '', avatar: c.avatar || '', locked: !!c.locked, custom: !!c.custom };
}
function characterList() {
  return CHARACTER_ORDER.filter((id) => CHARACTERS[id] && !CHARACTERS[id].hidden).map((id) => {
    const info = characterInfo(id); let hasHistory = false; let lastTs = 0;
    try { const st = fs.statSync(store.charFile(id, 'history')); hasHistory = st.size > 0; lastTs = st.mtimeMs; } catch (e) {}
    return Object.assign(info, { active: id === activeCharacter, hasHistory, lastTs });
  });
}
// A full character switch: active char + VRM + voice/thread/toggles (renderer reacts to
// 'character:changed') + per-character persona/memory/history files follow automatically.
function switchCharacter(id, opts) {
  const o = opts || {};
  const k = String(id == null ? '' : id).trim().toLowerCase();
  if (!CHARACTERS[k] || CHARACTERS[k].hidden) return false;
  activeCharacter = k;
  settings.activeCharacter = k;
  const c = CHARACTERS[k];
  try {
    const avatarPath = c.avatar && path.join(ASSETS_DIR, 'avatars', c.avatar);
    if (avatarPath && fs.existsSync(avatarPath) && currentVrm !== c.avatar) {
      currentVrm = c.avatar; settings.vrm = c.avatar;
      sendCommand({ type: 'set-model', url: '/assets/avatars/' + c.avatar });
    }
  } catch (e) {}
  saveSettings();
  const info = characterInfo(k);
  try { if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send('character:changed', info); } catch (e) {}
  try { if (personalityWin && !personalityWin.isDestroyed()) personalityWin.webContents.send('character:changed', info); } catch (e) {}
  try { rebuildTrayMenu(); } catch (e) {}
  if (o.reveal && !TEST_HIDDEN) {
    try { if (win && !win.isDestroyed()) { win.showInactive(); win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver'); } } catch (e) {}
    try { showChatWindow(); } catch (e) {}
  }
  log('character switched to ' + k);
  return true;
}
if (!settings.firstRunAt) {
  // First launch on this PC: start the desk plant's slow clock now and persist it.
  settings.firstRunAt = Date.now();
  saveSettings();
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let win = null;
let chatWin = null;
let chatBoundsTimer = null;
let tray = null;
let interactive = false;
let dragging = false;
let dragTimer = null;
let dragOffX = 0;
let dragOffY = 0;
let isQuitting = false;
let avatarReady = false;
let lastRenderInfo = null;
// File name in assets/avatars/ that is currently loaded. Seeded from the
// persisted setting (validated against disk) so your last-picked avatar is
// remembered across restarts; falls back to Lily if the saved file is gone.
let currentVrm = 'Lily.vrm';
try {
  if (settings.vrm && fs.existsSync(path.join(ASSETS_DIR, 'avatars', settings.vrm))) currentVrm = settings.vrm;
  const acBoot = CHARACTERS[activeCharacter];
  if (acBoot && acBoot.avatar && fs.existsSync(path.join(ASSETS_DIR, 'avatars', acBoot.avatar))) currentVrm = acBoot.avatar;
} catch (e) { /* keep default */ }

// ---------------------------------------------------------------------------
// Window geometry helpers
// ---------------------------------------------------------------------------
function dimsForScale(scale) {
  return { width: Math.round(BASE_W * scale), height: Math.round(BASE_H * scale) };
}

function roundScale(scale) {
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)) * 100) / 100;
}

function clampToWorkArea(x, y, w, h, display) {
  const wa = (display || screen.getPrimaryDisplay()).workArea;
  let nx = Math.round(x);
  let ny = Math.round(y);
  if (w <= wa.width) nx = Math.min(Math.max(nx, wa.x), wa.x + wa.width - w);
  else nx = wa.x + Math.round((wa.width - w) / 2);
  if (h <= wa.height) ny = Math.min(Math.max(ny, wa.y), wa.y + wa.height - h);
  else ny = wa.y;
  return { x: nx, y: ny };
}

function defaultPosition(w, h) {
  const display = screen.getPrimaryDisplay();
  const wa = display.workArea;
  return clampToWorkArea(wa.x + wa.width - w - MARGIN_X, wa.y + wa.height - h - MARGIN_BOTTOM, w, h, display);
}

function isVisibleOnSomeDisplay(x, y, w, h) {
  const displays = screen.getAllDisplays();
  for (const d of displays) {
    const wa = d.workArea;
    const ix = Math.min(x + w, wa.x + wa.width) - Math.max(x, wa.x);
    const iy = Math.min(y + h, wa.y + wa.height) - Math.max(y, wa.y);
    if (ix > Math.min(w * 0.5, 120) && iy > Math.min(h * 0.35, 120)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Private app:// protocol (serves the renderer and local assets from disk)
// ---------------------------------------------------------------------------
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== APP_HOST) return new Response('Not found', { status: 404 });
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      rel = rel.replace(/^[/\\]+/, '');
      const normalized = path.normalize(rel);

      let baseDir;
      let target;
      if (normalized === 'personality.html' || normalized === 'clipboard.html' || normalized === 'cast.html') {
        // The two small tool windows live in src/ next to main.js. They are
        // served through app:// like the renderer pages: the offline network
        // lock cancels file:// requests, which used to leave these windows blank.
        baseDir = __dirname;
        target = path.join(__dirname, normalized);
      } else if (normalized === 'assets' || normalized.startsWith('assets' + path.sep)) {
        baseDir = ROOT;
        target = path.join(ROOT, normalized);
      } else {
        baseDir = RENDERER_DIR;
        target = path.join(RENDERER_DIR, normalized);
      }
      if (target !== baseDir && !target.startsWith(baseDir + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(target);
      const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': type,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (err) {
      return new Response('Not found', { status: 404 });
    }
  });
}

// Hard offline lock: only our own app:// origin (and internal devtools URLs when
// debugging is explicitly enabled) may ever load. Everything else is cancelled.
function installNetworkLock() {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url || '';
    const allowed = u.startsWith(APP_ORIGIN + '/')
      || u.startsWith('data:')
      || u.startsWith('blob:')
      || u.startsWith('devtools://')
      || u.startsWith('chrome-devtools://')
      || u.startsWith('chrome-extension://')
      || u.startsWith('http://127.0.0.1:')
      || u.startsWith('http://localhost:')
      || u.startsWith('ws://127.0.0.1:')
      || u.startsWith('ws://localhost:');
    if (!allowed) {
      log('blocked outbound request: ' + u);
      callback({ cancel: true });
      return;
    }
    callback({});
  });
  // Microphone access: grant audio capture only to the floating chat window
  // (mic button, open mic and push-to-talk live there). Everything else stays
  // denied, and camera/video is never granted.
  const isChatContents = (wc) => !!(chatWin && !chatWin.isDestroyed() && wc === chatWin.webContents);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission === 'media' && isChatContents(wc)) {
      const types = (details && Array.isArray(details.mediaTypes)) ? details.mediaTypes : [];
      if (!types.includes('video')) {
        callback(true);
        return;
      }
    }
    callback(false);
  });
  ses.setPermissionCheckHandler((wc, permission) => permission === 'media' && isChatContents(wc));
}

// ---------------------------------------------------------------------------
// Size / position operations
// ---------------------------------------------------------------------------
function sendCommand(cmd) {
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('pet:command', cmd); } catch (e) {}
  }
}

function applyScale(rawScale, options = {}) {
  if (!win) return;
  const scale = roundScale(rawScale);
  const d = dimsForScale(scale);
  const cur = win.getBounds();
  const anchorCx = options.anchor ? options.anchor.cx : cur.x + cur.width / 2;
  const anchorBottom = options.anchor ? options.anchor.bottom : cur.y + cur.height;
  const display = screen.getDisplayMatching(cur);
  const pos = clampToWorkArea(anchorCx - d.width / 2, anchorBottom - d.height, d.width, d.height, display);

  win.setBounds({ x: pos.x, y: pos.y, width: d.width, height: d.height });
  settings.scale = scale;
  settings.x = pos.x;
  settings.y = pos.y;
  saveSettings();
  rebuildTrayMenu();
  log(`scale -> ${Math.round(scale * 100)}% (${d.width}x${d.height}) at ${pos.x},${pos.y}`);
}

function currentStepIndex() {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < SCALE_STEPS.length; i++) {
    const diff = Math.abs(SCALE_STEPS[i] - settings.scale);
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  }
  return best;
}

// Custom size mode: when on, Ctrl + mouse wheel over Lily resizes her in fine
// 2% steps (so she can be any size between the presets), scrolling up bigger
// and scrolling down smaller.
function setCustomSize(enabled) {
  settings.sizeCustom = !!enabled;
  saveSettings();
  rebuildTrayMenu();
  log('custom size -> ' + (settings.sizeCustom ? 'on' : 'off'));
}

function customScaleBy(direction) {
  if (!settings.sizeCustom) return;
  const step = Math.sign(Number(direction) || 0);
  if (!step) return;
  const next = roundScale(settings.scale + step * CUSTOM_SCALE_STEP);
  if (Math.abs(next - settings.scale) < 1e-6) return;
  applyScale(next);
  log(`custom scale -> ${Math.round(next * 100)}%`);
}

function stepScale(direction) {
  if (direction > 0) {
    const next = SCALE_STEPS.find((s) => s > settings.scale + 0.004);
    if (next != null) applyScale(next);
  } else {
    const lower = SCALE_STEPS.filter((s) => s < settings.scale - 0.004);
    if (lower.length) applyScale(lower[lower.length - 1]);
  }
}

function setAlwaysOnTop(value) {
  settings.alwaysOnTop = !!value;
  if (win) win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  if (chatWin && !chatWin.isDestroyed()) chatWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  saveSettings();
  rebuildTrayMenu();
}

function resetPosition() {
  if (!win) return;
  const d = dimsForScale(settings.scale);
  const pos = defaultPosition(d.width, d.height);
  win.setBounds({ x: pos.x, y: pos.y, width: d.width, height: d.height });
  settings.x = pos.x;
  settings.y = pos.y;
  saveSettings();
  log(`position reset -> ${pos.x},${pos.y}`);
}

// ---------------------------------------------------------------------------
// Orbiting mode: drag one of Lily's hands to turn her whole model around.
// The turn angle is remembered between restarts.
// ---------------------------------------------------------------------------
function setOrbitMode(enabled) {
  settings.mode = enabled ? 'orbiting' : 'normal';
  saveSettings();
  rebuildTrayMenu();
  sendCommand({ type: 'orbit', enabled: settings.mode === 'orbiting' });
  log('mode -> ' + settings.mode);
}

function resetOrbitYaw() {
  settings.orbitYaw = 0;
  saveSettings();
  sendCommand({ type: 'orbit-yaw', yaw: 0 });
  log('orbit yaw reset');
}

function resetHeadRotation() {
  settings.headYaw = 0;
  settings.headPitch = 0;
  saveSettings();
  sendCommand({ type: 'orbit-head', yaw: 0, pitch: 0, instant: true });
  log('head rotation reset');
}

// ---------------------------------------------------------------------------
// Lighting / brightness (desktop twin of the phone's "Lighting" slider).
// A native menu cannot host a slider, so the right-click + tray menus offer
// warm plain-English presets across the same scale (phone range 0.3..1.3;
// desktop 0.2..1.5, default 1.0 = the original studio lights). The renderer
// scales its four scene lights by this value; nothing here touches the avatar
// textures, the window chrome or the model files.
// ---------------------------------------------------------------------------
const LIGHT_OPTIONS = [
  { label: 'Dim', value: 0.55 },
  { label: 'Cozy', value: 0.8 },
  { label: 'Normal', value: 1.0 },
  { label: 'Bright', value: 1.2 },
  { label: 'Very Bright', value: 1.3 },
];

function setLightScale(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return;
  const clamped = Math.round(Math.min(1.5, Math.max(0.2, v)) * 100) / 100;
  settings.lightScale = clamped;
  saveSettings();
  sendCommand({ type: 'light-scale', value: clamped });
  rebuildTrayMenu();
  log('lighting -> ' + clamped);
}

// Clicking the desk lamp in the avatar window cycles the same lighting presets
// the Lighting menu offers (Dim -> Cozy -> Normal -> Bright -> Very Bright).
function cycleLampLighting() {
  const cur = Number.isFinite(Number(settings.lightScale)) ? Number(settings.lightScale) : 1.0;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < LIGHT_OPTIONS.length; i++) {
    const d = Math.abs(LIGHT_OPTIONS[i].value - cur);
    if (d < bestDiff) { bestDiff = d; best = i; }
  }
  const next = LIGHT_OPTIONS[(best + 1) % LIGHT_OPTIONS.length];
  setLightScale(next.value);
  log('desk lamp -> ' + next.label);
}

// The desk plant grows slowly over weeks: 0.62 at day 0 to 1.18 at ~8 weeks.
function plantScale() {
  const start = Number(settings.firstRunAt) || Date.now();
  const days = Math.max(0, (Date.now() - start) / 86400000);
  return Math.min(1.18, 0.62 + Math.min(1, days / 56) * 0.56);
}

// Push the Desk Drawer props + roommates config to the avatar window.
function pushDeskConfig() {
  sendCommand({
    type: 'desk',
    config: {
      props: settings.extras.deskProps.slice(),
      pets: { ...settings.extras.pets },
      plantScale: plantScale(),
    },
  });
}

function lightingSubmenu() {
  const cur = Number.isFinite(Number(settings.lightScale)) ? Number(settings.lightScale) : 1.0;
  let best = LIGHT_OPTIONS[0];
  let bestDiff = Infinity;
  for (const o of LIGHT_OPTIONS) {
    const d = Math.abs(o.value - cur);
    if (d < bestDiff) { bestDiff = d; best = o; }
  }
  return {
    label: 'Lighting',
    submenu: LIGHT_OPTIONS.map((o) => ({
      label: o.label,
      type: 'radio',
      checked: o === best,
      click: () => setLightScale(o.value),
    })),
  };
}

function modeSubmenu() {
  const orbiting = settings.mode === 'orbiting';
  return {
    label: 'Mode',
    submenu: [
      { label: 'Normal', type: 'radio', checked: !orbiting, click: () => setOrbitMode(false) },
      { label: 'Orbiting', type: 'radio', checked: orbiting, click: () => setOrbitMode(true) },
      { type: 'separator' },
      { label: 'Reset Turn', click: () => resetOrbitYaw() },
      { label: 'Reset Head', click: () => resetHeadRotation() },
    ],
  };
}

// ---------------------------------------------------------------------------
// Avatar model listing + "Choose VRM…" file dialog
// ---------------------------------------------------------------------------
function avatarVrmFiles() {
  try {
    const dir = path.join(ASSETS_DIR, 'avatars');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.vrm')).sort();
  } catch (e) {
    return [];
  }
}

async function chooseVrmAndSwitch() {
  if (!win) return;
  try {
    fs.mkdirSync(path.join(ASSETS_DIR, 'avatars'), { recursive: true });
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ['allowMultipleSelection'],
      filters: [{ name: 'VRM models', extensions: ['vrm'] }],
    });
    if (canceled || filePaths.length === 0) return;
    const src = filePaths[0];
    const base = path.basename(src);
    const dest = path.join(ASSETS_DIR, 'avatars', base);
    if (base !== currentVrm) {
      await fs.promises.copyFile(src, dest);
      currentVrm = base;
      settings.vrm = base;
      saveSettings();
      sendCommand({ type: 'set-model', url: '/assets/avatars/' + base });
      log('avatar switched to ' + base);
    }
  } catch (e) {
    log('choose VRM failed: ' + e.message);
  }
}

// ---------------------------------------------------------------------------
// Lily's Game Night — offline game launcher (Desktop HTML files)
// ---------------------------------------------------------------------------
// The 10 standalone games ship inside the app's games\ folder (with their
// voiceclips/ and Bouquet-backgrounds/ folders beside them). Each opens in a
// locked-down window: its own storage bucket (persist:lily-games) that only
// reads local files inside that games folder, no Node, no preload, sandbox,
// popups denied, navigation locked, and every network request cancelled.
// Older copies without a games\ folder fall back to the Desktop folder.
const GAMES = [
  { id: 'bouquet', label: 'Bouquet — Violet', file: "Bouquet - Lily's Game Night.html" },
  { id: 'petal-drop', label: 'Petal Drop — Lily & The Assistant', file: "Assistant.exe - Petal Drop - Lily's Game Night.html" },
  { id: 'minigolf', label: 'Mini Golf — Lily', file: "Mini Golf - Lily's Game Night.html" },
  { id: 'pool', label: 'Pool — Ren', file: "Pool - Lily's Game Night.html" },
  { id: 'bingo', label: 'Bingo — Oren', file: "Bingo - Lily's Game Night.html" },
  { id: 'chess', label: 'Chess — Noah', file: "Chess - Lily's Game Night.html" },
  { id: 'checkers', label: 'Checkers — Violet', file: "Checkers - Lily's Game Night.html" },
  { id: 'petal-four', label: 'Petal Four — Iris', file: "Petal Four - Lily's Game Night.html" },
  { id: 'cheat', label: 'Cheat — hosted by The Assistant', file: "Cheat - Lily's Game Night.html" },
  { id: 'petal-fleet', label: 'Petal Fleet — Noah', file: "Petal Fleet - Lily's Game Night.html" },
];
const gameWins = new Map();
let gamesSession = null;

function bundledGamesDir() {
  const candidates = [];
  try { if (app && typeof app.getAppPath === 'function') candidates.push(path.join(app.getAppPath(), 'games')); } catch (e) {}
  candidates.push(path.join(__dirname, '..', 'games'));
  for (const dir of candidates) {
    try { if (fs.existsSync(dir)) return dir; } catch (e) {}
  }
  return candidates[0];
}
function gamesDir() {
  const bundled = bundledGamesDir();
  try { if (fs.existsSync(bundled)) return bundled; } catch (e) {}
  // Legacy fallback: older installs kept the games folder on the Desktop.
  try { return app.getPath('desktop'); } catch (e) { return path.join(process.env.USERPROFILE || '', 'Desktop'); }
}
function gameFileAllowed(file) {
  try {
    const root = path.normalize(gamesDir());
    const target = path.normalize(file);
    const rel = path.relative(root, target);
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch (e) { return false; }
}
function getGamesSession() {
  if (gamesSession) return gamesSession;
  const ses = session.fromPartition('persist:lily-games');
  ses.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url || '';
    let allowed = u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('devtools://');
    if (!allowed && u.startsWith('file://')) {
      try { allowed = gameFileAllowed(fileURLToPath(u)); } catch (e) { allowed = false; }
    }
    if (!allowed) { log('game window blocked request: ' + u); callback({ cancel: true }); return; }
    callback({});
  });
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  gamesSession = ses;
  return ses;
}
function gamesSubmenu() {
  const dir = gamesDir();
  const items = GAMES.map((g) => {
    const exists = fs.existsSync(path.join(dir, g.file));
    return { label: exists ? g.label : g.label + ' (not found)', enabled: exists, click: () => openGame(g.id) };
  });
  items.push({ type: 'separator' });
  items.push({ label: '100% offline · files in the games folder', enabled: false });
  return items;
}
function openGame(id) {
  const g = GAMES.find((x) => x.id === id);
  if (!g) return;
  const file = path.join(gamesDir(), g.file);
  if (!fs.existsSync(file)) { log('game file missing: ' + file); return; }
  const prev = gameWins.get(g.id);
  if (prev && !prev.isDestroyed()) { prev.show(); prev.focus(); return; }
  const startUrl = pathToFileURL(file).toString();
  const gw = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 580,
    title: g.label + " — Lily's Game Night",
    backgroundColor: '#12101a',
    autoHideMenuBar: true,
    webPreferences: {
      session: getGamesSession(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      webviewTag: false,
      devTools: false,
    },
  });
  try { if (fs.existsSync(ICON_FILE)) gw.setIcon(ICON_FILE); } catch (e) {}
  gw.webContents.on('will-navigate', (e, url) => {
    if (url !== startUrl && !url.startsWith(startUrl + '#')) e.preventDefault();
  });
  gw.webContents.on('will-redirect', (e) => e.preventDefault());
  gw.webContents.on('will-attach-webview', (e) => e.preventDefault());
  gw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  gw.on('closed', () => { gameWins.delete(g.id); });
  gameWins.set(g.id, gw);
  gw.loadURL(startUrl).catch((err) => log('game load failed: ' + (err && err.message)));
  log('game opened: ' + g.id);
}

// ---------------------------------------------------------------------------
// Context menu (right-click on Lily)
// ---------------------------------------------------------------------------
function showContextMenu() {
  if (!win) return;
  const pct = Math.round(settings.scale * 100);
  const template = [
    { label: `Lily — ${pct}%${settings.mode === 'orbiting' ? ' · Orbiting' : ''}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Make Bigger',
      accelerator: 'CmdOrCtrl+=',
      registerAccelerator: false,
      enabled: settings.scale < MAX_SCALE - 0.004,
      click: () => stepScale(+1),
    },
    {
      label: 'Make Smaller',
      accelerator: 'CmdOrCtrl+-',
      registerAccelerator: false,
      enabled: settings.scale > MIN_SCALE + 0.004,
      click: () => stepScale(-1),
    },
    {
      label: 'Size',
      submenu: [
        ...SCALE_PRESETS.map((p) => ({
          label: p.label,
          type: 'radio',
          checked: Math.abs(settings.scale - p.scale) < 0.005,
          click: () => applyScale(p.scale),
        })),
        { type: 'separator' },
        {
          label: 'Custom (Ctrl + Scroll)',
          type: 'checkbox',
          checked: !!settings.sizeCustom,
          click: () => setCustomSize(!settings.sizeCustom),
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Avatar (switch character)',
      submenu: [
        ...CHARACTER_ORDER.filter((id) => CHARACTERS[id] && !CHARACTERS[id].hidden && CHARACTERS[id].avatar).map((id) => {
          const c = CHARACTERS[id];
          return {
            label: c.name + (c.tagline ? ' — ' + c.tagline : ''),
            type: 'radio',
            checked: activeCharacter === id,
            click: () => { switchCharacter(id, { reveal: true }); },
          };
        }),
        { type: 'separator' },
        ...avatarVrmFiles().filter((f) => !CHARACTER_ORDER.some((id) => CHARACTERS[id] && CHARACTERS[id].avatar === f)).map((f) => ({
          label: f + ' (pet / model only)',
          type: 'radio',
          checked: currentVrm === f,
          click: () => {
            currentVrm = f;
            settings.vrm = f;
            saveSettings();
            sendCommand({ type: 'set-model', url: '/assets/avatars/' + f });
            log('avatar model switched to ' + f);
          },
        })),
        { label: 'Choose VRM…', click: () => chooseVrmAndSwitch() },
      ],
    },
    { label: 'Switch character…', click: () => openCastPicker() },
    { type: 'separator' },
    {
      label: 'Pose',
      submenu: [
        { label: 'Stand', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'stand' }); } },
        { label: 'Sit', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'sit' }); } },
        { label: 'Floor Sit (Seiza)', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'seiza' }); } },
        { label: 'Lounging (Propped Up)', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'lounge' }); } },
        { label: 'Thinking', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'think' }); } },
        { type: 'separator' },
        { label: 'Casual Lean', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'casuallean' }); } },
        { label: 'Hands Behind Back', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'handsbehindback' }); } },
        { label: 'Hugging Knees', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'huggingknees' }); } },
        { label: 'Journaling', click: () => { freeSpiritOn = false; sendCommand({ type: 'pose', value: 'journaling' }); } },
        { type: 'separator' },
        {
          label: 'Free Spirit (they pick for themselves)',
          type: 'checkbox',
          checked: freeSpiritOn,
          click: (mi) => {
            freeSpiritOn = !freeSpiritOn;
            mi.checked = freeSpiritOn;
            settings.freeSpirit = freeSpiritOn;
            saveSettings();
            sendCommand({ type: 'free-spirit', enabled: freeSpiritOn });
          },
        },
      ],
    },
    {
      label: 'Mood',
      submenu: [
        { label: 'Neutral', click: () => applyMood('neutral') },
        { label: 'Happy', click: () => applyMood('happy') },
        { label: 'Relaxed', click: () => applyMood('relaxed') },
        { label: 'Sad', click: () => applyMood('sad') },
        { label: 'Surprised', click: () => applyMood('surprised') },
      ],
    },
    modeSubmenu(),
    lightingSubmenu(),
    { type: 'separator' },
    {
      label: 'Focus Mode (study)',
      type: 'checkbox',
      checked: focusModeOn,
      click: (mi) => {
        setFocusMode(!focusModeOn);
        mi.checked = focusModeOn;
      },
    },
    {
      label: 'Their own thoughts',
      type: 'checkbox',
      checked: settings.spontaneous !== false,
      click: (mi) => {
        settings.spontaneous = mi.checked;
        saveSettings();
        log('spontaneous ' + (mi.checked ? 'on' : 'off'));
      },
    },
    { label: 'Their personality (Prompt)…', click: () => openPersonalityWindow() },
    { label: 'Remind-me clipboard…', click: () => openClipboardWindow() },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: settings.alwaysOnTop !== false,
      click: (item) => setAlwaysOnTop(item.checked),
    },
    { label: 'Reset Position', click: () => resetPosition() },
    { label: 'Reset Chat Position', click: () => resetChatPosition() },
    { label: 'Show Chat', click: () => showChatWindow() },
    { label: "Games — Lily's Game Night", submenu: gamesSubmenu() },
    { label: 'Switch character…', click: () => openCastPicker() },
    { label: 'Cast picker on launch', type: 'checkbox', checked: settings.castPickerOnLaunch !== false, click: (mi) => { settings.castPickerOnLaunch = mi.checked; saveSettings(); rebuildTrayMenu(); } },
    { label: 'Open Voices Folder', click: () => openVoicesFolder() },
    { label: 'Open Diary', click: () => openDiary() },
    { type: 'separator' },
    { label: 'Quit Lily', click: () => quitApp() },
  ];
  Menu.buildFromTemplate(template).popup({ window: win });
}

// ---------------------------------------------------------------------------
// Tray (safety net, since the window has no frame or taskbar button)
// ---------------------------------------------------------------------------
function rebuildTrayMenu() {
  if (!tray) return;
  const pct = Math.round(settings.scale * 100);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Lily — ${pct}%${settings.mode === 'orbiting' ? ' · Orbiting' : ''}`, enabled: false },
    { type: 'separator' },
    { label: 'Show Lily', click: () => { if (win) { win.showInactive(); win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver'); } } },
    modeSubmenu(),
    lightingSubmenu(),
    {
      label: 'Focus Mode (study)',
      type: 'checkbox',
      checked: focusModeOn,
      click: (mi) => {
        setFocusMode(!focusModeOn);
        mi.checked = focusModeOn;
      },
    },
    {
      label: 'Their own thoughts',
      type: 'checkbox',
      checked: settings.spontaneous !== false,
      click: (mi) => {
        settings.spontaneous = mi.checked;
        saveSettings();
        log('spontaneous ' + (mi.checked ? 'on' : 'off'));
      },
    },
    { label: 'Their personality (Prompt)…', click: () => openPersonalityWindow() },
    { label: 'Remind-me clipboard…', click: () => openClipboardWindow() },
    { label: 'Make Bigger', enabled: settings.scale < MAX_SCALE - 0.004, click: () => stepScale(+1) },
    { label: 'Make Smaller', enabled: settings.scale > MIN_SCALE + 0.004, click: () => stepScale(-1) },
    { label: 'Custom Size (Ctrl + Scroll)', type: 'checkbox', checked: !!settings.sizeCustom, click: () => setCustomSize(!settings.sizeCustom) },
    { label: 'Reset Position', click: () => resetPosition() },
    { label: 'Reset Chat Position', click: () => resetChatPosition() },
    { label: 'Show Chat', click: () => showChatWindow() },
    { label: "Games — Lily's Game Night", submenu: gamesSubmenu() },
    { label: 'Switch character…', click: () => openCastPicker() },
    { label: 'Cast picker on launch', type: 'checkbox', checked: settings.castPickerOnLaunch !== false, click: (mi) => { settings.castPickerOnLaunch = mi.checked; saveSettings(); rebuildTrayMenu(); } },
    { label: 'Open Voices Folder', click: () => openVoicesFolder() },
    { label: 'Open Diary', click: () => openDiary() },
    { type: 'separator' },
    { label: 'Quit Lily', click: () => quitApp() },
  ]));
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(ICON_FILE);
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
    tray.setToolTip('Lily — right-click for options');
    rebuildTrayMenu();
    tray.on('double-click', () => { if (win) win.showInactive(); });
  } catch (err) {
    log('tray failed: ' + err.message);
  }
}

// ---------------------------------------------------------------------------
// Main window
// ---------------------------------------------------------------------------
function createWindow() {
  const d = dimsForScale(settings.scale);
  let pos;
  if (Number.isFinite(settings.x) && Number.isFinite(settings.y) && isVisibleOnSomeDisplay(settings.x, settings.y, d.width, d.height)) {
    const display = screen.getDisplayMatching({ x: settings.x, y: settings.y, width: d.width, height: d.height });
    pos = clampToWorkArea(settings.x, settings.y, d.width, d.height, display);
  } else {
    pos = defaultPosition(d.width, d.height);
  }
  settings.x = pos.x;
  settings.y = pos.y;

  win = new BrowserWindow({
    x: pos.x,
    y: pos.y,
    width: d.width,
    height: d.height,
    useContentSize: true,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'Lily',
    icon: ICON_FILE,
    show: false,
    alwaysOnTop: settings.alwaysOnTop !== false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: DEBUG,
    },
  });

  win.setAlwaysOnTop(settings.alwaysOnTop !== false, 'screen-saver');
  if (process.platform === 'darwin') {
    try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
  }

  // Start click-through; the renderer turns this off while hovering opaque
  // pixels of the avatar (forwarded mouse moves let it hit-test).
  win.setIgnoreMouseEvents(true, { forward: true });
  interactive = false;

  win.once('ready-to-show', () => {
    if (win && !launchPickerPending && !TEST_HIDDEN) win.showInactive();
  });

  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`did-fail-load ${code} ${desc} ${url}`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    log('renderer gone: ' + JSON.stringify(details));
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    if (!ctrl) return;
    if (input.key === '+' || input.key === '=') { stepScale(+1); _e.preventDefault(); }
    else if (input.key === '-') { stepScale(-1); _e.preventDefault(); }
    else if (input.key === '0') { applyScale(DEFAULT_SCALE); _e.preventDefault(); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!String(url).startsWith(APP_ORIGIN + '/')) e.preventDefault();
  });

  win.on('closed', () => { win = null; });

  win.loadURL(`${APP_ORIGIN}/index.html`);
}

// ---------------------------------------------------------------------------
// Floating chat window (its own borderless window, draggable anywhere)
// ---------------------------------------------------------------------------
function saveChatBounds() {
  if (!chatWin || chatWin.isDestroyed()) return;
  const b = chatWin.getBounds();
  settings.chatX = b.x;
  settings.chatY = b.y;
  settings.chatW = b.width;
  settings.chatH = b.height;
  saveSettings();
}

function scheduleSaveChatBounds() {
  if (chatBoundsTimer) clearTimeout(chatBoundsTimer);
  chatBoundsTimer = setTimeout(() => {
    chatBoundsTimer = null;
    saveChatBounds();
  }, 150);
}

function defaultChatPosition(w, h) {
  const ref = (win && !win.isDestroyed())
    ? win.getBounds()
    : { x: 100, y: 100, width: BASE_W, height: BASE_H };
  const display = screen.getDisplayMatching(ref);
  const wa = display.workArea;
  let x = ref.x + ref.width + 10;
  if (x + w > wa.x + wa.width) x = ref.x - w - 10;
  if (x < wa.x) x = wa.x + Math.round((wa.width - w) / 2);
  const y = ref.y + 24;
  return clampToWorkArea(x, y, w, h, display);
}

function resetChatPosition() {
  if (!chatWin || chatWin.isDestroyed()) return;
  const b = chatWin.getBounds();
  const pos = defaultChatPosition(b.width, b.height);
  chatWin.setBounds({ x: pos.x, y: pos.y, width: b.width, height: b.height });
  settings.chatX = pos.x;
  settings.chatY = pos.y;
  saveSettings();
  log(`chat position reset -> ${pos.x},${pos.y}`);
}

function showChatWindow() {
  if (!chatWin || chatWin.isDestroyed()) {
    createChatWindow();
    return;
  }
  chatWin.showInactive();
  chatWin.setAlwaysOnTop(settings.alwaysOnTop !== false, 'screen-saver');
}

function openVoicesFolder() {
  try { fs.mkdirSync(VOICES_DIR, { recursive: true }); } catch (e) {}
  Promise.resolve(shell.openPath(VOICES_DIR)).then((err) => {
    if (err) log('openVoicesFolder failed: ' + err);
  }).catch((err) => log('openVoicesFolder failed: ' + (err && err.message)));
}

function createChatWindow() {
  const w = Math.round(Number(settings.chatW) || CHAT_DEFAULT_W);
  const h = Math.round(Number(settings.chatH) || CHAT_DEFAULT_H);
  let pos;
  if (Number.isFinite(settings.chatX) && Number.isFinite(settings.chatY)
      && isVisibleOnSomeDisplay(settings.chatX, settings.chatY, w, h)) {
    const display = screen.getDisplayMatching({ x: settings.chatX, y: settings.chatY, width: w, height: h });
    pos = clampToWorkArea(settings.chatX, settings.chatY, w, h, display);
  } else {
    pos = defaultChatPosition(w, h);
  }
  settings.chatX = pos.x;
  settings.chatY = pos.y;

  chatWin = new BrowserWindow({
    x: pos.x,
    y: pos.y,
    width: w,
    height: h,
    minWidth: CHAT_MIN_W,
    minHeight: CHAT_MIN_H,
    useContentSize: true,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'Lily Chat',
    icon: ICON_FILE,
    show: false,
    alwaysOnTop: settings.alwaysOnTop !== false,
    webPreferences: {
      preload: path.join(__dirname, 'chat-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
      backgroundThrottling: false,
      devTools: DEBUG,
    },
  });

  chatWin.setAlwaysOnTop(settings.alwaysOnTop !== false, 'screen-saver');
  if (process.platform === 'darwin') {
    try { chatWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
  }

  chatWin.once('ready-to-show', () => {
    if (chatWin && !launchPickerPending && !TEST_HIDDEN) chatWin.showInactive();
  });

  // Native drag-region moves / edge resizes update settings (debounced).
  chatWin.on('move', scheduleSaveChatBounds);
  chatWin.on('moved', scheduleSaveChatBounds);
  chatWin.on('resize', scheduleSaveChatBounds);
  chatWin.on('resized', scheduleSaveChatBounds);

  // Alt+F4 / close hides the panel (tray -> Show Chat brings it back).
  chatWin.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      if (chatWin) chatWin.hide();
    }
  });

  chatWin.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`chat did-fail-load ${code} ${desc} ${url}`);
  });
  chatWin.webContents.on('render-process-gone', (_e, details) => {
    log('chat renderer gone: ' + JSON.stringify(details));
  });
  chatWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  chatWin.webContents.on('will-navigate', (e, url) => {
    if (!String(url).startsWith(APP_ORIGIN + '/')) e.preventDefault();
  });

  chatWin.on('closed', () => { chatWin = null; });

  chatWin.webContents.once('did-finish-load', () => {
    chatWindowLoaded = true;
    pushMoodState();
    checkGreetingReady();
  });
  chatWin.loadURL(`${APP_ORIGIN}/chat.html`);
}

// ---------------------------------------------------------------------------
// Mood state: the baseline mood (whatever was last set from the menus) plus
// temporary "reaction" moods triggered by the chat window when a message
// carries an emotional signal. A reaction mood settles back to the baseline
// shortly after the reply lands (or after a hard cap) - like a real person's
// face softening once the words are out.
// ---------------------------------------------------------------------------
let currentMood = 'neutral';
let moodReactTimer = null;
let effectiveMood = 'neutral'; // what she is wearing right now (reactions included)
let freeSpiritOn = false; // Free Spirit mode: she picks her own poses
const MOOD_REACT_SETTLE_MS = 10000; // settle this long after the reply lands
const MOOD_REACT_MAX_MS = 30000;    // hard cap from when the mood was applied

// The chat window mirrors her mood so spoken replies can carry matching vocal
// expression (mood->voice, FUTURE IDEAS #1).
function pushMoodState() {
  if (chatWin && !chatWin.isDestroyed()) {
    try { chatWin.webContents.send('mood:state', { mood: effectiveMood }); } catch (e) {}
  }
}

function applyMood(mood) {
  currentMood = mood || 'neutral';
  effectiveMood = currentMood;
  if (moodReactTimer) { clearTimeout(moodReactTimer); moodReactTimer = null; }
  sendCommand({ type: 'mood', value: currentMood });
  pushMoodState();
}

function reactMood(mood) {
  const m = String(mood || '').toLowerCase();
  if (m !== 'happy' && m !== 'relaxed' && m !== 'sad' && m !== 'surprised') return;
  if (m === currentMood) return; // already wearing it - no flicker, no timer
  effectiveMood = m;
  sendCommand({ type: 'mood', value: m });
  pushMoodState();
  if (moodReactTimer) clearTimeout(moodReactTimer);
  moodReactTimer = setTimeout(() => {
    moodReactTimer = null;
    effectiveMood = currentMood;
    sendCommand({ type: 'mood', value: currentMood });
    pushMoodState();
  }, MOOD_REACT_MAX_MS);
}

function moodSettle() {
  if (!moodReactTimer) return; // no active reaction to settle
  clearTimeout(moodReactTimer);
  moodReactTimer = setTimeout(() => {
    moodReactTimer = null;
    effectiveMood = currentMood;
    sendCommand({ type: 'mood', value: currentMood });
    pushMoodState();
  }, MOOD_REACT_SETTLE_MS);
}

// ---------------------------------------------------------------------------
// Voice state + giggle relay (FUTURE IDEAS #4/#14: head pats + giggle SFX).
// The chat window owns the voice choice and the mute toggle; it pushes both
// here so the avatar window can fetch a giggle sample in the right voice (and
// stay silent when muted). Laugh words in a chat message ask for a giggle too.
// ---------------------------------------------------------------------------
let chatVoiceState = { voice: '', muted: false, engine: '' };
let lastChatGiggleAt = 0;
const CHAT_GIGGLE_COOLDOWN_MS = 12000; // no giggle storms from rapid laughs

function pushVoiceStateToPet() {
  sendCommand({
    type: 'voice-state',
    voice: chatVoiceState.voice,
    muted: chatVoiceState.muted,
    engine: chatVoiceState.engine,
  });
}

// ---------------------------------------------------------------------------
// Focus Mode (study): pomodoro-style focus/break sessions with spoken
// announcements, a study streak, and a "what am I working on" note.
// The clock lives HERE in the main process on purpose: hidden windows get
// timer-throttled by Chromium, so a 25-minute pomodoro must not run in the
// chat window. The chat window only draws the countdown from the pushed end
// time and speaks the announcements.
// ---------------------------------------------------------------------------
function studyFile() { return store.charFile(activeCharacter, 'study'); }
let focusModeOn = !!settings.focusMode;
let studyPhase = 'idle';       // 'idle' | 'focus' | 'break' | 'paused'
let studyEndsAt = 0;           // epoch ms when the current phase ends
let studyRemainMs = 0;         // remaining ms while paused
let studyPausedFrom = 'focus'; // which phase a pause belongs to
let studyFocusTimer = null;
let studyBreakTimer = null;
let studyAnnounceIdx = 0;

const STUDY_FOCUS_END_LINES = [
  'okay, that is a wrap on this focus block - break time. stretch, get some water, let your eyes rest.',
  'focus block done - nice work. take a real break this time: stand up, look at something far away.',
  'that is enough for now. break time - water, stretch, five deep breaths. the studying will still be there.',
];

function clampStudyMin(value, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(120, Math.max(5, n));
}

function studyFocusMin() { return clampStudyMin(settings.focusMin, 25); }
function studyBreakMin() { return clampStudyMin(settings.breakMin, 5); }

function readStudyFile() {
  try { return JSON.parse(fs.readFileSync(studyFile(), 'utf8')) || {}; } catch (e) { return {}; }
}

function localDayKey(when) {
  const d = when ? new Date(when) : new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// One completed focus session counts as one study day. Consecutive days build
// the streak; a missed day resets it to 1. (FUTURE IDEAS #13.)
function recordStudySession() {
  const d = readStudyFile();
  const today = localDayKey();
  if (d.lastDay === today) {
    d.totalSessions = (d.totalSessions || 0) + 1;
  } else {
    const yesterday = localDayKey(Date.now() - 86400000);
    d.streak = (d.lastDay === yesterday) ? (d.streak || 0) + 1 : 1;
    d.lastDay = today;
    d.totalSessions = (d.totalSessions || 0) + 1;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(studyFile(), JSON.stringify(d, null, 2), 'utf8');
  } catch (e) {
    log('study file write failed: ' + (e && e.message));
  }
  return d;
}

function studyState() {
  return {
    focusMode: focusModeOn,
    phase: studyPhase,
    endsAt: studyEndsAt,
    remainMs: studyRemainMs,
    focusMin: studyFocusMin(),
    breakMin: studyBreakMin(),
    note: settings.studyNote || '',
    streak: (readStudyFile().streak || 0),
  };
}

function pushStudyState() {
  if (chatWin && !chatWin.isDestroyed()) {
    try { chatWin.webContents.send('study:state', studyState()); } catch (e) {}
  }
}

function announceStudy(text) {
  if (chatWin && !chatWin.isDestroyed()) {
    try { chatWin.webContents.send('study:announce', { text: String(text || '') }); } catch (e) {}
  }
}

function clearStudyTimers() {
  if (studyFocusTimer) { clearTimeout(studyFocusTimer); studyFocusTimer = null; }
  if (studyBreakTimer) { clearTimeout(studyBreakTimer); studyBreakTimer = null; }
}

function armFocusTimer() {
  if (studyFocusTimer) clearTimeout(studyFocusTimer);
  studyFocusTimer = setTimeout(onFocusEnd, Math.max(1000, studyEndsAt - Date.now()));
}

function armBreakTimer() {
  if (studyBreakTimer) clearTimeout(studyBreakTimer);
  studyBreakTimer = setTimeout(onBreakEnd, Math.max(1000, studyEndsAt - Date.now()));
}

function startFocusPhase() {
  studyPhase = 'focus';
  studyEndsAt = Date.now() + studyFocusMin() * 60000;
  armFocusTimer();
  pushStudyState();
}

function onFocusEnd() {
  studyFocusTimer = null;
  const info = recordStudySession();
  let line = STUDY_FOCUS_END_LINES[studyAnnounceIdx % STUDY_FOCUS_END_LINES.length];
  studyAnnounceIdx += 1;
  if ((info.streak || 0) >= 2) line += ' That is ' + info.streak + ' days in a row.';
  announceStudy(line);
  reactMood('happy'); // temporary expression; settles back on its own
  studyPhase = 'break';
  studyEndsAt = Date.now() + studyBreakMin() * 60000;
  armBreakTimer();
  pushStudyState();
}

function onBreakEnd() {
  studyBreakTimer = null;
  announceStudy('break is over - back to it whenever you are ready.');
  startFocusPhase();
}

function startStudy() {
  if (!focusModeOn) return;
  if (studyPhase === 'paused') { resumeStudy(); return; }
  if (studyPhase !== 'idle') return;
  startFocusPhase();
}

function pauseStudy() {
  if (studyPhase !== 'focus' && studyPhase !== 'break') return;
  studyPausedFrom = studyPhase;
  studyRemainMs = Math.max(0, studyEndsAt - Date.now());
  studyPhase = 'paused';
  clearStudyTimers();
  pushStudyState();
}

function resumeStudy() {
  if (studyPhase !== 'paused') return;
  const remain = studyRemainMs;
  studyPhase = studyPausedFrom;
  studyEndsAt = Date.now() + remain;
  studyRemainMs = 0;
  if (studyPhase === 'focus') { armFocusTimer(); } else armBreakTimer();
  pushStudyState();
}

function adjustStudy(deltaMin) {
  const delta = Number(deltaMin);
  if (!Number.isFinite(delta) || delta === 0) return;
  if (studyPhase === 'focus' || studyPhase === 'break') {
    // Running: +/-5 minutes extends or shortens the current phase.
    studyEndsAt = Math.max(Date.now() + 10000, studyEndsAt + delta * 60000);
    if (studyPhase === 'focus') armFocusTimer(); else armBreakTimer();
  } else if (studyPhase === 'idle') {
    // Idle: +/-5 minutes sets the focus length for the next session.
    settings.focusMin = clampStudyMin(studyFocusMin() + delta, 25);
    saveSettings();
  }
  pushStudyState();
}

function resetStudy() {
  clearStudyTimers();
  studyPhase = 'idle';
  studyEndsAt = 0;
  studyRemainMs = 0;
  pushStudyState();
}

function setFocusMode(on) {
  focusModeOn = !!on;
  settings.focusMode = focusModeOn;
  saveSettings();
  if (!focusModeOn) {
    // Turning off stops any running session and hides the bar in the chat.
    clearStudyTimers();
    studyPhase = 'idle';
    studyEndsAt = 0;
    studyRemainMs = 0;
  }
  pushStudyState();
  try { rebuildTrayMenu(); } catch (e) {}
}

function openDiary() {
  try {
    const f = diaryFile(activeCharacter);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (!fs.existsSync(f)) {
      fs.writeFileSync(f, '# ' + characterInfo().name + "'s Diary\n\n(one line per day, in their own words)\n", 'utf8');
    }
    shell.openPath(f);
  } catch (e) {
    log('open diary failed: ' + (e && e.message));
  }
}

// ---------------------------------------------------------------------------
// Greeting ritual + time-of-day awareness (FUTURE IDEAS #7 + #2): one spoken
// line when she appears (time-of-day flavor, a reunion line after a gap of a
// day or more, and - only when a memory fact is fresh - a gentle mention of
// it), plus clock-driven nudges: a stretch reminder after two hours of the
// app being open, and a quiet line if she is still awake past midnight.
// Everything is clock + local files: no screen watching, no model calls, no
// GPU cost beyond the one spoken line. Announcements ride the chat window's
// TTS pipeline and respect the mute toggle.
// ---------------------------------------------------------------------------
const appStartMs = Date.now();
let chatWindowLoaded = false;
let greetedThisLaunch = false;
let greetingScheduled = false;
let stretchNudgeGiven = false;
let lateNightNudgeDay = '';

function timeOfDayBucket(d) {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  if (h >= 22) return 'night';
  return 'latenight';
}

const GREETING_LINES = {
  morning: [
    'good morning - new day, fresh start. what is on the list today?',
    'morning! the coffee is imaginary but the encouragement is real. what are we tackling today?',
  ],
  afternoon: [
    'afternoon check-in - how is the day treating you?',
    'hey, afternoon. middle of the grind - how is it going?',
  ],
  evening: [
    'good evening - wind-down territory or deep in it? tell me about your day.',
    'hey, evening. how was today?',
  ],
  night: ['it is getting late - what is keeping you up tonight?'],
  latenight: [
    'hey... it is the middle of the night. i will keep it quiet. you ok?',
    'late one, huh. be gentle with yourself tonight.',
  ],
};

function lastSeenGapHours() {
  try {
    const lines = fs.readFileSync(historyFile(), 'utf8').split('\n').filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const e = JSON.parse(lines[i]);
      const t = Date.parse(e && e.ts);
      if (Number.isFinite(t)) return (Date.now() - t) / 3600000;
    }
  } catch (e) { /* no history yet - first meeting */ }
  return -1;
}

// The most recent memory fact, but only if it is fresh (<=48h). An old fact
// in a greeting reads like a stuck record; the point is warmth, not fixation.
function freshFact() {
  try {
    const facts = readMemory(activeCharacter).facts || [];
    for (let i = facts.length - 1; i >= 0; i--) {
      const f = facts[i];
      if (!f || typeof f.text !== 'string' || !f.text.trim()) continue;
      const ageH = (Date.now() - Date.parse(f.ts)) / 3600000;
      if (Number.isFinite(ageH) && ageH >= 0 && ageH <= 48) return f.text.trim();
    }
  } catch (e) { /* no memory yet */ }
  return '';
}

function composeGreeting() {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const gapH = lastSeenGapHours();
  if (gapH >= 20) {
    if (gapH >= 48) {
      const days = Math.floor(gapH / 24);
      return { text: 'hey, you are back! ' + days + ' days without you - catch me up?', reunion: true };
    }
    return {
      text: pick([
        'hey, you are back! catch me up - what have you been up to?',
        'you are back! it has been a while - tell me everything.',
      ]),
      reunion: true,
    };
  }
  const bucket = timeOfDayBucket(new Date());
  let line = pick(GREETING_LINES[bucket] || GREETING_LINES.afternoon);
  const fact = freshFact();
  // Weave a fresh fact in only when it reads naturally ("you were studying
  // for..." / "you were building..."), i.e. opens with a gerund-ish phrase.
  if (fact && /\w+ing\b/i.test(fact.split(/\s+/).slice(0, 3).join(' '))) {
    line += ' i still remember you were ' + fact.charAt(0).toLowerCase() + fact.slice(1) + ' - any updates?';
  }
  return { text: line, reunion: false };
}

function sendAnnouncement(text, kind) {
  if (chatWin && !chatWin.isDestroyed()) {
    try {
      chatWin.webContents.send('lily:announce', { text: String(text || ''), kind: String(kind || '') });
    } catch (e) {}
  }
}

function checkGreetingReady() {
  if (greetedThisLaunch || greetingScheduled || !avatarReady || !chatWindowLoaded) return;
  greetingScheduled = true;
  // Let the startup dust settle before she says anything.
  setTimeout(() => {
    if (greetedThisLaunch) return;
    greetedThisLaunch = true;
    const g = composeGreeting();
    log('greeting: ' + g.text);
    if (g.reunion) reactMood('happy');
    sendAnnouncement(g.text);
  }, 12000);
}

// Clock nudges, checked once a minute: the stretch reminder fires once per
// launch after two hours; the late-night line fires once per calendar day if
// the app is open between midnight and 5 am.
setInterval(() => {
  try {
    if (!stretchNudgeGiven && Date.now() - appStartMs >= 2 * 3600000) {
      stretchNudgeGiven = true;
      sendAnnouncement('you have been at it for a couple of hours - stand up, stretch, roll your shoulders. five minutes now saves an hour of burnout later.');
      log('stretch nudge sent');
    }
    const now = new Date();
    if (now.getHours() < 5) {
      const dayKey = localDayKey(now);
      if (lateNightNudgeDay !== dayKey) {
        lateNightNudgeDay = dayKey;
        sendAnnouncement('past midnight already - be kind to yourself tonight. the screen will still be here tomorrow.');
        log('late-night nudge sent');
      }
    }
  } catch (e) { /* nudges are best-effort */ }
}, 60000);

// ---------------------------------------------------------------------------
// Spontaneous speech (the "soul" package, Dec 20): her two kinds of
// self-initiated lines - rare memory follow-ups ("how did that subnetting set
// go?") and ambient musings ("i like it quiet like this"). The desk-companion
// cadence (Dec 24 retune, shared with the phone's /api/spontaneous endpoint):
// at most one follow-up per ~day, musings 5-10 min apart (max 24/day), never
// 00:00-05:00, never within 2 min of a message, never mid-focus, never over
// her reply audio, and only when the chat window is actually visible. The
// model can always answer SKIP, so she stays silent when she has nothing
// genuine to say. Toggled by "Her own thoughts" in the menu.
// ---------------------------------------------------------------------------
function loadSpontState() {
  try {
    const s = JSON.parse(fs.readFileSync(spontFile(), 'utf8'));
    if (s && typeof s === 'object') {
      return {
        lastFollowUpAt: Number(s.lastFollowUpAt) || 0,
        triedFacts: Array.isArray(s.triedFacts) ? s.triedFacts.slice(-50) : [],
        ambientDay: String(s.ambientDay || ''),
        ambientCount: Number(s.ambientCount) || 0,
        nextAmbientAt: Number(s.nextAmbientAt) || 0,
        followUpRetryAt: Number(s.followUpRetryAt) || 0,
      };
    }
  } catch (e) { /* first run or corrupt: start fresh */ }
  return { lastFollowUpAt: 0, triedFacts: [], ambientDay: '', ambientCount: 0, nextAmbientAt: 0, followUpRetryAt: 0 };
}
const spontState = loadSpontState();
// Each launch gets a fresh, unhurried first musing (5-15 min in); if a saved
// nextAmbientAt is still in the future (resumed soon), keep it.
if (!spontState.nextAmbientAt || spontState.nextAmbientAt < appStartMs) {
  spontState.nextAmbientAt = appStartMs + (5 + Math.random() * 10) * 60000;
}
function saveSpontState() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(spontFile(), JSON.stringify(spontState, null, 2) + '\n', 'utf8'); } catch (e) {}
}

let lastChatActivityAt = appStartMs; // updated by every persisted chat message
let lastChatModel = '';              // her current model, learned from replies
let spontaneousInFlight = false;

// The newest memory fact old enough to ask about (12h-10d) that she has not
// already followed up on. Newest-first, so the follow-up feels current.
function eligibleFact() {
  const facts = readMemory(activeCharacter).facts || [];
  const tried = new Set((spontState.triedFacts || []).map((t) => (t && t.text) || ''));
  for (let i = facts.length - 1; i >= 0; i--) {
    const f = facts[i];
    if (!f || typeof f.text !== 'string') continue;
    const text = f.text.trim();
    if (text.length < 12 || tried.has(text)) continue;
    const ageH = (Date.now() - Date.parse(f.ts)) / 3600000;
    if (!Number.isFinite(ageH) || ageH < 12 || ageH > 240) continue;
    return text;
  }
  return '';
}

// The last few exchanges, for ambient context (labeled like the diary prompt).
function recentConversation(n) {
  try {
    const lines = fs.readFileSync(historyFile(), 'utf8').split('\n').filter(Boolean);
    const out = [];
    for (let i = lines.length - 1; i >= 0 && out.length < (n || 6); i--) {
      const e = JSON.parse(lines[i]);
      if (e && (e.role === 'user' || e.role === 'assistant') && String(e.text || '').trim()) {
        out.unshift((e.role === 'user' ? 'User: ' : 'Lily: ') + String(e.text).trim());
      }
    }
    return out.join('\n');
  } catch (e) { return ''; }
}

function markFactTried(fact) {
  spontState.triedFacts.push({ text: fact, ts: new Date().toISOString() });
  spontState.triedFacts = spontState.triedFacts.slice(-50);
}

async function maybeSpontaneous() {
  if (spontaneousInFlight) return;
  if (settings.spontaneous === false) return;
  if (!chatWin || chatWin.isDestroyed() || !chatWindowLoaded || !chatWin.isVisible()) return;
  const now = new Date();
  if (now.getHours() < 5) return;                        // quiet hours
  if (Date.now() - lastChatActivityAt < 120000) return;  // let the room breathe
  const st = studyState();
  if (st && st.phase === 'focus') return;                // she respects deep work
  spontaneousInFlight = true;
  try {
    const dayKey = localDayKey(now);
    // Priority 1: a rare memory follow-up (~once/day, after the greeting has
    // settled, and only when something is genuinely askable).
    if (Date.now() - spontState.lastFollowUpAt > 20 * 3600000
        && Date.now() >= spontState.followUpRetryAt
        && Date.now() - appStartMs > 10 * 60000) {
      const fact = eligibleFact();
      if (fact) {
        const res = await composeFollowUp(fact, lastChatModel);
        if (res.ok) {
          log(process.env.LILY_LOG_CONTENT ? 'followup: ' + res.text : 'followup line delivered (' + res.text.length + ' chars) [content logging off]');
          sendAnnouncement(res.text, 'followup');
          spontState.lastFollowUpAt = Date.now();
          markFactTried(fact);
          saveSpontState();
          return;
        }
        if (res.skip) markFactTried(fact); // too vague to ask: move on
        spontState.followUpRetryAt = Date.now() + 30 * 60000;
        saveSpontState();
        return;
      }
    }
    // Priority 2: an ambient musing (5-10 min apart, max 24 a day — the
    // desk-companion cadence; the phone endpoint mirrors these numbers).
    if (spontState.ambientDay !== dayKey) { spontState.ambientDay = dayKey; spontState.ambientCount = 0; }
    if (Date.now() >= spontState.nextAmbientAt && spontState.ambientCount < 24) {
      const res = await composeAmbient(
        { bucket: timeOfDayBucket(now), mood: effectiveMood, recent: recentConversation(6) },
        lastChatModel,
      );
      if (res.ok) {
        log(process.env.LILY_LOG_CONTENT ? 'spontaneous: ' + res.text : 'spontaneous line delivered (' + res.text.length + ' chars) [content logging off]');
        sendAnnouncement(res.text, 'spontaneous');
        spontState.ambientCount += 1;
        spontState.nextAmbientAt = Date.now() + (5 + Math.random() * 5) * 60000;
        saveSpontState();
      } else {
        // SKIP: she had nothing to say. Try again in 10-20 min (cap untouched).
        spontState.nextAmbientAt = Date.now() + (10 + Math.random() * 10) * 60000;
        saveSpontState();
      }
    }
  } catch (e) {
    // Model/transport trouble: back off quietly, never spam.
    spontState.followUpRetryAt = Date.now() + 30 * 60000;
    spontState.nextAmbientAt = Date.now() + 15 * 60000;
    saveSpontState();
    log('spontaneous skipped (' + ((e && e.message) || e) + ')');
  } finally {
    spontaneousInFlight = false;
  }
}

setInterval(() => { maybeSpontaneous().catch(() => {}); }, 60000);

// ---------------------------------------------------------------------------
// Personality window (the desktop's Prompt box). Same file the phone edits —
// data/persona.json — honored by /api/chat and llama.js alike. No backend
// needed: main.js reads/writes the file directly with the backend's exact
// validation rules. F2: the save log carries char counts, never words.
// ---------------------------------------------------------------------------
let personalityWin = null;
// ---- Cast picker window (who are you talking to?) ---------------------------
let castWin = null;
let launchPickerPending = false;
function openCastPicker() {
  if (castWin && !castWin.isDestroyed()) { if (!TEST_HIDDEN) { castWin.show(); castWin.focus(); } return; }
  castWin = new BrowserWindow({
    width: 780, height: 620, resizable: false, minimizable: false, maximizable: false, show: false,
    backgroundColor: '#1b1530', title: "Who are you talking to?",
    webPreferences: { preload: path.join(__dirname, 'cast-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  try { castWin.setMenuBarVisibility(false); } catch (e) {}
  castWin.once('ready-to-show', () => { if (castWin && !TEST_HIDDEN) castWin.show(); });
  castWin.on('closed', () => {
    castWin = null;
    if (launchPickerPending) {
      // Closed without picking: just reveal the last active friend as before.
      launchPickerPending = false;
      if (!TEST_HIDDEN) {
        try { if (win && !win.isDestroyed()) { win.showInactive(); win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver'); } } catch (e) {}
        try { showChatWindow(); } catch (e) {}
      }
    }
  });
  castWin.loadURL(APP_ORIGIN + '/cast.html');
}

function openPersonalityWindow() {
  if (personalityWin && !personalityWin.isDestroyed()) {
    personalityWin.show();
    personalityWin.focus();
    return;
  }
  const personalityUrl = `${APP_ORIGIN}/personality.html`;
  personalityWin = new BrowserWindow({
    width: 440,
    height: 640,
    title: 'Their personality',
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'personality-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // Review F16: explicit, matching the main + chat windows
    },
  });
  // Local page only: no popups, no navigation away from this file.
  personalityWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  personalityWin.webContents.on('will-navigate', (e, url) => {
    if (String(url) !== personalityUrl) e.preventDefault();
  });
  personalityWin.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`personality did-fail-load ${code} ${desc} ${url}`);
  });
  personalityWin.loadURL(personalityUrl);
  personalityWin.on('closed', () => { personalityWin = null; });
}

// ---------------------------------------------------------------------------
// Remind-me clipboard window (the desktop's side of the shared notes file —
// data/clipboard.json, the same one the phone's panel edits and the chat
// reads via /api/chat). main.js reads/writes the file directly over a
// two-call bridge; F2: counts only in the log, never note text.
// ---------------------------------------------------------------------------
let clipboardWin = null;
function openClipboardWindow() {
  if (clipboardWin && !clipboardWin.isDestroyed()) {
    clipboardWin.show();
    clipboardWin.focus();
    return;
  }
  const clipboardUrl = `${APP_ORIGIN}/clipboard.html`;
  clipboardWin = new BrowserWindow({
    width: 460,
    height: 520,
    title: 'Remind-me clipboard',
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'clipboard-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // Review F16: explicit, matching the main + chat windows
    },
  });
  // Local page only: no popups, no navigation away from this file.
  clipboardWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  clipboardWin.webContents.on('will-navigate', (e, url) => {
    if (String(url) !== clipboardUrl) e.preventDefault();
  });
  clipboardWin.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`clipboard did-fail-load ${code} ${desc} ${url}`);
  });
  clipboardWin.loadURL(clipboardUrl);
  clipboardWin.on('closed', () => { clipboardWin = null; });
}

const CLIPBOARD_FILE = path.join(DATA_DIR, 'clipboard.json');
const MAX_CLIP_NOTES = 100;
const MAX_CLIP_CHARS = 500;
function readClipboardFile() {
  try {
    const c = JSON.parse(fs.readFileSync(CLIPBOARD_FILE, 'utf8'));
    if (c && Array.isArray(c.notes)) {
      return c.notes.filter((n) => typeof n === 'string' && n.trim())
        .map((n) => n.trim().slice(0, MAX_CLIP_CHARS)).slice(0, MAX_CLIP_NOTES);
    }
  } catch (e) { /* first run */ }
  return [];
}

function quitApp() {
  isQuitting = true;
  stopDragTimer();
  app.quit();
}

// ---------------------------------------------------------------------------
// Drag handling: main process polls the cursor so dragging keeps working even
// when the pointer races ahead of the small window.
// ---------------------------------------------------------------------------
function stopDragTimer() {
  if (dragTimer) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
}

function beginDrag() {
  if (!win) return;
  const cursor = screen.getCursorScreenPoint();
  const b = win.getBounds();
  dragOffX = cursor.x - b.x;
  dragOffY = cursor.y - b.y;
  dragging = true;
  log('drag start at ' + Math.round(cursor.x) + ',' + Math.round(cursor.y));
  stopDragTimer();
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    win.setPosition(Math.round(p.x - dragOffX), Math.round(p.y - dragOffY), false);
  }, 16);
}

function finishDrag() {
  stopDragTimer();
  if (dragging) {
    dragging = false;
    if (win && !win.isDestroyed()) {
      const [x, y] = win.getPosition();
      log('drag end -> ' + x + ',' + y);
      settings.x = x;
      settings.y = y;
      saveSettings();
      log(`dragged -> ${x},${y}`);
    }
  }
  // After a drag the cursor is still over her; keep the window clickable.
  if (win && !win.isDestroyed()) {
    win.setIgnoreMouseEvents(false);
    interactive = true;
  }
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.on('pet:set-interactive', (_event, value) => {
    if (!win || win.isDestroyed() || dragging) return;
    const next = !!value;
    if (next === interactive) return;
    interactive = next;
    log('interactive -> ' + next);
    win.setIgnoreMouseEvents(!interactive, { forward: true });
  });

  ipcMain.on('pet:drag-start', () => beginDrag());
  ipcMain.on('pet:drag-end', () => finishDrag());

  ipcMain.on('pet:show-menu', () => {
    if (win && !win.isDestroyed()) showContextMenu();
  });

  ipcMain.on('pet:shortcut', (_event, action) => {
    if (action === 'bigger') stepScale(+1);
    else if (action === 'smaller') stepScale(-1);
    else if (action === 'reset-scale') applyScale(DEFAULT_SCALE);
  });

  // Custom size mode: Ctrl + wheel over the avatar.
  ipcMain.on('pet:custom-scale', (_event, direction) => customScaleBy(direction));

  // Orbiting mode: renderer reads the saved state synchronously at startup and
  // reports the new turn angle after each hand drag.
  ipcMain.on('pet:orbit-get', (event) => {
    event.returnValue = {
      enabled: settings.mode === 'orbiting',
      yaw: Number.isFinite(Number(settings.orbitYaw)) ? Number(settings.orbitYaw) : 0,
      headYaw: Number.isFinite(Number(settings.headYaw)) ? Number(settings.headYaw) : 0,
      headPitch: Number.isFinite(Number(settings.headPitch)) ? Number(settings.headPitch) : 0,
    };
  });

  // VRM avatar persistence: renderer reads the saved avatar synchronously at
  // startup so it loads your last-picked model instead of always the default.
  ipcMain.on('pet:get-saved-vrm', (event) => {
    event.returnValue = '/assets/avatars/' + currentVrm;
  });

  // Head turn (orbit mode): renderer sends yaw/pitch in radians.
  ipcMain.on('pet:head-set', (_event, yaw, pitch) => {
    if (!win || win.isDestroyed()) return;
    const y = Number.isFinite(Number(yaw)) ? Number(yaw) : 0;
    const p = Number.isFinite(Number(pitch)) ? Number(pitch) : 0;
    settings.headYaw = Math.round(y * 10000) / 10000;
    settings.headPitch = Math.round(p * 10000) / 10000;
    saveSettings();
    log('head yaw ' + Math.round((settings.headYaw * 180 / Math.PI) * 10) / 10 + ' deg, pitch ' + Math.round((settings.headPitch * 180 / Math.PI) * 10) / 10 + ' deg');
  });

  ipcMain.on('pet:orbit-yaw-set', (_event, yaw) => {
    const v = Number(yaw);
    if (!Number.isFinite(v)) return;
    settings.orbitYaw = Math.round(v * 10000) / 10000;
    saveSettings();
  });

  ipcMain.on('pet:chat', async (_event, payload) => {
    try {
      const reply = await generateReply(payload.messages, payload.model);
      sendCommand({ type: 'chat-reply', messages: [...payload.messages, { role: 'assistant', text: reply }] });
    } catch (err) {
      log('chat failed: ' + (err && err.message));
      sendCommand({
        type: 'chat-reply',
        messages: [...payload.messages, { role: 'assistant', text: 'Sorry, I could not reach the model.' }],
      });
    }
  });

  // Allow the preload's sendCommand (used by tests/debug) to reach the renderer.
  ipcMain.on('pet:command', (_event, cmd) => {
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('pet:command', cmd); } catch (e) {}
    }
  });

  ipcMain.on('pet:ready', (_event, info) => {
    avatarReady = true;
    lastRenderInfo = String(info || '');
    log('avatar ready: ' + lastRenderInfo);
    // Restore Free Spirit mode across restarts if it was left on.
    if (settings.freeSpirit) sendCommand({ type: 'free-spirit', enabled: true });
    // Apply the saved lighting multiplier once the renderer is ready.
    sendCommand({ type: 'light-scale', value: settings.lightScale });
    // Give the avatar window the current voice/mute state (giggle SFX).
    pushVoiceStateToPet();
    // Desk Drawer props + Mochi/Lumi roommates state.
    pushDeskConfig();
    checkGreetingReady();
    listModels().then((models) => sendCommand({ type: 'models', paths: models }))
      .catch((err) => log('listModels (on ready) failed: ' + (err && err.message)));
  });

  ipcMain.on('pet:failed', (_event, message) => {
    log('avatar failed: ' + message);
  });

  ipcMain.on('pet:log', (_event, message) => {
    log(message);
  });

  // Send text from the avatar window's `window.lily.sendMessage` to the chat panel.
  ipcMain.on('pet:chat-window-send', (_event, text) => {
    if (chatWin && !chatWin.isDestroyed()) {
      chatWin.webContents.send('chat:send-text', String(text || ''));
    }
  });

  // ---- Floating chat window IPC ----
  // --- Persona (the personality window's bridge) -----------------------------
  // Same validation rules as the backend's /api/persona, same file, same
  // defaults — so the phone and the desktop can never disagree about who she is.
  ipcMain.handle('persona:load', async () => {
    let p = { prompt: '', temperature: 0.78, numCtx: 4096, character: activeCharacter };
    try {
      const raw = JSON.parse(fs.readFileSync(store.charFile(activeCharacter, 'persona'), 'utf8').replace(/^\uFEFF/, ''));
      if (raw && typeof raw === 'object') {
        p = {
          prompt: normalizeAddon(typeof raw.prompt === 'string' ? raw.prompt : ''),
          temperature: Number.isFinite(raw.temperature) ? Math.max(0, Math.min(2, raw.temperature)) : 0.78,
          numCtx: [2048, 4096, 8192].includes(raw.numCtx) ? raw.numCtx : 4096,
          character: activeCharacter,
        };
      }
    } catch (e) { /* first run or corrupt file: defaults */ }
    return { ...p, characterName: characterInfo().name, example: ADDON_EXAMPLE };
  });
  ipcMain.handle('persona:save', async (_event, payload) => {
    const body = payload || {};
    let prompt = normalizeAddon(typeof body.prompt === 'string' ? body.prompt : '');
    if (prompt.length > 8000) prompt = prompt.slice(0, 8000);
    let temperature = null;
    const t = Number(body.temperature);
    if (body.temperature !== null && body.temperature !== undefined && body.temperature !== '' && Number.isFinite(t)) temperature = Math.max(0, Math.min(2, t));
    let numCtx = null;
    if ([2048, 4096, 8192].includes(Number(body.numCtx))) numCtx = Number(body.numCtx);
    try {
      const f = store.charFile(activeCharacter, 'persona');
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ prompt, temperature, numCtx }, null, 2) + '\n', 'utf8');
      log(`persona saved for ${activeCharacter} (${prompt.length} chars, temperature=${temperature}, numCtx=${numCtx}) [content logging off]`);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: 'Could not save the persona file.' };
    }
  });

  // --- Clipboard (the remind-me window's bridge) ------------------------------
  ipcMain.handle('clipboard:load', async () => ({ notes: readClipboardFile() }));
  ipcMain.handle('clipboard:save', async (_event, payload) => {
    const raw = payload && Array.isArray(payload.notes) ? payload.notes : [];
    const notes = raw.filter((n) => typeof n === 'string' && n.trim())
      .map((n) => n.trim().slice(0, MAX_CLIP_CHARS)).slice(0, MAX_CLIP_NOTES);
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CLIPBOARD_FILE, JSON.stringify({ notes, updatedAt: Date.now() }, null, 2) + '\n', 'utf8');
      log(`clipboard saved (${notes.length} note(s)) [content logging off]`);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: 'Could not save the clipboard.' };
    }
  });

  ipcMain.handle('chat:get-models', async () => {
    try {
      return await listModels();
    } catch (err) {
      log('chat listModels failed: ' + (err && err.message));
      return [];
    }
  });

  ipcMain.handle('chat:send', async (_event, payload) => {
    try {
      const p = payload || {};
      const messages = Array.isArray(p.messages) ? p.messages : [];
      if (messages.length === 0) return { ok: false, error: 'Message is required.' };
      const images = Array.isArray(p.images) ? p.images.filter((s) => typeof s === 'string' && s) : [];
      const info = await generateReplyInfo(messages, p.model || undefined, { images, character: activeCharacter, freeActions: !!p.freeActions });
      return { ok: true, reply: info.reply, modelUsed: info.modelUsed };
    } catch (err) {
      log('chat failed: ' + (err && err.message));
      return { ok: false, error: (err && err.message) || 'Could not reach the model.' };
    }
  });

  // Read an attached file (text/PDF/Word/images) sent as bytes from the chat
  // renderer. No file path is accepted here - only name + bytes.
  ipcMain.handle('chat:extract-attachment', async (_event, payload) => {
    const result = await extractAttachment(payload);
    if (result && result.ok && result.attachment) {
      const a = result.attachment;
      log('attachment read: ' + a.name + ' (' + a.kind + (a.kind === 'image' ? ' ' + a.width + 'x' + a.height : ', ' + a.chars + ' chars' + (a.truncated ? ', truncated' : '')) + ')');
    } else {
      log('attachment rejected: ' + ((result && result.error) || 'unknown error'));
    }
    return result;
  });

  ipcMain.on('chat:speaking', (_event, value) => {
    sendCommand({ type: 'speaking', value: !!value });
  });

  ipcMain.on('chat:log', (_event, message) => {
    log('[chat] ' + message);
  });

  ipcMain.on('chat:reset-position', () => resetChatPosition());

  // ---- Chat history persistence (data/chat-history.jsonl) ----
  ipcMain.on('chat:log-message', (_event, entry) => {
    try {
      const e = entry || {};
      const role = e.role === 'assistant' ? 'assistant' : 'user';
      const text = String(e.text == null ? '' : e.text).trim();
      if (!text) return;
      // Track conversation activity (for the spontaneous-speech "let the room
      // breathe" guard) and her current model (assistant replies carry it), so
      // follow-ups/musings are generated in the voice actually in use.
      lastChatActivityAt = Date.now();
      if (role === 'user') sendCommand({ type: 'steam' }); // desk mug steams when you send a message
      if (role === 'assistant' && e.model) lastChatModel = String(e.model);
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        role,
        text,
        files: Array.isArray(e.files) ? e.files.slice(0, 8).map((f) => String((f && f.name) || f).slice(0, 160)) : undefined,
      });
      fs.mkdirSync(DATA_DIR, { recursive: true });
      try { fs.mkdirSync(path.dirname(historyFile()), { recursive: true }); } catch (e0) {}
      // Rotate when the file gets big: keep the most recent lines only.
      try {
        if (fs.existsSync(historyFile()) && fs.statSync(historyFile()).size > HISTORY_MAX_BYTES) {
          const keep = fs.readFileSync(historyFile(), 'utf8').split('\n').filter(Boolean).slice(-HISTORY_KEEP_LINES);
          fs.writeFileSync(historyFile(), keep.join('\n') + '\n', 'utf8');
        }
      } catch (e2) { /* rotation is best-effort */ }
      fs.appendFileSync(historyFile(), line + '\n', 'utf8');
    } catch (err) {
      log('chat history log failed: ' + (err && err.message));
    }
  });

  ipcMain.handle('chat:load-history', async () => {
    try {
      const raw = fs.readFileSync(historyFile(), 'utf8');
      const out = [];
      for (const line of raw.split('\n').filter(Boolean).slice(-HISTORY_LOAD_LINES)) {
        try {
          const e = JSON.parse(line);
          if (e && (e.role === 'user' || e.role === 'assistant') && typeof e.text === 'string' && e.text.trim()) {
            out.push({ role: e.role, text: e.text, files: Array.isArray(e.files) ? e.files : [], ts: typeof e.ts === 'string' ? e.ts : '' });
          }
        } catch (e2) { /* skip corrupt lines */ }
      }
      return out;
    } catch (e) {
      return [];
    }
  });

  // ---- Automatic mood reactions (triggered from the chat window) ----
  ipcMain.on('chat:mood-react', (_event, mood) => { reactMood(mood); });
  // Voice + mute state from the chat window -> remember it and forward to the
  // avatar window (giggle SFX needs the selected voice and respects mute).
  ipcMain.on('chat:voice-state', (_event, payload) => {
    const p = payload || {};
    chatVoiceState = { voice: String(p.voice || ''), muted: !!p.muted, engine: String(p.engine || '') };
    pushVoiceStateToPet();
  });
  // ---- Extras panel prefs (keepsake-drawer button in chat): Desk Drawer + roommates ----
  ipcMain.handle('extras:get-prefs', async () => ({
    deskProps: settings.extras.deskProps.slice(),
    pets: { ...settings.extras.pets },
  }));
  ipcMain.handle('extras:set-prefs', async (_event, payload) => {
    const next = normalizeExtras(payload && typeof payload === 'object' ? payload : {});
    settings.extras = next;
    saveSettings();
    pushDeskConfig();
    log('extras prefs saved (desk props: ' + next.deskProps.length + ', pets: '
      + (next.pets.mochi ? 'mochi ' : '') + (next.pets.lumi ? 'lumi ' : '') + ')');
    return {
      ok: true,
      prefs: { deskProps: next.deskProps.slice(), pets: { ...next.pets } },
    };
  });

  // Clicking the desk lamp in the avatar window (or a pet) -> small main-side action.
  ipcMain.on('pet:desk-action', (_event, action) => {
    const a = String(action || '');
    if (a === 'lamp-cycle') cycleLampLighting();
  });

  // "Our Year with Lily": build the private offline HTML keepsake in data/ and
  // open it in the default viewer (same pattern as Open Diary).
  ipcMain.handle('keepsake:year', async () => {
    try {
      const { buildYearKeepsake } = require('./year-keepsake');
      const r = buildYearKeepsake({ dataDir: DATA_DIR, year: new Date().getFullYear() });
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(r.file, r.html, 'utf8');
      Promise.resolve(shell.openPath(r.file)).catch((err) => log('open keepsake failed: ' + err));
      log('year keepsake written (' + r.html.length + ' chars, ' + r.name + ')');
      return { ok: true, name: r.name };
    } catch (e) {
      log('year keepsake failed: ' + (e && e.message));
      return { ok: false, error: (e && e.message) || 'Could not build the keepsake.' };
    }
  });

  // Laugh words in a chat message -> ask the avatar window for a giggle.
  // Skipped when the voice engine is Off (giggles would load Chatterbox).
  ipcMain.on('chat:giggle', () => {
    if (chatVoiceState.muted || chatVoiceState.engine === 'off') return;
    const now = Date.now();
    if (now - lastChatGiggleAt < CHAT_GIGGLE_COOLDOWN_MS) return;
    lastChatGiggleAt = now;
    sendCommand({ type: 'giggle' });
  });
  ipcMain.on('chat:mood-settle', () => { moodSettle(); });

  // ---- Focus Mode / study timer (the clock lives in the main process) ----
  ipcMain.handle('study:get-state', async () => studyState());
  ipcMain.on('study:start', () => startStudy());
  ipcMain.on('study:pause', () => pauseStudy());
  ipcMain.on('study:resume', () => resumeStudy());
  ipcMain.on('study:reset', () => resetStudy());
  ipcMain.on('study:adjust', (_event, deltaMin) => adjustStudy(deltaMin));
  ipcMain.on('study:note', (_event, text) => {
    settings.studyNote = String(text == null ? '' : text).slice(0, 200);
    saveSettings();
  });
  ipcMain.on('study:set-minutes', (_event, cfg) => {
    const c = cfg || {};
    if (c.focusMin != null) settings.focusMin = clampStudyMin(c.focusMin, 25);
    if (c.breakMin != null) settings.breakMin = clampStudyMin(c.breakMin, 5);
    saveSettings();
    pushStudyState();
  });

  // ---- Custom voices folder ----
  // Offline fallback list of the voices folder (used by the chat window when the
  // backend proxy is offline): same shape as GET /api/voices.
  ipcMain.handle('voice:list', async () => {
    try {
      const exts = ['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac', '.mp4', '.webm', '.opus'];
      const files = fs.existsSync(VOICES_DIR) ? fs.readdirSync(VOICES_DIR).filter((f) => exts.includes(path.extname(f).toLowerCase())).sort() : [];
      const voices = files.map((f) => {
        const stem = path.basename(f, path.extname(f));
        const name = stem.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase()) || stem;
        return { id: f, name, engine: 'pockettts', ext: path.extname(f).slice(1).toLowerCase() };
      });
      return { voices };
    } catch (e) { return { voices: [] }; }
  });
  ipcMain.handle('voice:add', async () => {
    try { fs.mkdirSync(VOICES_DIR, { recursive: true }); } catch (e) {}
    const parent = (chatWin && !chatWin.isDestroyed()) ? chatWin : win;
    const result = await dialog.showOpenDialog(parent, {
      title: 'Add a custom voice clip',
      buttonLabel: 'Add voice',
      properties: ['openFile'],
      filters: [
        { name: 'Audio clips', extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'aac', 'mp4', 'webm', 'opus'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    try {
      const src = result.filePaths[0];
      let base = path.basename(src).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'voice';
      if (!path.extname(base)) base += path.extname(src) || '.wav';
      const fext = path.extname(base);
      const stem = path.basename(base, fext);
      let target = path.join(VOICES_DIR, base);
      let n = 2;
      while (fs.existsSync(target)) {
        target = path.join(VOICES_DIR, `${stem} (${n})${fext}`);
        n++;
      }
      await fs.promises.copyFile(src, target);
      const id = path.basename(target);
      const finalStem = path.basename(id, path.extname(id));
      const name = finalStem.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || 'My voice';
      log('voice added: ' + id);
      return { ok: true, id, name };
    } catch (err) {
      log('voice add failed: ' + (err && err.message));
      return { ok: false, error: (err && err.message) || 'Could not copy that voice clip.' };
    }
  });

  ipcMain.on('voice:open-folder', () => openVoicesFolder());

  // ---- Cast: picker + character switching + custom friends --------------------
  ipcMain.handle('character:get', async () => characterInfo());
  ipcMain.handle('character:list', async () => ({ active: activeCharacter, characters: characterList(), pickerOnLaunch: settings.castPickerOnLaunch !== false }));
  ipcMain.handle('character:choose', async (_event, id) => {
    if (!switchCharacter(id, { reveal: true })) return { ok: false };
    launchPickerPending = false;
    if (castWin && !castWin.isDestroyed()) castWin.close();
    return { ok: true };
  });
  ipcMain.handle('character:open-picker', async () => { openCastPicker(); return true; });
  ipcMain.handle('character:close-picker', async () => { if (castWin && !castWin.isDestroyed()) castWin.close(); return true; });
  ipcMain.handle('character:get-picker-on-launch', async () => settings.castPickerOnLaunch !== false);
ipcMain.handle('character:set-picker-on-launch', async (_event, on) => { settings.castPickerOnLaunch = !!on; saveSettings(); rebuildTrayMenu(); return settings.castPickerOnLaunch; });
  ipcMain.handle('character:pick-avatar', async () => {
    const parent = (castWin && !castWin.isDestroyed()) ? castWin : win;
    const r = await dialog.showOpenDialog(parent, { title: 'Choose an avatar for your friend', buttonLabel: 'Use this avatar', properties: ['openFile'], filters: [{ name: 'VRM avatars', extensions: ['vrm'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    const src = r.filePaths[0];
    return { ok: true, path: src, name: path.basename(src, path.extname(src)) };
  });
  ipcMain.handle('character:pick-voice', async () => {
    const parent = (castWin && !castWin.isDestroyed()) ? castWin : win;
    const r = await dialog.showOpenDialog(parent, { title: 'Choose a voice reference clip (5-30 s of clean speech)', buttonLabel: 'Use this voice clip', properties: ['openFile'], filters: [{ name: 'Audio clips', extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'aac'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
  });
  ipcMain.handle('character:save-custom', async (_event, payload) => {
    try {
      const p = payload || {};
      const name = String(p.name || '').trim().slice(0, 40);
      if (!name) return { ok: false, error: 'Please give your friend a name.' };
      const baseId = 'c-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16) || Date.now().toString(36));
      let finalId = baseId; let n = 2;
      while (CHARACTERS[finalId]) { finalId = baseId + '-' + (n++); }
      let avatar = null; let voice = null;
      if (p.avatarPath && fs.existsSync(p.avatarPath)) {
        const avatarDir = path.join(ASSETS_DIR, 'avatars'); fs.mkdirSync(avatarDir, { recursive: true });
        avatar = 'Custom-' + finalId + (path.extname(p.avatarPath) || '.vrm');
        await fs.promises.copyFile(p.avatarPath, path.join(avatarDir, avatar));
      }
      if (p.voicePath && fs.existsSync(p.voicePath)) {
        fs.mkdirSync(VOICES_DIR, { recursive: true });
        voice = 'custom-' + finalId + (path.extname(p.voicePath) || '.wav');
        await fs.promises.copyFile(p.voicePath, path.join(VOICES_DIR, voice));
      } else if (p.voiceExisting) {
        voice = String(p.voiceExisting);
      }
      const saved = store.saveCustomCharacter({ id: finalId, name, tagline: p.tagline || '', color: p.color || '#8b5cd6', flower: p.flower || 'star', personality: p.personality || '', avatar, voice });
      if (saved.ok) store.registerCustomCharacters();
      log('custom friend saved: ' + finalId + ' (avatar ' + (avatar || 'none') + ', voice ' + (voice || 'none') + ')');
      return saved;
    } catch (err) {
      log('custom friend save failed: ' + (err && err.message));
      return { ok: false, error: (err && err.message) || 'Could not save your friend.' };
    }
  });
  ipcMain.handle('character:delete-custom', async (_event, id) => {
    const k = String(id || '').trim().toLowerCase();
    const c = CHARACTERS[k];
    if (!c || !c.custom) return { ok: false, error: 'not a custom friend' };
    try { if (c.avatar) { const f = path.join(ASSETS_DIR, 'avatars', c.avatar); if (fs.existsSync(f)) fs.unlinkSync(f); } } catch (e) {}
    try { if (c.voice && String(c.voice).startsWith('custom-')) { const f = path.join(VOICES_DIR, c.voice); if (fs.existsSync(f)) fs.unlinkSync(f); } } catch (e) {}
    const r = store.deleteCustomCharacter(k);
    if (r.ok && activeCharacter === k) switchCharacter('lily', { reveal: false });
    return r;
  });
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.showInactive(); win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver'); }
    showChatWindow();
  });

  if (process.env.LILY_DEBUG_PORT) {
    app.commandLine.appendSwitch('remote-debugging-port', String(process.env.LILY_DEBUG_PORT));
  }

  app.whenReady().then(() => {
    registerAppProtocol();
    installNetworkLock();
    registerIpc();
    launchPickerPending = settings.castPickerOnLaunch !== false;
    createWindow();
    createChatWindow();
    createTray();
    if (launchPickerPending) openCastPicker();

    screen.on('display-removed', () => {
      if (win && !win.isDestroyed()) {
        const b = win.getBounds();
        if (!isVisibleOnSomeDisplay(b.x, b.y, b.width, b.height)) resetPosition();
      }
      if (chatWin && !chatWin.isDestroyed()) {
        const b = chatWin.getBounds();
        if (!isVisibleOnSomeDisplay(b.x, b.y, b.width, b.height)) resetChatPosition();
      }
    });
    screen.on('display-metrics-changed', () => {
      if (win && !win.isDestroyed() && !dragging) {
        const b = win.getBounds();
        const display = screen.getDisplayMatching(b);
        const pos = clampToWorkArea(b.x, b.y, b.width, b.height, display);
        if (pos.x !== b.x || pos.y !== b.y) {
          win.setPosition(pos.x, pos.y);
          settings.x = pos.x; settings.y = pos.y; saveSettings();
        }
      }
      if (chatWin && !chatWin.isDestroyed()) {
        const b = chatWin.getBounds();
        const display = screen.getDisplayMatching(b);
        const pos = clampToWorkArea(b.x, b.y, b.width, b.height, display);
        if (pos.x !== b.x || pos.y !== b.y) {
          chatWin.setPosition(pos.x, pos.y);
          settings.chatX = pos.x; settings.chatY = pos.y; saveSettings();
        }
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopDragTimer();
    if (chatBoundsTimer) { clearTimeout(chatBoundsTimer); chatBoundsTimer = null; }
    if (win && !win.isDestroyed()) {
      const [x, y] = win.getPosition();
      if (!dragging) { settings.x = x; settings.y = y; }
    }
    if (chatWin && !chatWin.isDestroyed()) {
      const b = chatWin.getBounds();
      settings.chatX = b.x;
      settings.chatY = b.y;
      settings.chatW = b.width;
      settings.chatH = b.height;
    }
    saveSettings();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
