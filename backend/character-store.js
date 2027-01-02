// character-store.js - per-character data homes + custom (user-added) friends.
// One friend = one contact: every character gets their own folder
//   data/characters/<id>/  ->  chat-history.jsonl, memory.json, diary.md,
//                              spontaneous.json, study.json, persona.json, settings.json
// Built-in friends live in characters.js; user-added friends live in
//   data/custom-characters/<id>/character.json  (plus their avatar + voice copy)
// and are registered into the same roster at startup.
const fs = require('fs');
const path = require('path');
const { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER, normalizeCharacter } = require('./characters');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.LILY_DATA_DIR ? path.resolve(process.env.LILY_DATA_DIR) : path.join(ROOT, 'data');
const CHARS_DIR = path.join(DATA_DIR, 'characters');
const CUSTOM_DIR = path.join(DATA_DIR, 'custom-characters');

const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,23}$/;

// kind -> file name inside data/characters/<id>/
const KINDS = {
  history: 'chat-history.jsonl',
  memory: 'memory.json',
  diary: 'diary.md',
  spontaneous: 'spontaneous.json',
  study: 'study.json',
  persona: 'persona.json',
  settings: 'settings.json',
  toggles: 'toggles.json',
};
const LEGACY_FILES = [
  ['chat-history.jsonl', 'history'],
  ['memory.json', 'memory'],
  ['diary.md', 'diary'],
  ['spontaneous.json', 'spontaneous'],
  ['study.json', 'study'],
  ['persona.json', 'persona'],
];

function safeId(id) {
  const k = String(id == null ? '' : id).trim().toLowerCase();
  return SAFE_ID.test(k) ? k : null;
}

function charDir(id) {
  const k = safeId(id) || DEFAULT_CHARACTER;
  return path.join(CHARS_DIR, k);
}

// Absolute path of a per-character data file (kind = history | memory | diary |
// spontaneous | study | persona | settings | toggles). Creates nothing.
function charFile(id, kind) {
  ensureMigrated();
  const name = KINDS[kind];
  if (!name) throw new Error('unknown character data kind: ' + kind);
  return path.join(charDir(id), name);
}

function ensureCharDir(id) {
  const d = charDir(id);
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  return d;
}

// One-time migration: the old single files directly under data/ belonged to
// Lily (she was the only friend) -> move them into data/characters/lily/.
// Never overwrites an existing per-character file. Returns the moved names.
function migrateLegacy() {
  const moved = [];
  const lilyDir = charDir(DEFAULT_CHARACTER);
  for (const [legacyName, kind] of LEGACY_FILES) {
    const from = path.join(DATA_DIR, legacyName);
    const to = path.join(lilyDir, KINDS[kind]);
    try {
      if (!fs.existsSync(from) || fs.existsSync(to)) continue;
      fs.mkdirSync(lilyDir, { recursive: true });
      try { fs.renameSync(from, to); }
      catch (e) { fs.copyFileSync(from, to); try { fs.unlinkSync(from); } catch (e2) {} }
      moved.push(legacyName);
    } catch (e) { /* never block startup on migration */ }
  }
  return moved;
}

// Which character a legacy persona.json "character" key pointed at (used once
// during migration to pick the initial active character). '' when absent.
function legacyInitialCharacter() {
  for (const p of [path.join(DATA_DIR, 'persona.json'), path.join(charDir(DEFAULT_CHARACTER), KINDS.persona)]) {
    try {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
      const k = String((raw && raw.character) || '').trim().toLowerCase();
      if (k && CHARACTERS[k] && !CHARACTERS[k].hidden) return k;
    } catch (e) { /* next */ }
  }
  return '';
}

// Which friend is active right now: settings.json activeCharacter (validated),
// else a legacy persona.json "character" key, else Lily. main.js keeps its own
// settings object in sync with the same key.
function readActiveCharacter() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
    const k = String((raw && raw.activeCharacter) || '').trim().toLowerCase();
    if (k && CHARACTERS[k] && !CHARACTERS[k].hidden) return k;
  } catch (e) { /* no settings yet */ }
  const legacy = legacyInitialCharacter();
  return legacy || DEFAULT_CHARACTER;
}

// --- Custom (user-added) characters ------------------------------------------
// A custom friend's personality text is written by the user. It is wrapped in a
// small neutral sheet so the honesty guardrail + roleplay rule (the shared
// layers in characters.js) always sit on top of it.
function customSheet(name, text) {
  const clean = String(text == null ? '' : text).trim().slice(0, 6000);
  return `You are ${name}, a close friend hanging out on my desktop.
${clean}
Rules for speaking: stay in character as ${name}, speak naturally in short sentences with normal contractions, and never use emojis or bullet points. You are a real person hanging out - never mention being an AI, a virtual character, or a program.`;
}

const FLOWERS = ['rose', 'lily', 'clover', 'violet', 'iris', 'lotus', 'marigold', 'star', 'daisy', 'tulip'];

function listCustomRecords() {
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(CUSTOM_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch (e) { return out; }
  for (const d of dirs) {
    const id = safeId(d.name);
    if (!id || CHARACTERS[id]) continue; // never shadow a built-in friend
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(CUSTOM_DIR, id, 'character.json'), 'utf8').replace(/^\uFEFF/, ''));
      if (!raw || typeof raw !== 'object') continue;
      const name = String(raw.name || '').trim().slice(0, 40) || id;
      out.push({
        id,
        custom: true,
        name,
        color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#8b5cd6',
        flower: FLOWERS.includes(String(raw.flower || '')) ? String(raw.flower) : 'star',
        tagline: String(raw.tagline || '').trim().slice(0, 80) || 'Your own friend',
        voice: typeof raw.voice === 'string' && raw.voice ? raw.voice : null,
        avatar: typeof raw.avatar === 'string' && raw.avatar ? raw.avatar : null,
        sheet: customSheet(name, raw.personality || raw.sheet || ''),
        createdAt: raw.createdAt || '',
      });
    } catch (e) { /* skip broken custom entry */ }
  }
  return out;
}

// Register custom friends into the shared roster (in place, so every module
// that already required characters.js sees them).
function registerCustomCharacters() {
  const added = [];
  for (const rec of listCustomRecords()) {
    if (!CHARACTERS[rec.id]) {
      CHARACTERS[rec.id] = rec;
      if (!CHARACTER_ORDER.includes(rec.id)) CHARACTER_ORDER.push(rec.id);
      added.push(rec.id);
    }
  }
  return added;
}

// Create or update a custom friend record. File copies (avatar -> assets/avatars,
// voice -> voices/) are done by the caller (main process); this validates + writes.
function saveCustomCharacter(payload) {
  const p = payload || {};
  const id = safeId(p.id);
  if (!id) return { ok: false, error: 'invalid id' };
  if (['lily', 'noah', 'violet', 'iris', 'ren', 'oren', 'assistant'].includes(id)) return { ok: false, error: 'built-in friends cannot be replaced' };
  const name = String(p.name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'name is required' };
  const rec = {
    id,
    name,
    color: /^#[0-9a-fA-F]{6}$/.test(String(p.color || '')) ? String(p.color) : '#8b5cd6',
    flower: FLOWERS.includes(String(p.flower || '')) ? String(p.flower) : 'star',
    tagline: String(p.tagline || '').trim().slice(0, 80),
    personality: String(p.personality || p.sheet || '').trim().slice(0, 6000),
    voice: typeof p.voice === 'string' && p.voice ? p.voice : null,
    avatar: typeof p.avatar === 'string' && p.avatar ? p.avatar : null,
    createdAt: p.createdAt || new Date().toISOString(),
  };
  try {
    const dir = path.join(CUSTOM_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'character.json'), JSON.stringify(rec, null, 2) + '\n', 'utf8');
  } catch (e) { return { ok: false, error: 'could not save the friend: ' + (e && e.message) }; }
  CHARACTERS[id] = Object.assign({}, rec, { custom: true, sheet: customSheet(name, rec.personality) });
  if (!CHARACTER_ORDER.includes(id)) CHARACTER_ORDER.push(id);
  return { ok: true, id };
}

// Delete a custom friend. Their chat thread is kept in a trash folder.
function deleteCustomCharacter(id) {
  const k = safeId(id);
  if (!k || !CHARACTERS[k] || !CHARACTERS[k].custom) return { ok: false, error: 'not a custom friend' };
  const dir = path.join(CUSTOM_DIR, k);
  try {
    // archive the thread first (never nuked)
    const hist = charFile(k, 'history');
    if (fs.existsSync(hist)) {
      const trashDir = path.join(charDir(k), 'trash');
      fs.mkdirSync(trashDir, { recursive: true });
      fs.copyFileSync(hist, path.join(trashDir, 'chat-history-' + Date.now() + '.jsonl'));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { return { ok: false, error: 'could not delete the friend: ' + (e && e.message) }; }
  delete CHARACTERS[k];
  const i = CHARACTER_ORDER.indexOf(k); if (i >= 0) CHARACTER_ORDER.splice(i, 1);
  return { ok: true };
}

// Roster for the cast picker / phone API (no system sheets).
function listRoster() {
  return CHARACTER_ORDER.filter((id) => CHARACTERS[id] && !CHARACTERS[id].hidden).map((id) => {
    const c = CHARACTERS[id];
    return { id: c.id, name: c.name, color: c.color, flower: c.flower, tagline: c.tagline || '', voice: c.voice || null, avatar: c.avatar || null, locked: !!c.locked, custom: !!c.custom };
  });
}

// Run the one-time legacy migration as soon as any module needs character data.
let _migrated = null;
function ensureMigrated() { if (_migrated === null) _migrated = migrateLegacy(); return _migrated; }

module.exports = {
  ensureMigrated,
  DATA_DIR, CHARS_DIR, CUSTOM_DIR, KINDS, FLOWERS,
  safeId, charDir, charFile, ensureCharDir, migrateLegacy, legacyInitialCharacter,
  customSheet, listCustomRecords, registerCustomCharacters, saveCustomCharacter, deleteCustomCharacter, listRoster,
  readActiveCharacter, normalizeCharacter,
};
