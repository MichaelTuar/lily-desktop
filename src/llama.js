// Local GGUF chat backend using Ollama's HTTP API (localhost only).
// No network beyond 127.0.0.1.
//
// System prompt = backend/characters.js (guardrail + baked character sheet +
// the person's add-ons + roleplay rule) - the SAME layered builder the backend
// uses, so the direct bridge path can never drift from /api/chat.

// Durable memory facts (data/memory.json) - shared module with the backend
// so both chat paths inject memories identically.
const { memoryBlock } = require('../backend/memory');
const { CHARACTERS, buildSystemPrompt, normalizeAddon, normalizeCharacter } = require('../backend/characters');
const store = require('../backend/character-store');
const { stripThinkingLeak } = require('../backend/thinking');

// Persona (data/persona.json): ONLY the person's add-on layer + sampling
// prefs (+ optional "character" key for which baked friend is active).
// Empty prompt = the full baked character answers. F2: never logged.
const fs = require('node:fs');
// Per-character add-on + sampling prefs: data/characters/<id>/persona.json
// (a legacy data/persona.json is migrated to Lily by character-store).
function loadPersona(character) {
  const charKey = normalizeCharacter(character);
  try {
    const p = JSON.parse(fs.readFileSync(store.charFile(charKey, 'persona'), 'utf8').replace(/^\uFEFF/, ''));
    return {
      prompt: (p && typeof p.prompt === 'string' && p.prompt.trim()) ? p.prompt.trim().slice(0, 8000) : '',
      temperature: (p && Number.isFinite(p.temperature)) ? Math.max(0, Math.min(2, p.temperature)) : null,
      numCtx: (p && [2048, 4096, 8192].includes(p.numCtx)) ? p.numCtx : null,
      character: charKey,
    };
  } catch (e) { return { prompt: '', temperature: null, numCtx: null, character: charKey }; }
}

const OLLAMA_URL = 'http://127.0.0.1:11434';
// F6 alignment (was gemma4:e4b - the 6.6 GB trap the backend review defused):
// this direct path must not default to the VRAM-thrashing model either.
// Same default as backend/server.js: lily-qwen35 (Qwen3.5-4B abliterated Q4_K_M).
const DEFAULT_MODEL = 'lily-qwen35:latest';

async function listModels() {
  const res = await fetch(OLLAMA_URL + '/api/tags');
  if (!res.ok) throw new Error('ollama tags failed: ' + res.status);
  const data = await res.json();
  return (data.models || []).map((m) => m.name);
}

// --- Vision capability lookup -------------------------------------------------
// Only some installed models can see images (e.g. gemma4:e4b, qwen3.5:4b).
// When images are attached to a chat with a text-only model selected, a
// vision-capable model is used for that reply instead of failing outright.
const capsCache = new Map();
const CAPS_TTL_MS = 60 * 1000;

async function modelCapabilities(name) {
  const key = String(name || '');
  const hit = capsCache.get(key);
  if (hit && Date.now() - hit.at < CAPS_TTL_MS) return hit.caps;
  let caps = [];
  try {
    const res = await fetch(OLLAMA_URL + '/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: key }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.capabilities)) caps = data.capabilities;
    }
  } catch (e) {
    caps = [];
  }
  capsCache.set(key, { caps, at: Date.now() });
  return caps;
}

async function hasVision(name) {
  const caps = await modelCapabilities(name);
  return caps.includes('vision');
}

async function resolveVisionModel(requested) {
  if (await hasVision(requested)) return requested;
  if (requested !== DEFAULT_MODEL && await hasVision(DEFAULT_MODEL)) return DEFAULT_MODEL;
  try {
    for (const name of await listModels()) {
      if (name === requested || name === DEFAULT_MODEL) continue;
      if (await hasVision(name)) return name;
    }
  } catch (e) {}
  return null;
}

// messages: [{role:'user'|'assistant', text}]
function buildPrompt(messages, options) {
  const opts = options || {};
  const charKey = normalizeCharacter(opts.character || store.readActiveCharacter());
  // Memory injection for the in-app bridge path, relevance-scored against the
  // latest user message ('' when nothing matches - or no facts exist yet).
  let lastUser = '';
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === 'user') { lastUser = String(list[i].text || ''); break; }
  }
  const mem = memoryBlock(lastUser, charKey);
  const persona = loadPersona(charKey);
  const addon = normalizeAddon(persona.prompt);
  const char = CHARACTERS[charKey] || CHARACTERS.lily;
  const conv = messages.map((m) => (m.role === 'user' ? 'User: ' : char.name + ': ') + m.text).join('\n');
  // Layered: honesty guardrail -> baked sheet -> add-ons -> roleplay rule.
  const sys = buildSystemPrompt(addon, charKey, { freeActions: !!opts.freeActions });
  return sys + (mem ? '\n\n' + mem : '') + '\n\n' + conv;
}

async function generateReplyInfo(messages, modelName, options = {}) {
  const images = Array.isArray(options.images)
    ? options.images.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, ''))
    : [];
  let model = modelName || DEFAULT_MODEL;
  if (images.length) {
    const visionModel = await resolveVisionModel(model);
    if (!visionModel) {
      throw new Error('The selected model cannot view images. Pick a vision-capable model.');
    }
    model = visionModel;
  }
  const charKey = normalizeCharacter(options.character || store.readActiveCharacter());
  const body = { model, prompt: buildPrompt(messages, { character: charKey, freeActions: !!options.freeActions }), stream: false };
  if (images.length) body.images = images;
  // Persona options: the same Imagination / Memory-span the phone's Prompt box sets.
  const persona = loadPersona(charKey);
  const opts = {};
  if (persona.temperature !== null) opts.temperature = persona.temperature;
  if (persona.numCtx !== null) opts.num_ctx = persona.numCtx;
  if (Object.keys(opts).length > 0) body.options = opts;
  // Same rule as backend/server.js: reply directly on thinking models (Qwen3.5
  // opens a hidden thinking block by default); other models never see `think`.
  if ((await modelCapabilities(model)).includes('thinking')) body.think = false;
  const res = await fetch(OLLAMA_URL + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('ollama generate failed: ' + res.status);
  const data = await res.json();
  // Safety net for any reasoning a model prints into the visible text despite think:false
  return { reply: stripThinkingLeak(data.response || '').trim(), modelUsed: model };
}

async function generateReply(messages, modelName, options = {}) {
  const info = await generateReplyInfo(messages, modelName, options);
  return info.reply;
}

module.exports = { listModels, generateReply, generateReplyInfo, resolveVisionModel, buildPrompt, loadPersona, DEFAULT_MODEL };
