'use strict';

// Spontaneous speech (the "soul" package, Dec 20): composes Lily's two kinds
// of self-initiated lines -
//   1. memory follow-ups: a rare, gentle "how did that subnetting set go?"
//      about something the user said a day or two ago, and
//   2. ambient musings: the now-and-again short thought murmured out loud,
//      like a friend thinking aloud in a shared room.
// Each line is ONE small local-model call (the diary pattern: strict prompt,
// her voice, output-only-the-line). The model may always answer SKIP, so she
// stays silent when she has nothing genuine to say.
// This module owns NO state: the schedulers own the cooldowns and share
// data/spontaneous.json — the desktop's main.js scheduler and the phone's
// /api/spontaneous endpoint (backend/server.js), so the two devices can never
// double-talk her. Desk-companion cadence (Dec 24 retune): once-a-day
// follow-ups, 5-10 min ambient gaps, daily caps, quiet hours.
const axios = require('axios');
const { supportsThinking, stripThinkingLeak } = require('./thinking');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const FALLBACK_MODEL = 'gemma4:e4b';

// Collapse whitespace, trim quotes, and strip the self-labels the model likes
// to add ("lily:", "lily's follow-up:", ...) - the chat window already frames
// the line as hers, so a label would just be noise. Any leaked reasoning
// ("Thinking Process: ...") is cut first - a musing is one spoken line.
function cleanLine(raw) {
  let line = stripThinkingLeak(raw).trim().replace(/\s+/g, ' ');
  line = line.replace(/^["'\s]+|["'\s]+$/g, '');
  // Strip self-labels the model likes to add. Two shapes:
  //   "lily: ..." / "lily - ..."                      (name + delimiter direct)
  //   "lily's musing: ..." / "lily's follow-up: ..."   (name + descriptor + colon)
  // The descriptor is colon-terminated ONLY, so a hyphen inside it ("follow-up")
  // is kept rather than mistaken for the delimiter (that bug turned
  // "lily's follow-up: hi" into "up: hi").
  line = line.replace(/^lily'?s?\s*[:\-–]\s*/i, '').trim();
  line = line.replace(/^lily(?:'s)?\s+[\w' -]{0,24}?:\s*/i, '').trim();
  line = line.replace(/^["'\s]+|["'\s]+$/g, '');
  return line.slice(0, 220);
}

// One strict single-shot generation. Returns { ok, text } for a real line,
// { ok: false, skip: true } when she (or the model) has nothing to say, and
// throws on transport/model errors so the scheduler can back off.
async function generate(prompt, model) {
  const usedModel = model || FALLBACK_MODEL;
  const payload = { model: usedModel, prompt, stream: false, options: { temperature: 0.85 } };
  // Thinking models (Qwen3.5+) would otherwise reason inline and speak their "Thinking Process:" out loud
  if (await supportsThinking(usedModel, OLLAMA_URL)) payload.think = false;
  const res = await axios.post(
    OLLAMA_URL + '/api/generate',
    payload,
    { timeout: 90000 },
  );
  const line = cleanLine(res.data && res.data.response);
  if (!line || /^skip\b/i.test(line)) return { ok: false, skip: true };
  return { ok: true, text: line, model: usedModel };
}

// A gentle follow-up about something the user said a while ago. The fact is
// already distilled by the memory journal (explicitly-stated only), so asking
// about it never invents anything - it only shows she was listening.
async function composeFollowUp(fact, model) {
  const f = String(fact == null ? '' : fact).trim().slice(0, 200);
  if (!f) return { ok: false, skip: true };
  const prompt =
    'You are Lily, a cozy offline companion. A while ago your person told you '
    + 'this:\n"' + f + '"\n'
    + 'Write ONE short line: a natural, caring follow-up, like a friend who '
    + 'remembered and genuinely asks how it went. Her voice: warm, casual, '
    + 'lowercase is fine, no speaker labels, no asterisks, no emojis, under '
    + '22 words. Never sound like an assistant - do not say "following up" or '
    + '"you mentioned". Output ONLY the line. If this is too vague to ask '
    + 'about naturally, output exactly: SKIP';
  return generate(prompt, model);
}

// An ambient musing: grounded in whatever you two were JUST talking about, so it
// never feels like a random non-sequitur. Explicitly NOT a question about their
// day - that is the follow-up's job, so the two kinds never blur into each other.
async function composeAmbient(opts, model) {
  const o = opts || {};
  const bucket = String(o.bucket || 'the day').slice(0, 40);
  const mood = String(o.mood || 'neutral').slice(0, 40);
  const recent = String(o.recent || '').slice(0, 1200);
  const prompt =
    'You are Lily, a cozy offline companion sharing a quiet room with your '
    + 'person. It is ' + bucket + ' and you are feeling ' + mood + '.\n'
    + (recent ? 'You two were just talking about:\n' + recent + '\n' : '')
    + 'Now and then you murmur a short thought out loud, like a friend '
    + 'thinking aloud in a shared room. Write ONE brief spontaneous remark '
    + '(under 18 words) that flows naturally out of what you two were just '
    + 'talking about - a quiet reaction, a thought it left you mulling over, '
    + 'or a gentle callback - so it feels connected, never random. '
    + (recent ? '' : 'With no recent talk to build on, muse about the moment instead. ')
    + 'Cozy, lowercase is fine, no speaker labels, no asterisks, no emojis. '
    + 'Never ask about their day or their feelings (that is the follow-up\'s '
    + 'job). Output ONLY the remark. If you have nothing to say, output '
    + 'exactly: SKIP';
  return generate(prompt, model);
}

module.exports = { composeFollowUp, composeAmbient, cleanLine };