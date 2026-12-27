// Dev-only: end-to-end test of TTS in the floating chat window.
import os from 'node:os';
import path from 'node:path';
import { connect } from './cdp.mjs';

const cdp = await connect(9333, 'chat.html');
const avatar = await connect(9333, 'index.html');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
await cdp.send('Page.enable');
await cdp.send('Page.reload');
await new Promise((r) => setTimeout(r, 1500));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const init = JSON.parse(await cdp.evaluate(`JSON.stringify({
  hasBridge: typeof window.lilyChat,
  voices: Array.from(document.querySelectorAll('#voice-select option')).map(o => [o.value, o.textContent]),
  selected: document.getElementById('voice-select').value,
  previewDisabled: document.getElementById('voice-preview').disabled,
  addDisabled: document.getElementById('voice-add').disabled,
  speakToggle: document.getElementById('speak-toggle').textContent,
})`));
console.log('init:', JSON.stringify(init));
if (!init.voices.some(([id]) => id)) {
  console.log('No voices listed; aborting');
  process.exit(1);
}

async function ping() {
  return avatar.evaluate(`window.lily && window.lily.ping ? window.lily.ping() : 'no-lily'`);
}

async function watchSpeaking(ms, label) {
  const start = Date.now();
  const end = start + ms;
  const seen = [];
  while (Date.now() < end) {
    const st = await ping();
    if (seen[seen.length - 1] !== st) seen.push(st);
    if (st === 'idle' && seen.includes('speaking')) break;
    await sleep(200);
  }
  console.log(label + ' avatar states:', seen.join(' -> '), `(${Date.now() - start} ms)`);
  return seen.includes('speaking');
}

// 1. Voice preview: button should synthesize and play audio; avatar should animate while playing.
console.log('preview click...');
await cdp.evaluate(`document.getElementById('voice-preview').click(), true`);
const previewSpoke = await watchSpeaking(60000, 'preview');
console.log('preview spoke:', previewSpoke);
console.log('status after preview:', JSON.stringify(await cdp.evaluate(`document.getElementById('chat-status').textContent`)));

// 2. Voice switching: choose another voice if available.
const second = init.voices[1];
if (second && second[0]) {
  await cdp.evaluate(`(() => { const s = document.getElementById('voice-select'); s.value = ${JSON.stringify(second[0])}; s.dispatchEvent(new Event('change')); return s.value; })()`);
  console.log('switched voice to:', await cdp.evaluate(`document.getElementById('voice-select').value`));
}

// 3. Chat send: reply should appear and be spoken; clicking mute mid-speech should stop it.
await cdp.evaluate(`(() => {
  const i = document.getElementById('chat-input');
  i.value = 'Tell me a five sentence story about a tiny robot who lives in a garden.';
  document.getElementById('chat-send').click();
  return true;
})()`);
const deadline = Date.now() + 180000;
let sawReply = false;
let sawSpeaking = false;
let mutedMidSpeech = false;
let last = '';
while (Date.now() < deadline) {
  await sleep(400);
  const st = await cdp.evaluate(`JSON.stringify({
    busy: document.getElementById('chat-send').disabled,
    msgs: document.getElementById('chat-messages').innerText,
    status: document.getElementById('chat-status').textContent,
  })`);
  if (st !== last) { console.log('state:', st.slice(0, 300).replace(/\\n/g, ' | ')); last = st; }
  const o = JSON.parse(st);
  const lines = o.msgs.split('\n').filter(Boolean);
  if (!o.busy && lines.length >= 2 && !o.msgs.includes('...')) sawReply = true;
  const p = await ping();
  if (p === 'speaking') {
    sawSpeaking = true;
    if (!mutedMidSpeech) {
      // Stay quiet while it is talking for a moment, then click mute (Off) to stop speech.
      await sleep(700);
      await cdp.evaluate(`document.getElementById('speak-toggle').click(), true`);
      mutedMidSpeech = true;
      console.log('mute clicked mid-speech; toggle label:', await cdp.evaluate(`document.getElementById('speak-toggle').textContent`));
      await sleep(900);
      console.log('avatar right after mute (expect idle):', await ping());
      // Turn speaking back on so the remaining chunks don't leak into the next test, then stop leftovers.
      await cdp.evaluate(`document.getElementById('speak-toggle').click(), true`);
      break;
    }
  }
}
console.log('sawReply:', sawReply, 'sawSpeaking:', sawSpeaking, 'mutedMidSpeech:', mutedMidSpeech);
console.log('final status:', JSON.stringify(await cdp.evaluate(`document.getElementById('chat-status').textContent`)));

const errs = [];
for (const ev of cdp.events) {
  if (ev.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(ev.params.type)) {
    errs.push(ev.params.type + ': ' + ev.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
  } else if (ev.method === 'Runtime.exceptionThrown') {
    errs.push('EXCEPTION: ' + JSON.stringify(ev.params.exceptionDetails).slice(0, 400));
  } else if (ev.method === 'Log.entryAdded' && ev.params.entry.level === 'error') {
    errs.push('LOG: ' + String(ev.params.entry.text).slice(0, 300));
  }
}
console.log('console errors:', errs.length ? errs.join(' | ') : '(none)');
try {
  console.log('shot:', await cdp.screenshot(path.join(os.tmpdir(), 'opencode', 'lily-chat-tts.png')));
} catch (e) { console.log('shot fail:', e.message); }
avatar.close();
await cdp.close();
