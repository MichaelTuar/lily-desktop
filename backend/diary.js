'use strict';

// Lily's diary (FUTURE IDEAS #12): one short line per day, in her own voice,
// appended to data/diary.md. Written by the backend at most once per day -
// piggybacked on the first memory-journal roll that has enough conversation
// to say something about. Purely local; the file is human-readable on purpose
// (right-click -> Open Diary opens it).
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');

const ROOT = path.resolve(__dirname, '..');
const DIARY_FILE = process.env.LILY_DIARY_FILE
  ? path.resolve(process.env.LILY_DIARY_FILE)
  : path.join(ROOT, 'data', 'diary.md');
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const DIARY_HEADER = "# Lily's Diary\n\n(one line per day, in her own words)\n";

function dayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function hasEntryFor(dateStr) {
  try {
    return fs.readFileSync(DIARY_FILE, 'utf8').includes('## ' + dateStr);
  } catch (e) {
    return false;
  }
}

function appendEntry(dateStr, line) {
  fs.mkdirSync(path.dirname(DIARY_FILE), { recursive: true });
  let text = '';
  try { text = fs.readFileSync(DIARY_FILE, 'utf8'); } catch (e) { /* first entry */ }
  if (!text) text = DIARY_HEADER;
  text += '\n## ' + dateStr + '\n' + line + '\n';
  fs.writeFileSync(DIARY_FILE, text, 'utf8');
}

// Ask the local model for one diary line about the conversation. Called at
// most once per day from the journal endpoint; failures are non-fatal.
async function writeDiaryEntry(messages, model) {
  const today = dayKey();
  if (hasEntryFor(today)) return { wrote: false, reason: 'exists' };
  const convo = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
    .slice(-30)
    .map((m) => (m.role === 'user' ? 'User: ' : 'Lily: ') + String(m.text).trim())
    .join('\n');
  if (!convo || convo.length < 300) return { wrote: false, reason: 'thin' };

  const prompt =
    'You are Lily, writing one line in your diary about today. Below is part '
    + 'of your conversation with the user today. In ONE or TWO short '
    + 'sentences, in your own casual voice (lowercase is fine, no asterisks, '
    + 'no emojis), jot what today was like - a moment, a mood, something the '
    + 'user said or did. Output ONLY the diary line, nothing else.\n\n'
    + 'Conversation:\n' + convo;

  const usedModel = model || 'gemma4:e4b';
  const res = await axios.post(
    OLLAMA_URL + '/api/generate',
    { model: usedModel, prompt, stream: false },
    { timeout: 120000 },
  );
  let line = String((res.data && res.data.response) || '').trim().replace(/\s+/g, ' ');
  line = line.replace(/^["'\s]+|["'\s]+$/g, '');
  // The model sometimes prefixes its own label ("lily's diary entry:") - the
  // file already says whose diary it is, so strip it.
  line = line.replace(/^(lily'?s?\s+diary\s+(entry|line)|diary\s+(entry|line)|lily)\s*[:\-,–]\s*/i, '').trim();
  line = line.slice(0, 300);
  if (!line) return { wrote: false, reason: 'empty' };
  appendEntry(today, line);
  console.log('[DIARY] wrote today\'s entry (' + line.length + ' chars).');
  return { wrote: true, line };
}

// Read the diary back as structured entries (newest first) for the chat
// Extras panel ("Reply to her diary" / Our Year keepsake). Tolerant of hand
// edits: anything that isn't a "## YYYY-MM-DD" heading is ignored, blank
// placeholder lines are skipped, and each entry is bounded.
function listDiaryEntries() {
  let raw = '';
  try { raw = fs.readFileSync(DIARY_FILE, 'utf8'); } catch (e) { return []; }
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

module.exports = { DIARY_FILE, writeDiaryEntry, hasEntryFor, dayKey, listDiaryEntries };