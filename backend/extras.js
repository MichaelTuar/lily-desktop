'use strict';

// Local "extras" data store for the chat Extras panel. Everything here is
// small, plain JSON on this PC (data/, gitignored) — never uploaded, never
// logged with content (F2: counts only). Every file path has an env override
// (LILY_*_FILE) so the security suite can point at temp files and never touch
// real notes, keepsakes or reading progress.
//
//   notes.json      sticky-note layer: gentle notes + open loops + routines
//                   state + today's "done" log (recall for the evening routine)
//   sketchbook.json Lily's doodles: [{ id, caption, ts }] (ids are an allowlist)
//   keepsakes.json  Question Jar answers + replies to her diary entries
//   reading.json    "Read with me" document + bookmark (one doc at a time)
//
// The Remind-me clipboard (data/clipboard.json) stays owned by server.js /
// main.js; the notes routes here read/clean it through small callbacks so the
// single source of truth for reminders does not move.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function envFile(envName, fallback) {
  return process.env[envName] ? path.resolve(process.env[envName]) : path.join(ROOT, 'data', fallback);
}

const NOTES_FILE = envFile('LILY_NOTES_FILE', 'notes.json');
const SKETCH_FILE = envFile('LILY_SKETCH_FILE', 'sketchbook.json');
const KEEPSAKES_FILE = envFile('LILY_KEEPSAKES_FILE', 'keepsakes.json');
const READING_FILE = envFile('LILY_READING_FILE', 'reading.json');

// ---------------------------------------------------------------------------
// Small shared helpers (pure, testable)
// ---------------------------------------------------------------------------
function localDayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function cleanLine(raw, max) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanBlock(raw, max) {
  // Multi-line text (reading material, jar answers, diary replies): keep
  // newlines, drop control characters, bound the length.
  return String(raw == null ? '' : raw)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (raw && raw.trim()) return JSON.parse(raw);
  } catch (e) { /* first run or unreadable: fall back */ }
  return fallback;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function makeId(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
}

function clampInt(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// ---------------------------------------------------------------------------
// Doodles: the allowlist shared with src/renderer/doodles.js. A doodle is
// stored by id only — the renderer draws it procedurally as inline SVG, so
// there is no user HTML/SVG anywhere in this data path (CSP-safe, XSS-safe).
// ---------------------------------------------------------------------------
const DOODLE_IDS = ['rain', 'heart', 'cat', 'coffee', 'us', 'star', 'moon', 'flower', 'book', 'cloud', 'sun', 'leaf', 'tea'];

// The tiny system-field note that teaches Lily the [DOODLE: id] sticker tag.
// Deliberately avoids the words "Reminder protocol"/"Private reference" so it
// never collides with the gated clipboard block.
const DOODLE_PROTOCOL = 'Doodle stickers: when a warm or playful reply would be sweeter with a tiny hand-drawn sketch, '
  + 'end it with [DOODLE: id] where id is one of ' + DOODLE_IDS.join(', ') + '. '
  + 'Use at most one per reply and only when it genuinely fits; never explain the tag.';

// ---------------------------------------------------------------------------
// Notes store: gentle notes, open loops, routines state, done log
// ---------------------------------------------------------------------------
const MAX_GENTLE = 40;
const MAX_LOOPS = 40;
const MAX_DONE_LOG = 200;
const MAX_NOTE_CHARS = 200;

function defaultNotes() {
  return { gentle: [], loops: [], routines: { day: '', morning: false, evening: false }, done: [] };
}

function loadNotes() {
  const raw = readJson(NOTES_FILE, null);
  const base = defaultNotes();
  if (!raw || typeof raw !== 'object') return base;
  const list = (arr) => (Array.isArray(arr) ? arr : []);
  base.gentle = list(raw.gentle)
    .filter((n) => n && typeof n.text === 'string' && n.text.trim())
    .map((n) => ({ id: String(n.id || makeId('g')), text: cleanLine(n.text, MAX_NOTE_CHARS), createdAt: Number(n.createdAt) || 0 }))
    .slice(-MAX_GENTLE);
  base.loops = list(raw.loops)
    .filter((n) => n && typeof n.text === 'string' && n.text.trim())
    .map((n) => ({
      id: String(n.id || makeId('l')),
      text: cleanLine(n.text, MAX_NOTE_CHARS),
      createdAt: Number(n.createdAt) || 0,
      status: n.status === 'done' || n.status === 'dropped' ? n.status : 'open',
      doneAt: Number(n.doneAt) || 0,
    }))
    .slice(-MAX_LOOPS);
  const rt = raw.routines && typeof raw.routines === 'object' ? raw.routines : {};
  base.routines = {
    day: typeof rt.day === 'string' ? rt.day.slice(0, 10) : '',
    morning: rt.morning === true,
    evening: rt.evening === true,
  };
  base.done = list(raw.done)
    .filter((d) => d && typeof d.text === 'string' && d.text.trim())
    .map((d) => ({ text: cleanLine(d.text, MAX_NOTE_CHARS), at: Number(d.at) || 0 }))
    .slice(-MAX_DONE_LOG);
  return base;
}

function saveNotes(store) {
  writeJson(NOTES_FILE, store);
}

function openLoops(store) {
  return (store.loops || []).filter((l) => l.status === 'open');
}

function addGentleNote(text) {
  const t = cleanLine(text, MAX_NOTE_CHARS);
  if (!t) return null;
  const store = loadNotes();
  const item = { id: makeId('g'), text: t, createdAt: Date.now() };
  store.gentle.push(item);
  if (store.gentle.length > MAX_GENTLE) store.gentle = store.gentle.slice(-MAX_GENTLE);
  saveNotes(store);
  return item;
}

// Open loops: things the user mentioned are coming up ("interview Tuesday").
// The model proposes them with a [LOOP: ...] marker; they are capped, deduped
// against open loops, and never executed — plain text only.
function addLoop(text) {
  const t = cleanLine(text, MAX_NOTE_CHARS);
  if (!t) return null;
  const store = loadNotes();
  const key = t.toLowerCase();
  const dup = openLoops(store).find((l) => l.text.toLowerCase() === key);
  if (dup) return dup;
  const item = { id: makeId('l'), text: t, createdAt: Date.now(), status: 'open', doneAt: 0 };
  store.loops.push(item);
  if (store.loops.length > MAX_LOOPS) store.loops = store.loops.slice(-MAX_LOOPS);
  saveNotes(store);
  return item;
}

function recordDone(store, text) {
  const t = cleanLine(text, MAX_NOTE_CHARS);
  if (!t) return;
  store.done.push({ text: t, at: Date.now() });
  if (store.done.length > MAX_DONE_LOG) store.done = store.done.slice(-MAX_DONE_LOG);
}

// Act on a sticky note on the layer. `source` is clipboard | gentle | loop.
// Clipboard mutations are delegated to the callbacks so clipboard.json stays
// the single source of truth for reminders.
//   action: 'complete' (done, logged for recall) | 'dismiss' (removed, no log)
// Returns { ok, error?, removed?, text? }.
function actOnNote(body, clipboard) {
  const b = body && typeof body === 'object' ? body : {};
  const action = b.action === 'complete' ? 'complete' : b.action === 'dismiss' ? 'dismiss' : '';
  const source = b.source === 'clipboard' || b.source === 'gentle' || b.source === 'loop' ? b.source : '';
  if (!action || !source) return { ok: false, error: 'action and source are required.' };
  const store = loadNotes();

  if (source === 'clipboard') {
    const notes = clipboard && Array.isArray(clipboard.notes) ? clipboard.notes.slice() : [];
    const wanted = cleanLine(b.text, MAX_NOTE_CHARS);
    let idx = wanted ? notes.findIndex((n) => n === wanted) : -1;
    if (idx < 0 && wanted) idx = notes.findIndex((n) => n.toLowerCase() === wanted.toLowerCase());
    if (idx < 0) return { ok: false, error: 'Note not found.' };
    const [removed] = notes.splice(idx, 1);
    if (!clipboard.save(notes)) return { ok: false, error: 'Could not save the clipboard.' };
    if (action === 'complete') { recordDone(store, removed); saveNotes(store); }
    return { ok: true, source, text: removed };
  }

  if (source === 'gentle') {
    const id = String(b.id || '');
    let idx = store.gentle.findIndex((n) => n.id === id);
    if (idx < 0) idx = store.gentle.length - 1;
    if (idx < 0) return { ok: false, error: 'Note not found.' };
    const [removed] = store.gentle.splice(idx, 1);
    if (action === 'complete') recordDone(store, removed.text);
    saveNotes(store);
    return { ok: true, source, text: removed.text };
  }

  // loop
  const id = String(b.id || '');
  let idx = store.loops.findIndex((l) => l.id === id && l.status === 'open');
  if (idx < 0) idx = store.loops.findIndex((l) => l.status === 'open');
  if (idx < 0) return { ok: false, error: 'Loop not found.' };
  const loop = store.loops[idx];
  if (action === 'complete') {
    loop.status = 'done';
    loop.doneAt = Date.now();
    recordDone(store, loop.text);
  } else {
    loop.status = 'dropped';
  }
  saveNotes(store);
  return { ok: true, source, text: loop.text };
}

function doneTodayCount(store, now) {
  const start = new Date(now || Date.now());
  start.setHours(0, 0, 0, 0);
  const since = start.getTime();
  return (store.done || []).filter((d) => d.at >= since).length;
}

function notesSnapshot(clipboardNotes) {
  const store = loadNotes();
  const today = localDayKey();
  const routines = store.routines.day === today ? store.routines : { day: today, morning: false, evening: false };
  return {
    clipboard: Array.isArray(clipboardNotes) ? clipboardNotes : [],
    gentle: store.gentle,
    loops: openLoops(store),
    doneToday: doneTodayCount(store),
    routines: { morning: routines.morning, evening: routines.evening },
  };
}

// Routines: once per day per slot (morning / evening), claimed by the chat
// window when it opens. Purely local clock + notes; skippable (a slot that was
// claimed but dismissed stays quiet for the rest of that day — no guilt).
function claimRoutine(slot, clipboardNotes, now) {
  if (slot !== 'morning' && slot !== 'evening') return { ok: false, error: 'slot must be morning or evening' };
  const d = now || new Date();
  const today = localDayKey(d);
  const store = loadNotes();
  if (store.routines.day !== today) store.routines = { day: today, morning: false, evening: false };
  if (store.routines[slot]) return { ok: true, show: false, slot, day: today };
  store.routines[slot] = true;
  saveNotes(store);

  const clips = (Array.isArray(clipboardNotes) ? clipboardNotes : []).map((n) => cleanLine(n, MAX_NOTE_CHARS)).filter(Boolean);
  const loops = openLoops(store);
  const done = doneTodayCount(store, d);
  if (slot === 'morning') {
    const items = clips.concat(loops.map((l) => l.text)).slice(0, 3);
    let line = 'morning. what\'s one thing you want to get done today?';
    if (items.length) line += ' on your list: ' + items.join('; ') + '.';
    return {
      ok: true, show: true, slot, day: today, line,
      question: 'What\'s one thing you want to get done today?',
      notes: items, loops: loops.map((l) => l.text), doneToday: done,
    };
  }
  let line = 'how did today treat you?';
  if (done > 0) line += ' you got ' + done + (done === 1 ? ' note' : ' notes') + ' done today - nice.';
  if (loops.length) line += ' how did ' + loops[0].text + ' go?';
  line += ' want to tell me about it? i can jot a line in my diary.';
  return {
    ok: true, show: true, slot, day: today, line,
    question: 'How did today treat you?',
    notes: clips.slice(0, 3), loops: loops.map((l) => l.text), doneToday: done,
  };
}

// ---------------------------------------------------------------------------
// Sketchbook: Lily's doodles (id allowlist + short caption + timestamp)
// ---------------------------------------------------------------------------
const MAX_SKETCH = 120;
const MAX_CAPTION = 140;

function loadSketchbook() {
  const raw = readJson(SKETCH_FILE, null);
  const list = raw && Array.isArray(raw.doodles) ? raw.doodles : Array.isArray(raw) ? raw : [];
  return {
    doodles: list
      .filter((d) => d && DOODLE_IDS.includes(d.id))
      .map((d) => ({ id: d.id, caption: cleanLine(d.caption, MAX_CAPTION), ts: typeof d.ts === 'string' ? d.ts : '' }))
      .slice(-MAX_SKETCH),
  };
}

function addSketch(body) {
  const b = body && typeof body === 'object' ? body : {};
  const id = String(b.id || '');
  if (!DOODLE_IDS.includes(id)) return { ok: false, error: 'Unknown doodle.' };
  const store = loadSketchbook();
  const item = { id, caption: cleanLine(b.caption, MAX_CAPTION), ts: new Date().toISOString() };
  store.doodles.push(item);
  if (store.doodles.length > MAX_SKETCH) store.doodles = store.doodles.slice(-MAX_SKETCH);
  writeJson(SKETCH_FILE, store);
  return { ok: true, item, total: store.doodles.length };
}

// ---------------------------------------------------------------------------
// Keepsakes: Question Jar (one small question a day) + replies to her diary
// ---------------------------------------------------------------------------
const JAR_QUESTIONS = [
  'What made you smile today?',
  'What is something small you are looking forward to?',
  'What is one thing you did today that future-you will thank you for?',
  'Who crossed your mind today, and why?',
  'What is a sound you heard today that you liked?',
  'What is something you learned recently, even a tiny thing?',
  'What is one thing you would tell yesterday-you?',
  'What is a place you would like to sit quietly in for ten minutes?',
  'What is something you are proud of this week?',
  'What is a tiny comfort you are grateful for right now?',
  'What made you laugh recently?',
  'What is one thing you want to make time for this weekend?',
  'What is a song or sound that feels like home?',
  'What is something kind someone did for you lately?',
  'What is one thing you would like to let go of?',
  'What is a window view you would never get tired of?',
  'What is something you are curious about right now?',
  'What is one memory you wish you could step back into for a minute?',
  'What is a meal that always feels like a good day?',
  'What is one thing you want to say out loud today?',
  'What is something that felt hard but you got through?',
  'What is a small ritual that makes your day better?',
  'What is one thing you would like to create this month?',
  'What is something you noticed today that you usually walk past?',
  'What is a compliment you would genuinely give a friend right now?',
  'What is a question you wish someone would ask you?',
  'What is one thing you are better at than you were a year ago?',
  'What is a smell that brings back a good memory?',
  'What is one thing you want to remember about today?',
  'What is something you are saving for a rainy day, literally or not?',
  'What is a tiny win from this week?',
];

function jarQuestionForDay(day) {
  const key = String(day || localDayKey());
  let h = 0;
  for (let i = 0; i < key.length; i++) h = ((h * 31) + key.charCodeAt(i)) >>> 0;
  return JAR_QUESTIONS[h % JAR_QUESTIONS.length];
}

const MAX_JAR = 400;
const MAX_ANSWER_CHARS = 1000;
const MAX_REPLIES = 800;
const MAX_REPLY_CHARS = 1500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function defaultKeepsakes() {
  return { jar: [], replies: [] };
}

function loadKeepsakes() {
  const raw = readJson(KEEPSAKES_FILE, null);
  const base = defaultKeepsakes();
  if (!raw || typeof raw !== 'object') return base;
  base.jar = (Array.isArray(raw.jar) ? raw.jar : [])
    .filter((j) => j && DATE_RE.test(String(j.date || '')))
    .map((j) => ({
      date: String(j.date),
      question: cleanLine(j.question, 200) || jarQuestionForDay(j.date),
      answer: cleanLine(j.answer, MAX_ANSWER_CHARS),
      answeredAt: typeof j.answeredAt === 'string' ? j.answeredAt : '',
    }))
    .slice(-MAX_JAR);
  base.replies = (Array.isArray(raw.replies) ? raw.replies : [])
    .filter((r) => r && DATE_RE.test(String(r.date || '')) && typeof r.text === 'string' && r.text.trim())
    .map((r) => ({ date: String(r.date), text: cleanLine(r.text, MAX_REPLY_CHARS), ts: typeof r.ts === 'string' ? r.ts : '' }))
    .slice(-MAX_REPLIES);
  return base;
}

function saveKeepsakes(store) {
  writeJson(KEEPSAKES_FILE, store);
}

function jarToday(now) {
  const day = localDayKey(now);
  const store = loadKeepsakes();
  const hit = store.jar.find((j) => j.date === day);
  return {
    date: day,
    question: jarQuestionForDay(day),
    answer: hit ? hit.answer : '',
    answeredAt: hit ? hit.answeredAt : '',
  };
}

function answerJar(text, now) {
  const answer = cleanLine(text, MAX_ANSWER_CHARS);
  if (!answer) return { ok: false, error: 'Write a little something first.' };
  const day = localDayKey(now);
  const store = loadKeepsakes();
  const question = jarQuestionForDay(day);
  const existing = store.jar.find((j) => j.date === day);
  if (existing) {
    existing.answer = answer;
    existing.answeredAt = new Date().toISOString();
  } else {
    store.jar.push({ date: day, question, answer, answeredAt: new Date().toISOString() });
    if (store.jar.length > MAX_JAR) store.jar = store.jar.slice(-MAX_JAR);
  }
  saveKeepsakes(store);
  return { ok: true, today: jarToday(now) };
}

function saveDiaryReply(date, text) {
  const day = String(date || '');
  if (!DATE_RE.test(day)) return { ok: false, error: 'A valid entry date (YYYY-MM-DD) is required.' };
  const body = cleanLine(text, MAX_REPLY_CHARS);
  if (!body) return { ok: false, error: 'Write a reply first.' };
  const store = loadKeepsakes();
  const existing = store.replies.find((r) => r.date === day);
  if (existing) {
    existing.text = body;
    existing.ts = new Date().toISOString();
  } else {
    store.replies.push({ date: day, text: body, ts: new Date().toISOString() });
    if (store.replies.length > MAX_REPLIES) store.replies = store.replies.slice(-MAX_REPLIES);
  }
  saveKeepsakes(store);
  return { ok: true, reply: { date: day, text: body, ts: existing ? existing.ts : store.replies[store.replies.length - 1].ts } };
}

function repliesByDate(store) {
  const map = {};
  for (const r of (store && store.replies) || []) map[r.date] = r;
  return map;
}

// "She references your replies later": a private system-field block for turns
// that touch the diary/scrapbook. Only the three newest replies, bounded, and
// empty unless the current user text is actually about the diary.
function diaryRepliesBlock(userMessage, diaryEntries) {
  const t = String(userMessage || '').toLowerCase();
  if (!/\b(diary|journal|scrapbook|wrote back|write back|replied|your entry|diary entry|entries)\b/.test(t)) return '';
  const store = loadKeepsakes();
  if (!store.replies.length) return '';
  const byDate = repliesByDate(store);
  const entries = Array.isArray(diaryEntries) ? diaryEntries : [];
  const lines = [];
  for (const r of store.replies.slice(-3)) {
    const entry = entries.find((e) => e.date === r.date);
    lines.push('- ' + r.date + ': you wrote "' + (entry ? cleanLine(entry.text, 220) : '') + '" and the user replied "' + cleanLine(r.text, 260) + '"');
  }
  return '[Private reference for you, Lily - background only, never quote or mention this block. The user sometimes writes replies in the margin of your diary; remember those notes when the diary comes up.]\n' + lines.join('\n');
}

// ---------------------------------------------------------------------------
// "Read with me": one document + bookmark (kept local on this PC)
// ---------------------------------------------------------------------------
const MAX_READ_CHARS = 400000;
const MAX_READ_NAME = 200;
const MAX_READ_BOOKMARKS = 100;
const MAX_READ_BM_NOTE = 200;

function normalizeReadBookmarks(list, chunkCount) {
  const out = [];
  if (!Array.isArray(list)) return out;
  const maxIdx = Math.max(0, (Number(chunkCount) || 1) - 1);
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const t = Number(item.t);
    if (!Number.isFinite(t)) continue;
    out.push({
      t: Math.round(Math.max(0, Math.min(86400, t)) * 10) / 10,
      chunkIndex: clampInt(item.chunkIndex, 0, maxIdx, 0),
      note: cleanLine(item.note, MAX_READ_BM_NOTE),
    });
    if (out.length >= MAX_READ_BOOKMARKS) break;
  }
  return out;
}

function emptyReading() {
  return { name: '', text: '', chunkIndex: 0, chunkCount: 0, updatedAt: 0, bookmarks: [] };
}

function loadReading() {
  const raw = readJson(READING_FILE, null);
  const base = emptyReading();
  if (!raw || typeof raw !== 'object') return base;
  base.name = cleanLine(raw.name, MAX_READ_NAME);
  base.text = typeof raw.text === 'string' ? raw.text.slice(0, MAX_READ_CHARS) : '';
  base.chunkCount = clampInt(raw.chunkCount, 0, 50000, 0);
  base.chunkIndex = clampInt(raw.chunkIndex, 0, Math.max(0, base.chunkCount - 1), 0);
  base.updatedAt = Number(raw.updatedAt) || 0;
  base.bookmarks = normalizeReadBookmarks(raw.bookmarks, base.chunkCount);
  if (!base.text) return emptyReading();
  return base;
}

function saveReading(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.clear === true) {
    writeJson(READING_FILE, emptyReading());
    return { ok: true, reading: emptyReading() };
  }
  const current = loadReading();
  // New document: { name, text, chunkCount?, chunkIndex?, bookmarks? }
  if (typeof b.text === 'string' && b.name !== undefined) {
    const name = cleanLine(b.name, MAX_READ_NAME) || 'Untitled';
    const text = cleanBlock(b.text, MAX_READ_CHARS);
    if (!text) return { ok: false, error: 'That document has no readable text.' };
    const chunkCount = clampInt(b.chunkCount, 1, 50000, 1);
    const next = {
      name,
      text,
      chunkIndex: clampInt(b.chunkIndex, 0, chunkCount - 1, 0),
      chunkCount,
      updatedAt: Date.now(),
      bookmarks: normalizeReadBookmarks(b.bookmarks, chunkCount),
    };
    writeJson(READING_FILE, next);
    return { ok: true, reading: next };
  }
  if (!current.text) return { ok: false, error: 'No document is loaded yet.' };
  // Delete one timestamped bookmark note by index.
  if (b.deleteBookmark !== undefined) {
    const idx = Number(b.deleteBookmark);
    if (Number.isInteger(idx) && idx >= 0 && idx < current.bookmarks.length) {
      current.bookmarks.splice(idx, 1);
      current.updatedAt = Date.now();
      writeJson(READING_FILE, current);
    }
    return { ok: true, reading: current };
  }
  // Add a timestamped bookmark note: { bookmark: { t, chunkIndex, note } }
  if (b.bookmark && typeof b.bookmark === 'object') {
    const bm = b.bookmark;
    const maxIdx = Math.max(0, current.chunkCount - 1);
    const t = Number(bm.t);
    const entry = {
      t: Math.round(Math.max(0, Math.min(86400, Number.isFinite(t) ? t : 0)) * 10) / 10,
      chunkIndex: clampInt(bm.chunkIndex, 0, maxIdx, current.chunkIndex),
      note: cleanLine(bm.note, MAX_READ_BM_NOTE),
    };
    current.bookmarks.push(entry);
    if (current.bookmarks.length > MAX_READ_BOOKMARKS) {
      current.bookmarks = current.bookmarks.slice(-MAX_READ_BOOKMARKS);
    }
    current.updatedAt = Date.now();
    writeJson(READING_FILE, current);
    return { ok: true, reading: current };
  }
  // Auto-place bookmark update on the current document.
  current.chunkIndex = clampInt(b.chunkIndex, 0, Math.max(0, current.chunkCount - 1), current.chunkIndex);
  current.updatedAt = Date.now();
  writeJson(READING_FILE, current);
  return { ok: true, reading: current };
}

module.exports = {
  // paths
  NOTES_FILE, SKETCH_FILE, KEEPSAKES_FILE, READING_FILE,
  // helpers
  localDayKey, cleanLine, cleanBlock,
  // doodles
  DOODLE_IDS, DOODLE_PROTOCOL,
  // notes & routines
  loadNotes, notesSnapshot, addGentleNote, addLoop, actOnNote, claimRoutine, doneTodayCount,
  // sketchbook
  loadSketchbook, addSketch,
  // keepsakes
  JAR_QUESTIONS, jarQuestionForDay, jarToday, answerJar, loadKeepsakes, saveDiaryReply, repliesByDate, diaryRepliesBlock,
  // reading
  loadReading, saveReading,
};
