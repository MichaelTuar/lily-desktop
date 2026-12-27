'use strict';

// Local speech-to-text service: transcribes microphone recordings offline with
// faster-whisper through a persistent Python worker over stdin/stdout (one
// JSON request per line). The model lives in assets/whisper and the Python
// packages (faster-whisper, ctranslate2, soundfile, av) live in tts-env.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const WORKER = path.join(__dirname, 'stt_worker.py');
const VENV_DIR = process.env.LILY_STT_VENV
  ? path.resolve(process.env.LILY_STT_VENV)
  : path.join(ROOT, 'tts-env');
const WHISPER_ROOT = path.join(ROOT, 'assets', 'whisper');

function findVenvPython() {
  const win = path.join(VENV_DIR, 'Scripts', 'python.exe');
  const posix = path.join(VENV_DIR, 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(win)) return win;
  if (process.platform !== 'win32' && fs.existsSync(posix)) return posix;
  return null;
}

function findWhisperDir() {
  if (process.env.LILY_WHISPER_DIR) {
    const dir = path.resolve(process.env.LILY_WHISPER_DIR);
    if (fs.existsSync(path.join(dir, 'model.bin'))) return dir;
  }
  // setup-stt.ps1 (run by setup-lily.bat) downloads the model to assets/whisper/base.en.
  for (const direct of [WHISPER_ROOT, path.join(WHISPER_ROOT, 'base.en')]) {
    if (fs.existsSync(path.join(direct, 'model.bin'))) return direct;
  }
  const snapshots = path.join(WHISPER_ROOT, 'models--Systran--faster-whisper-base.en', 'snapshots');
  try {
    for (const name of fs.readdirSync(snapshots).sort()) {
      const dir = path.join(snapshots, name);
      if (fs.existsSync(path.join(dir, 'model.bin'))) return dir;
    }
  } catch (e) {}
  return null;
}

const PYTHON = process.env.LILY_STT_PYTHON
  || findVenvPython()
  || (process.platform === 'win32' ? 'python' : 'python3');
const WHISPER_DIR = findWhisperDir();

class SttService {
  constructor() {
    this.child = null;
    this.pending = new Map();
    this.nextId = 1;
    this.buffer = '';
    this.stderrTail = [];
  }

  spawnWorker() {
    if (this.child && !this.child.killed) return this.child;
    if (!WHISPER_DIR) {
      throw new Error('Speech model not found in assets/whisper (run setup-lily.bat, or scripts\\setup-stt.ps1, to download the faster-whisper base.en model).');
    }
    if ((PYTHON.includes('/') || PYTHON.includes('\\')) && !fs.existsSync(PYTHON)) {
      throw new Error('Speech engine Python not found at ' + PYTHON);
    }
    const env = {
      ...process.env,
      LILY_WHISPER_DIR: WHISPER_DIR,
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
    };
    let child;
    try {
      child = spawn(PYTHON, [WORKER], {
        cwd: ROOT,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      throw new Error('Could not start the speech worker: ' + err.message);
    }
    this.child = child;
    this.buffer = '';
    this.stderrTail = [];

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
      if (!text) return;
      console.log('[STT] ' + text);
      for (const part of text.split(/\r?\n/)) {
        if (part.trim()) this.stderrTail.push(part.trim());
      }
      if (this.stderrTail.length > 8) this.stderrTail = this.stderrTail.slice(-8);
    });
    child.on('error', (err) => {
      console.error('[STT] worker failed to start:', err.message);
      if (this.child === child) this.child = null;
      this.failAll('Speech worker failed to start: ' + err.message);
    });
    child.on('exit', (code, signal) => {
      if (this.child === child) this.child = null;
      const tail = this.stderrTail.length ? ' - ' + this.stderrTail[this.stderrTail.length - 1] : '';
      this.failAll('Speech worker stopped (' + (signal || code) + ')' + tail);
    });
    child.stdin.on('error', (err) => {
      console.error('[STT] worker stdin error:', err.message);
    });
    return child;
  }

  handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      console.log('[STT] ignoring worker output: ' + line.slice(0, 200));
      return;
    }
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    this.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.ok) pending.resolve(msg);
    else pending.reject(new Error(msg.error || 'Transcription failed'));
  }

  failAll(message) {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
      this.pending.delete(id);
    }
  }

  request(cmd, payload, timeoutMs = 120000) {
    const child = this.spawnWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Transcription timed out'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const message = JSON.stringify({ id, cmd, ...payload }) + '\n';
      try {
        child.stdin.write(message);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new Error('Could not send to the speech worker: ' + err.message));
      }
    });
  }

  async transcribe(audioBuffer, mime = 'audio/wav') {
    if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
      throw new Error('Audio is required.');
    }
    const msg = await this.request('transcribe', {
      audio: audioBuffer.toString('base64'),
      mime: String(mime || 'audio/wav'),
    });
    return {
      text: typeof msg.text === 'string' ? msg.text : '',
      duration: Number(msg.duration) || 0,
    };
  }

  shutdown() {
    if (this.child) {
      try { this.child.kill(); } catch (e) {}
      this.child = null;
    }
    this.failAll('Speech worker stopped');
  }
}

const stt = new SttService();

process.on('exit', () => stt.shutdown());

module.exports = { stt, PYTHON, WHISPER_DIR };
