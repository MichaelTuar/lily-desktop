// Local GGUF chat backend using Ollama's HTTP API (localhost only).
// No network beyond 127.0.0.1.
const SYSTEM_PROMPT = 'You are Lily, a warm and curious companion. Keep replies short and conversational unless asked to go deeper. You are running entirely on the user\'s PC, offline.';

// Durable memory facts (data/memory.json) - shared module with the backend
// so both chat paths inject memories identically.
const { memoryBlock } = require('../backend/memory');

// Persona (data/persona.json): the user-defined personality — the SAME file the
// backend serves the phone from, so every path of Lily is the same person.
// Empty prompt = the built-in SYSTEM_PROMPT governs, exactly as before.
// F2: its content is never logged anywhere.
const fs = require('node:fs');
const path = require('node:path');
const PERSONA_FILE = path.join(__dirname, '..', 'data', 'persona.json');
function loadPersona() {
  try {
    const p = JSON.parse(fs.readFileSync(PERSONA_FILE, 'utf8'));
    return {
      prompt: (p && typeof p.prompt === 'string' && p.prompt.trim()) ? p.prompt.trim().slice(0, 8000) : '',
      temperature: (p && Number.isFinite(p.temperature)) ? Math.max(0, Math.min(2, p.temperature)) : null,
      numCtx: (p && [2048, 4096, 8192].includes(p.numCtx)) ? p.numCtx : null,
    };
  } catch (e) { return { prompt: '', temperature: null, numCtx: null }; }
}

const OLLAMA_URL = 'http://127.0.0.1:11434';
// F6 alignment (was gemma4:e4b — the 6.6 GB trap the backend review defused):
// this direct path must not default to the VRAM-thrashing model either.
const DEFAULT_MODEL = 'lily-g4b:latest';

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
function buildPrompt(messages) {
  // Memory injection for the in-app bridge path, relevance-scored against the
  // latest user message ('' when nothing matches - or no facts exist yet).
  let lastUser = '';
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === 'user') { lastUser = String(list[i].text || ''); break; }
  }
  const mem = memoryBlock(lastUser);
  const conv = messages.map((m) => (m.role === 'user' ? 'User: ' : 'Lily: ') + m.text).join('\n');
  // Persona: a written personality replaces the built-in SYSTEM_PROMPT; an empty
  // prompt leaves today's behavior untouched.
  const sys = loadPersona().prompt || SYSTEM_PROMPT;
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
  const body = { model, prompt: buildPrompt(messages), stream: false };
  if (images.length) body.images = images;
  // Persona options: the same Imagination / Memory-span the phone's Prompt box sets.
  const persona = loadPersona();
  const opts = {};
  if (persona.temperature !== null) opts.temperature = persona.temperature;
  if (persona.numCtx !== null) opts.num_ctx = persona.numCtx;
  if (Object.keys(opts).length > 0) body.options = opts;
  const res = await fetch(OLLAMA_URL + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('ollama generate failed: ' + res.status);
  const data = await res.json();
  return { reply: (data.response || '').trim(), modelUsed: model };
}

async function generateReply(messages, modelName, options = {}) {
  const info = await generateReplyInfo(messages, modelName, options);
  return info.reply;
}

module.exports = { listModels, generateReply, generateReplyInfo, resolveVisionModel, SYSTEM_PROMPT, DEFAULT_MODEL };
