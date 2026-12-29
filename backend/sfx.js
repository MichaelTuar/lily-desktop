'use strict';

// Giggle SFX (FUTURE IDEAS #14): short giggle/laugh samples synthesized ONCE
// per voice with Chatterbox Turbo and cached as WAV files under data/giggles/.
// Playback (the avatar window fetching one) is then instant and costs zero
// GPU - the synthesis happens in the background right after a normal speak,
// so by the time Lily is patted the samples are usually already waiting.
//
// The phrases live in GIGGLE_PHRASES below: tweak them freely, delete the
// cache folder, and the next speak re-synthesizes the set in her voice.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { tts, isEngineAvailable, getVoice } = require('./tts');

const ROOT = path.resolve(__dirname, '..');
const GIGGLES_DIR = process.env.LILY_GIGGLES_DIR
  ? path.resolve(process.env.LILY_GIGGLES_DIR)
  : path.join(ROOT, 'data', 'giggles');

// Short onomatopoeia - kept tiny so synthesis is quick and playback is a
// garnish, never a monologue. Exaggeration makes Chatterbox read them as
// playful instead of flat.
const GIGGLE_PHRASES = ['heh heh heh', 'hee hee hee', 'haha'];
const GIGGLE_EXAGGERATION = 0.65;
const ENGINE = 'chatterbox'; // giggles need Chatterbox's expressiveness

const GIGGLE_COUNT = GIGGLE_PHRASES.length;

// One synthesis job per voice at a time (a pat storm must not queue ten
// giggle renders).
const inFlight = new Map(); // voiceId -> Promise<string[]>

function sanitizeVoiceId(voiceId) {
  const safe = String(voiceId || '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'voice';
  const hash = crypto.createHash('sha1').update(String(voiceId || '')).digest('hex').slice(0, 6);
  return safe + '-' + hash;
}

function giggleDirFor(voiceId) {
  return path.join(GIGGLES_DIR, sanitizeVoiceId(voiceId));
}

function giggleFilesFor(voiceId) {
  const dir = giggleDirFor(voiceId);
  return GIGGLE_PHRASES.map((_p, i) => path.join(dir, 'giggle-' + i + '.wav'));
}

function isComplete(file) {
  try {
    return fs.statSync(file).size > 1000; // a real giggle WAV is way bigger
  } catch (e) {
    return false;
  }
}

function cachedSet(voiceId) {
  const files = giggleFilesFor(voiceId);
  return files.every(isComplete) ? files : null;
}

// Returns the cached file list once the full set exists, synthesizing any
// missing pieces first. Safe to call concurrently; errors reject.
async function ensureGiggleSet(voiceId) {
  const existing = cachedSet(voiceId);
  if (existing) return existing;
  if (!getVoice(voiceId)) throw new Error('That voice was not found.');
  if (!(await isEngineAvailable(ENGINE))) throw new Error('Giggles need Chatterbox Turbo (not installed).');
  if (inFlight.has(voiceId)) return inFlight.get(voiceId);

  const job = (async () => {
    const dir = giggleDirFor(voiceId);
    fs.mkdirSync(dir, { recursive: true });
    const files = giggleFilesFor(voiceId);
    for (let i = 0; i < GIGGLE_PHRASES.length; i++) {
      if (isComplete(files[i])) continue; // partial set: fill the gaps only
      const result = await tts.speak(GIGGLE_PHRASES[i], voiceId, ENGINE, { exaggeration: GIGGLE_EXAGGERATION });
      const tmp = files[i] + '.tmp';
      fs.writeFileSync(tmp, result.audio);
      fs.renameSync(tmp, files[i]);
    }
    console.log('[SFX] giggle set ready for "' + voiceId + '"');
    return files;
  })();

  inFlight.set(voiceId, job);
  try {
    return await job;
  } finally {
    inFlight.delete(voiceId);
  }
}

// Read one cached giggle sample (or null when the set is not cached yet).
function getGiggleBuffer(voiceId, idx) {
  const files = cachedSet(voiceId);
  if (!files) return null;
  const i = ((Number(idx) || 0) % files.length + files.length) % files.length;
  return fs.readFileSync(files[i]);
}

// Fire-and-forget warm-up, called after a Chatterbox speak. Delayed on
// purpose: synthesizing the set right away could queue behind (or ahead of)
// the user's next spoken reply, and voice delivery comes first. By ~20 s
// after a speak the samples are usually ready, so a pat costs zero GPU.
// Never throws, never blocks - a failed giggle is a garnish, not an error.
const WARM_DELAY_MS = 20000;
const warmTimers = new Map(); // voiceId -> Timeout

function warmGiggleSetSoon(voiceId) {
  if (!voiceId || cachedSet(voiceId) || warmTimers.has(voiceId)) return;
  const timer = setTimeout(() => {
    warmTimers.delete(voiceId);
    ensureGiggleSet(voiceId).catch((err) => {
      console.log('[SFX] giggle warm-up skipped: ' + (err && err.message ? err.message : err));
    });
  }, WARM_DELAY_MS);
  warmTimers.set(voiceId, timer);
}

// Drop any delayed giggle warm-ups (called when the user turns the voice engine
// Off or unloads Chatterbox: a 20 s timer must not spawn a new Turbo worker
// after the user asked for zero TTS. An in-flight synth fails harmlessly when
// the worker is stopped and is swallowed by warmGiggleSetSoon's catch).
function cancelWarmups() {
  for (const timer of warmTimers.values()) clearTimeout(timer);
  warmTimers.clear();
}

module.exports = { ensureGiggleSet, warmGiggleSetSoon, cancelWarmups, cachedSet, getGiggleBuffer, GIGGLE_COUNT, GIGGLES_DIR };