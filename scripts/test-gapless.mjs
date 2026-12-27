// Dev-only: verify multi-chunk TTS plays continuously and the avatar stops at the end.
import { connect } from './cdp.mjs';

const cdp = await connect(9333, 'chat.html');
const avatar = await connect(9333, 'index.html');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
await cdp.send('Page.enable');
await cdp.send('Page.reload');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const ping = () => avatar.evaluate(`window.lily && window.lily.ping ? window.lily.ping() : 'no-lily'`);

// Pick the WAV voice so synthesis is quick and deterministic.
await cdp.evaluate(`(() => { const s = document.getElementById('voice-select'); s.value = 'Bria.wav'; s.dispatchEvent(new Event('change')); return s.value; })()`);

const started = Date.now();
await cdp.evaluate(`(() => {
  const i = document.getElementById('chat-input');
  i.value = 'Tell me a five sentence story about a tiny robot who lives in a garden.';
  document.getElementById('chat-send').click();
  return true;
})()`);

let replyAt = 0;
let speakStart = 0;
let speakEnd = 0;
let sawSpeaking = false;
let last = '';
const timeline = [];
const deadline = Date.now() + 180000;
while (Date.now() < deadline) {
  await sleep(150);
  const st = await cdp.evaluate(`JSON.stringify({ busy: document.getElementById('chat-send').disabled, p: window.lily ? null : null })`);
  const o = JSON.parse(st);
  if (!replyAt && !o.busy) replyAt = Date.now();
  const p = await ping();
  if (p !== last) {
    last = p;
    timeline.push(`${p}@${((Date.now() - started) / 1000).toFixed(2)}s`);
    if (p === 'speaking' && !speakStart) speakStart = Date.now();
    if (p === 'idle' && speakStart && replyAt) { speakEnd = Date.now(); break; }
  }
  if (replyAt && !speakStart && Date.now() - replyAt > 60000) break;
}
console.log('reply at', replyAt ? ((replyAt - started) / 1000).toFixed(2) + 's' : 'never');
console.log('timeline:', timeline.join(' -> '));
if (speakStart && speakEnd) console.log('speaking lasted', ((speakEnd - speakStart) / 1000).toFixed(2) + 's');
console.log('final avatar:', await ping());
console.log('status:', JSON.stringify(await cdp.evaluate(`document.getElementById('chat-status').textContent`)));
const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
console.log('console errors:', errs.length ? JSON.stringify(errs).slice(0, 600) : '(none)');
avatar.close();
await cdp.close();
