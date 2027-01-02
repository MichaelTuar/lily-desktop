'use strict';

// Shared "thinking model" helper (Qwen3.5 and co.).
// Ollama's chat template for these models opens a hidden reasoning block by
// default (`think` unset = on). That eats the reply budget and delays speech,
// and on the short helper calls (spontaneous musings, diary, memory journal)
// the raw reasoning ("Thinking Process: 1. *Analyze the Request ...") can leak
// straight into the visible text. Every /api/generate payload built for a model
// whose /api/show capabilities include 'thinking' gets `think: false`; every
// other model keeps the byte-identical payload it had before.
const axios = require('axios');

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const capsCache = new Map();
const CAPS_TTL_MS = 60 * 1000;

function baseOf(baseUrl) { return String(baseUrl || DEFAULT_OLLAMA_URL).replace(/\/+$/, ''); }

async function modelCapabilities(name, baseUrl) {
  const base = baseOf(baseUrl);
  const key = base + '|' + String(name || '');
  const hit = capsCache.get(key);
  if (hit && Date.now() - hit.at < CAPS_TTL_MS) return hit.caps;
  let caps = [];
  try {
    const res = await axios.post(`${base}/api/show`, { model: String(name || '') }, { timeout: 15000 });
    if (res.data && Array.isArray(res.data.capabilities)) caps = res.data.capabilities;
  } catch (e) {
    caps = [];
  }
  capsCache.set(key, { caps, at: Date.now() });
  return caps;
}

async function supportsThinking(name, baseUrl) {
  const caps = await modelCapabilities(name, baseUrl);
  return caps.includes('thinking');
}

// Safety net for models that still print their reasoning into the visible text
// (e.g. a GGUF whose template ignores `think: false`). Removes closed/unclosed
// <think> blocks and cuts the reply at a leaked "Thinking Process:" header or a
// numbered "1. *Analyze the Request" outline, keeping whatever answer came
// before it. Plain answers pass through untouched.
function stripThinkingLeak(raw) {
  let s = String(raw == null ? '' : raw);
  if (!s) return s;
  s = s.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, ' ');
  s = s.replace(/<think(?:ing)?>[\s\S]*$/i, ' ');
  const header = s.search(/\s(?:thinking process|thought process|reasoning)\s*:/i);
  if (header >= 0) s = s.slice(0, header);
  const outline = s.search(/\s1\.\s*\*{0,2}\s*(?:analyze|analysis|understand the request|identify)\b/i);
  if (outline >= 0) s = s.slice(0, outline);
  return s;
}

module.exports = { modelCapabilities, supportsThinking, stripThinkingLeak };
