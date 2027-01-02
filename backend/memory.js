'use strict';

// Local memory: data/memory.json holds durable facts distilled from past
// conversations by a local model. Everything stays on this PC - the only
// "cloud" is 127.0.0.1. Shared by the backend (/api/chat injection +
// /api/journal endpoint) and the in-app Ollama bridge (src/llama.js) so both
// chat paths behave identically.
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');
const { supportsThinking, stripThinkingLeak } = require('./thinking');
const store = require('./character-store');
const { CHARACTERS, normalizeCharacter } = require('./characters');

const ROOT = path.resolve(__dirname, '..');
const MEMORY_FILE = process.env.LILY_MEMORY_FILE
  ? path.resolve(process.env.LILY_MEMORY_FILE)
  : path.join(ROOT, 'data', 'memory.json');
// Per-character memory lives in data/characters/<id>/memory.json (LILY_MEMORY_FILE still overrides for tests).
function memFile(character) {
  if (process.env.LILY_MEMORY_FILE) return path.resolve(process.env.LILY_MEMORY_FILE);
  return store.charFile(normalizeCharacter(character), 'memory');
}
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const DEFAULT_JOURNAL_MODEL = process.env.OLLAMA_MODEL || 'gemma4:e4b';

const MAX_FACTS = 60;        // stored facts cap (newest kept)
const MAX_FACT_CHARS = 200;  // per-fact length cap
const INJECT_MAX_FACTS = 5;  // most matched facts per prompt
const DECAY_DAYS = 30;       // facts untouched this long are forgotten

// Common words that never count as a relevance match on their own.
const STOPWORDS = new Set(('the a an and or but if then else when while of to from in into for with about against ' +
  'between through during before after above below up down out off over under again further once here there all any ' +
  'both each few more most other some such no nor not only own same so than too very can will just should now i me my ' +
  'myself we our ours you your yours he him his she her hers it its they them their what which who whom this that ' +
  'these those am is are was were be been being have has had having do does did doing would shall may might must ' +
  'gonna wanna yeah yep yup nope ok okay hey hi hello thanks thank well um uh oh ah wow really actually basically ' +
  'literally thing things stuff lot lots much many know think thought tell said say ask asked want wanted need ' +
  'needed go goes going get gets got getting make makes made making take takes took one two time times day days ' +
  'today tonight morning night good bad nice new old first last next little big sure maybe please yes dont doesnt ' +
  'didnt cant wont wouldnt shouldnt isnt arent wasnt werent').split(' '));

function factTokens(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9']+/g) || [];
}

function readMemory(character) {
  try {
    const raw = JSON.parse(fs.readFileSync(memFile(character), 'utf8'));
    if (raw && Array.isArray(raw.facts)) return raw;
  } catch (e) { /* first run or unreadable: start empty */ }
  return { facts: [], updated: null };
}

function writeMemory(mem, character) {
  try {
    const f = memFile(character);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(mem, null, 2), 'utf8');
  } catch (e) {
    console.error('[MEMORY] could not write memory file:', e.message);
  }
}

// A short block injected into prompts - but ONLY with facts relevant to the
// current message (keyword overlap beyond stopwords). No match -> empty
// string -> the prompt is exactly what it would be with no memory at all.
// This is what keeps her from fixating on remembered topics: memory surfaces
// when the conversation touches it, the way a real person recalls things.
// She is her own person; memory is background, never the agenda.
function memoryBlock(currentMessage, character) {
  const facts = readMemory(character).facts;
  if (!facts.length) return '';
  const msgTokens = new Set(factTokens(currentMessage).filter((t) => !STOPWORDS.has(t)));
  if (!msgTokens.size) return '';
  const matched = facts
    .map((f) => ({
      text: f && f.text,
      overlap: factTokens(f && f.text).filter((t) => !STOPWORDS.has(t) && msgTokens.has(t)).length,
    }))
    .filter((x) => x.text && x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, INJECT_MAX_FACTS)
    .map((x) => String(x.text).trim());
  if (!matched.length) return '';
  return (
    '[Things you remember from past conversations - background context only. '
    + 'NEVER bring these up unless the user does; weave them in ONLY if the '
    + 'current conversation touches them; never quote, list, or mention this '
    + 'block directly.]\n'
    + matched.map((t) => '- ' + t).join('\n')
  );
}

// Extract a JSON array of facts from a model reply (defensive: models wrap
// JSON in prose or code fences sometimes).
function extractFacts(text) {
  const s = String(text || '');
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try {
    const arr = JSON.parse(s.slice(start, end + 1));
    if (!Array.isArray(arr)) return [];
    return arr
      .map((x) => (typeof x === 'string' ? x : (x && x.fact) || ''))
      .map((x) => String(x).replace(/\s+/g, ' ').trim().slice(0, MAX_FACT_CHARS))
      .filter((x) => x.length > 2)
      .slice(0, 5);
  } catch (e) {
    return [];
  }
}

// Organic memory upkeep (pure + testable): facts the current conversation
// still touches get reinforced (their clock resets - "needed to know");
// facts untouched for DECAY_DAYS or longer are forgotten. A person with a
// life does not recall everything forever - and neither does she.
function reinforceAndDecay(mem, convo) {
  const convoTokens = new Set(factTokens(convo).filter((t) => !STOPWORDS.has(t)));
  let reinforced = 0;
  for (const f of (mem && Array.isArray(mem.facts) ? mem.facts : [])) {
    const overlap = factTokens(f && f.text).filter((t) => !STOPWORDS.has(t) && convoTokens.has(t)).length;
    if (overlap > 0) { f.ts = new Date().toISOString(); reinforced += 1; }
  }
  const cutoff = Date.now() - DECAY_DAYS * 24 * 3600 * 1000;
  const kept = (mem.facts || []).filter((f) => {
    const t = Date.parse(f && f.ts);
    return !Number.isFinite(t) || t >= cutoff;
  });
  return { kept, reinforced, forgotten: (mem.facts || []).length - kept.length };
}

// Journal a session transcript: ask the local model for durable facts and
// merge them into memory.json (dedupe, cap). Returns {added, total}.
async function journalSession(messages, model, character) {
  const charKey = normalizeCharacter(character);
  const charName = (CHARACTERS[charKey] && CHARACTERS[charKey].name) || 'Lily';
  const convo = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
    .slice(-40)
    .map((m) => (m.role === 'user' ? 'User: ' : charName + ': ') + String(m.text).trim())
    .join('\n');
  if (!convo || convo.length < 80) return { added: 0, total: readMemory(charKey).facts.length };

  const prompt =
    'You extract durable memories from a conversation between a user and their '
    + 'desktop companion. From the conversation below, list the durable facts '
    + 'worth remembering in FUTURE conversations: the user\'s projects, studies, '
    + 'work, people, plans, preferences, ongoing struggles, important events, '
    + 'and anything the user asked to be remembered.\n'
    + 'Rules: output ONLY a JSON array of short strings (max 5 items, each under '
    + '200 characters, written in third person about the user, e.g. "Enjoys '
    + 'late-night racing games"). Only include facts EXPLICITLY stated in this '
    + 'conversation - never infer, generalize, or add context that was not said. '
    + 'Skip trivial or transient details (moods, weather, the topic of this very '
    + 'chat). If there is nothing durable, output '
    + '[].\n\nConversation:\n' + convo;

  const usedModel = model || DEFAULT_JOURNAL_MODEL;
  const payload = { model: usedModel, prompt, stream: false };
  if (await supportsThinking(usedModel, OLLAMA_URL)) payload.think = false;   // JSON-only answer, no visible reasoning
  const res = await axios.post(
    OLLAMA_URL + '/api/generate',
    payload,
    { timeout: 120000 },
  );
  const facts = extractFacts(stripThinkingLeak(res.data && res.data.response));

  const mem = readMemory(charKey);
  // Upkeep first: reinforce what this conversation still touches, forget
  // what has gone stale. She stores what is needed to know and forgets what
  // is not - unless the user keeps bringing it back.
  const upkeep = reinforceAndDecay(mem, convo);
  mem.facts = upkeep.kept;
  if (upkeep.forgotten) {
    console.log('[MEMORY] forgot ' + upkeep.forgotten + ' stale fact(s) untouched for ' + DECAY_DAYS + ' days.');
  }
  const seen = new Set(mem.facts.map((f) => String(f.text || '').toLowerCase().trim()));
  let added = 0;
  for (const text of facts) {
    const key = text.toLowerCase().trim();
    if (seen.has(key)) continue;
    seen.add(key);
    mem.facts.push({ text, ts: new Date().toISOString() });
    added += 1;
  }
  if (mem.facts.length > MAX_FACTS) mem.facts = mem.facts.slice(-MAX_FACTS);
  if (added) mem.updated = new Date().toISOString();
  writeMemory(mem, charKey);
  if (added) console.log('[MEMORY] journalled ' + added + ' new fact(s) for ' + charKey + '; ' + mem.facts.length + ' total.');
  return { added, total: mem.facts.length };
}

module.exports = { readMemory, memoryBlock, journalSession, reinforceAndDecay, MEMORY_FILE, memFile };