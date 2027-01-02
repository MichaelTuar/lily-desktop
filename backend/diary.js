'use strict';

// Lily's diary (FUTURE IDEAS #12): one short line per day, in her own voice,
// appended to data/diary.md. Written by the backend at most once per day -
// piggybacked on the first memory-journal roll that has enough conversation
// to say something about. Purely local; the file is human-readable on purpose
// (right-click -> Open Diary opens it).
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');
const { supportsThinking, stripThinkingLeak } = require('./thinking');
const store = require('./character-store');
const { CHARACTERS, normalizeCharacter } = require('./characters');

const ROOT = path.resolve(__dirname, '..');
const DIARY_FILE = process.env.LILY_DIARY_FILE
  ? path.resolve(process.env.LILY_DIARY_FILE)
  : path.join(ROOT, 'data', 'diary.md');
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
// Per-character diary lives in data/characters/<id>/diary.md (LILY_DIARY_FILE still overrides for tests).
function diaryFile(character) {
  if (process.env.LILY_DIARY_FILE) return path.resolve(process.env.LILY_DIARY_FILE);
  return store.charFile(normalizeCharacter(character), 'diary');
}
function diaryHeader(character) {
  const nm = (CHARACTERS[normalizeCharacter(character)] && CHARACTERS[normalizeCharacter(character)].name) || 'Lily';
  return '# ' + nm + "'s Diary\n\n(one line per day, in their own words)\n";
}
const DIARY_HEADER = diaryHeader('lily');

function dayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function hasEntryFor(dateStr, character) {
  try {
    return fs.readFileSync(diaryFile(character), 'utf8').includes('## ' + dateStr);
  } catch (e) {
    return false;
  }
}

function appendEntry(dateStr, line, character) {
  const f = diaryFile(character);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let text = '';
  try { text = fs.readFileSync(f, 'utf8'); } catch (e) { /* first entry */ }
  if (!text) text = diaryHeader(character);
  text += '\n## ' + dateStr + '\n' + line + '\n';
  fs.writeFileSync(f, text, 'utf8');
}

// Ask the local model for one diary line about the conversation. Called at
// most once per day from the journal endpoint; failures are non-fatal.
async function writeDiaryEntry(messages, model, character) {
  const charKey = normalizeCharacter(character);
  const charName = (CHARACTERS[charKey] && CHARACTERS[charKey].name) || 'Lily';
  const today = dayKey();
  if (hasEntryFor(today, charKey)) return { wrote: false, reason: 'exists' };
  const convo = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
    .slice(-30)
    .map((m) => (m.role === 'user' ? 'User: ' : charName + ': ') + String(m.text).trim())
    .join('\n');
  if (!convo || convo.length < 300) return { wrote: false, reason: 'thin' };

  const prompt =
    'You are ' + charName + ', writing one line in your diary about today. Below is part '
    + 'of your conversation with the user today. In ONE or TWO short '
    + 'sentences, in your own casual voice (lowercase is fine, no asterisks, '
    + 'no emojis), jot what today was like - a moment, a mood, something the '
    + 'user said or did. Output ONLY the diary line, nothing else.\n\n'
    + 'Conversation:\n' + convo;

  const usedModel = model || 'gemma4:e4b';
  const payload = { model: usedModel, prompt, stream: false };
  if (await supportsThinking(usedModel, OLLAMA_URL)) payload.think = false;   // one diary line, no visible reasoning
  const res = await axios.post(
    OLLAMA_URL + '/api/generate',
    payload,
    { timeout: 120000 },
  );
  let line = stripThinkingLeak((res.data && res.data.response) || '').trim().replace(/\s+/g, ' ');
  line = line.replace(/^["'\s]+|["'\s]+$/g, '');
  // The model sometimes prefixes its own label ("lily's diary entry:") - the
  // file already says whose diary it is, so strip it.
  line = line.replace(new RegExp('^(' + charName.replace(/[^a-z0-9 ]/gi, '').replace(/\s+/g, '\\s+') + "'?s?\\s+diary\\s+(entry|line)|diary\\s+(entry|line)|" + charName.replace(/[^a-z0-9 ]/gi, '').replace(/\s+/g, '\\s+') + ')\\s*[:\\-,–]\\s*', 'i'), '').trim();
  line = line.slice(0, 300);
  if (!line) return { wrote: false, reason: 'empty' };
  appendEntry(today, line, charKey);
  console.log('[DIARY] wrote today\'s entry for ' + charKey + ' (' + line.length + ' chars).');
  return { wrote: true, line };
}

// Read the diary back as structured entries (newest first) for the chat
// Extras panel ("Reply to her diary" / Our Year keepsake). Tolerant of hand
// edits: anything that isn't a "## YYYY-MM-DD" heading is ignored, blank
// placeholder lines are skipped, and each entry is bounded.
function listDiaryEntries(character) {
  let raw = '';
  try { raw = fs.readFileSync(diaryFile(character), 'utf8'); } catch (e) { return []; }
  const entries = [];
  let cur = null;
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\s*$/);
    if (m) {
      if (cur && cur.text) entries.push(cur);
      cur = { date: m[1], lines: [] };
      continue;
    }
    if (!cur) continue;
    const t = line.trim();
    if (!t || /^\(one line per day/i.test(t)) continue;
    cur.lines.push(t);
    if (cur.lines.join(' ').length > 1200) break;
  }
  if (cur && cur.lines.length) entries.push({ date: cur.date, text: cur.lines.join(' ').slice(0, 1200) });
  return entries.reverse();
}

module.exports = { DIARY_FILE, diaryFile, writeDiaryEntry, hasEntryFor, dayKey, listDiaryEntries };