'use strict';

// Local TTS service: talks to a Python engine over stdin/stdout (one JSON
// request per line, one JSON response per line). Engines:
//   - pockettts: the bundled PocketTTS worker (assets/voice-engine)
//   - chatterbox: Chatterbox Turbo (350M, pip package `chatterbox-tts`)
//   - chatterbox-nano: Chatterbox Nano (110M, same package, LILY_CHATTERBOX_NANO=1)
// Custom voices are audio clips in the `voices/` folder (5-15 s of one speaker).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const WORKER = path.join(__dirname, 'tts_worker.py');
const TTS_CHATTERBOX = path.join(__dirname, 'tts_chatterbox.py');
const VOICES_DIR = process.env.LILY_VOICES_DIR
  ? path.resolve(process.env.LILY_VOICES_DIR)
  : path.join(ROOT, 'voices');
const ENGINE_DIR = process.env.LILY_TTS_DIR
  ? path.resolve(process.env.LILY_TTS_DIR)
  : path.join(ROOT, 'assets', 'voice-engine');
const PYTHON = process.env.LILY_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

// Virtualenvs for the optional engines (created with py -3.11 / py -3.12).
function venvPython(dir) {
  if (process.platform === 'win32') return path.join(dir, 'Scripts', 'python.exe');
  return path.join(dir, 'bin', 'python');
}
const CHATTERBOX_VENV = path.join(ROOT, 'tts-env-chatterbox');
const AUDIO_EXTS = new Set(['.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac', '.mp4', '.webm', '.opus']);

// Engine registry. `alwaysInstalled` engines are always available; the others
// are checked by importing their Python package (probe below).
const TTS_ENGINE_DEFS = [
  { id: 'pockettts', name: 'PocketTTS', builtin: true, alwaysInstalled: true, script: WORKER, python: PYTHON },
  {
    id: 'chatterbox', name: 'Chatterbox Turbo', builtin: false, alwaysInstalled: false,
    script: TTS_CHATTERBOX, python: process.env.LILY_PYTHON_CHATTERBOX || venvPython(CHATTERBOX_VENV),
    importName: 'chatterbox',
  },
  {
    id: 'chatterbox-nano', name: 'Chatterbox Nano (110M)', builtin: false, alwaysInstalled: false,
    script: TTS_CHATTERBOX, python: process.env.LILY_PYTHON_CHATTERBOX || venvPython(CHATTERBOX_VENV),
    importName: 'chatterbox',
    extraEnv: { LILY_CHATTERBOX_NANO: '1' },
    // Nano share's Turbo's class; verify (without importing torch) that the
    // installed chatterbox package actually exposes nano support.
    probeCode: [
      "import importlib.util, pathlib, sys",
      "spec = importlib.util.find_spec('chatterbox')",
      "if not spec or not spec.submodule_search_locations: sys.exit(1)",
      "base = pathlib.Path(list(spec.submodule_search_locations)[0])",
      "p = base / 'tts_turbo.py'",
      "ok = p.is_file() and 'NANO_REPO_ID' in p.read_text(encoding='utf-8', errors='ignore')",
      "sys.exit(0 if ok else 1)",
    ].join('\n'),
  },
];

function ensureVoicesDir() {
  try { fs.mkdirSync(VOICES_DIR); } catch (e) {}
}

function prettifyVoiceName(filename) {
  const base = path.basename(filename, path.extname(filename)).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return base || 'My voice';
}

function listVoices() {
  ensureVoicesDir();
  let entries = [];
  try { entries = fs.readdirSync(VOICES_DIR, { withFileTypes: true }); } catch (e) { return []; }
  const voices = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!AUDIO_EXTS.has(ext)) continue;
    voices.push({ id: entry.name, name: prettifyVoiceName(entry.name), engine: 'pockettts', ext: ext.slice(1) });
  }
  voices.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return voices;
}

function getVoice(id) {
  return listVoices().find((v) => v.id === id) || null;
}

// --- Engine availability ----------------------------------------------------

// A fast, non-blocking probe: find_spec() only checks whether the Python
// package is installed - it does not execute the package, so there is no slow
// torch import here (an `import chatterbox` probe took 11 s warm and far
// longer cold, which both blocked the whole backend and wrongly reported
// installed engines as missing). Results are cached for the life of the
// backend; a timeout is NOT cached, so it is retried on the next call. The
// heavy model import happens inside the worker process on first use.
const PROBE_TIMEOUT_MS = 20000;
const engineProbeCache = new Map(); // id -> Promise<boolean>

function probeEngine(def) {
  if (def.alwaysInstalled) return Promise.resolve(true);
  if (engineProbeCache.has(def.id)) return engineProbeCache.get(def.id);
  const promise = new Promise((resolve) => {
    let child;
    try {
      child = spawn(def.python, [
        '-c',
        def.probeCode || ("import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('" + def.importName + "') else 1)"),
      ], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
    } catch (e) {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch (e) {}
      engineProbeCache.delete(def.id); // not a definitive answer: retry next time
      finish(false);
    }, PROBE_TIMEOUT_MS);
    child.on('error', () => finish(false));
    child.on('close', (code) => finish(code === 0));
  });
  engineProbeCache.set(def.id, promise);
  return promise;
}

function isEngineAvailable(id) {
  const def = TTS_ENGINE_DEFS.find((d) => d.id === id);
  if (!def) return Promise.resolve(false);
  return probeEngine(def);
}

async function listEngines() {
  return Promise.all(TTS_ENGINE_DEFS.map(async (d) => ({
    id: d.id,
    name: d.name,
    installed: await isEngineAvailable(d.id),
  })));
}

// --- Generic JSON-line worker (one Python process per engine) --------------

function workerEnv(extraEnv) {
  const env = {
    ...process.env,
    LILY_VOICES_DIR: VOICES_DIR,
    LILY_TTS_DIR: ENGINE_DIR,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
  };
  // Engine-specific switches (e.g. LILY_CHATTERBOX_NANO=1) are applied last so
  // a stray value in the parent process can never poison another engine's worker.
  for (const key of ['LILY_CHATTERBOX_NANO']) delete env[key];
  return { ...env, ...(extraEnv || {}) };
}

class JsonLineWorker {
  constructor({ script, python, extraEnv }) {
    this.script = script;
    this.python = python;
    this.env = workerEnv(extraEnv);
    this.child = null;
    this.pending = new Map();
    this.nextId = 1;
    this.buffer = '';
  }

  spawn() {
    if (this.child && !this.child.killed) return this.child;
    let child;
    try {
      child = spawn(this.python, [this.script], {
        cwd: ROOT,
        env: this.env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      throw new Error('Could not start the TTS worker: ' + err.message);
    }
    this.child = child;
    this.buffer = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        if (line.trim()) this.handleLine(line.trim());
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      const text = String(chunk).trim();
      if (text) console.log('[TTS] ' + text);
    });
    child.on('error', (err) => {
      console.error('[TTS] worker failed to start:', err.message);
      if (this.child === child) this.child = null;
      this.failAll('TTS worker failed to start: ' + err.message);
    });
    child.on('exit', (code, signal) => {
      if (this.child === child) this.child = null;
      this.failAll('TTS worker stopped (' + (signal || code) + ')');
    });
    child.stdin.on('error', (err) => {
      console.error('[TTS] worker stdin error:', err.message);
    });
    return child;
  }

  handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      console.log('[TTS] ignoring worker output: ' + line.slice(0, 200));
      return;
    }
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    this.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.ok) pending.resolve(msg);
    else pending.reject(new Error(msg.error || 'TTS failed'));
  }

  failAll(message) {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
      this.pending.delete(id);
    }
  }

  request(cmd, payload, timeoutMs = 180000) {
    let child;
    try {
      child = this.spawn();
    } catch (err) {
      return Promise.reject(new Error(err.message));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('TTS timed out'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const message = JSON.stringify({ id, cmd, ...payload }) + '\n';
      try {
        child.stdin.write(message);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new Error('Could not send to the TTS worker: ' + err.message));
      }
    });
  }

  shutdown() {
    if (this.child) {
      try { this.child.kill(); } catch (e) {}
      this.child = null;
    }
    this.failAll('TTS worker stopped');
  }
}

// --- Service ----------------------------------------------------------------

class TtsService {
  constructor() {
    this.clients = new Map();
  }

  getClient(id) {
    if (this.clients.has(id)) return this.clients.get(id);
    const def = TTS_ENGINE_DEFS.find((d) => d.id === id);
    if (!def) throw new Error('Unknown TTS engine: ' + id);
    const client = new JsonLineWorker({ script: def.script, python: def.python, extraEnv: def.extraEnv });
    this.clients.set(id, client);
    return client;
  }

  async speak(text, voiceId, engine, opts) {
    const id = engine || 'pockettts';
    if (!(await isEngineAvailable(id))) throw new Error('TTS engine "' + id + '" is not installed.');
    const client = this.getClient(id);
    const payload = { text: String(text || ''), voice: voiceId };
    // Mood->voice (#1): exaggeration only rides along when non-zero, so the
    // engines without the param (pockettts) never see the field.
    const ex = opts && opts.exaggeration != null ? Number(opts.exaggeration) : 0;
    if (Number.isFinite(ex) && ex > 0) payload.exaggeration = Math.min(1, Math.max(0, ex));
    // The first request to an engine also loads its model (torch import +
    // weights on CPU can take a couple of minutes), so be generous here.
    const msg = await client.request('speak', payload, 300000);
    if (!msg.audio) throw new Error('The TTS worker returned no audio.');
    return {
      audio: Buffer.from(msg.audio, 'base64'),
      sampleRate: msg.sampleRate,
      duration: msg.duration,
      voice: msg.voice,
      engine: id,
    };
  }

  // Preload an engine: starts its worker (and for Chatterbox loads the
  // model) in the background so the first spoken reply does not pay the model
  // load. The load can take a minute on CPU, hence the generous timeout.
  async warm(engine) {
    const id = engine || 'pockettts';
    if (!(await isEngineAvailable(id))) throw new Error('TTS engine "' + id + '" is not installed.');
    const client = this.getClient(id);
    return client.request('ping', {}, 300000);
  }

  // Stop a worker (or every worker when no id is given) so its model leaves
  // VRAM/RAM. Used by the desktop's "Voice engine: Off" switch (no TTS runs at
  // all - text-only chat). The next speak/warm simply starts a fresh worker.
  // Returns the engine ids whose workers were actually running.
  unload(engine) {
    const stopped = [];
    if (engine) {
      const client = this.clients.get(engine);
      if (client) {
        try { client.shutdown(); } catch (e) {}
        this.clients.delete(engine);
        stopped.push(engine);
      }
    } else {
      for (const [id, client] of this.clients) {
        try { client.shutdown(); } catch (e) {}
        stopped.push(id);
      }
      this.clients.clear();
    }
    return stopped;
  }

  shutdown() {
    for (const client of this.clients.values()) {
      try { client.shutdown(); } catch (e) {}
    }
    this.clients.clear();
  }
}

const tts = new TtsService();

process.on('exit', () => tts.shutdown());

module.exports = { tts, listVoices, getVoice, VOICES_DIR, ENGINE_DIR, PYTHON, listEngines, isEngineAvailable };
