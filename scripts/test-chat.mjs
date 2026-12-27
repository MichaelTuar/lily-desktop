// Dev-only: end-to-end test of the floating chat window.
import os from 'node:os';
import path from 'node:path';
import { connect } from './cdp.mjs';

const cdp = await connect(9333, 'chat.html');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');

const init = await cdp.evaluate(`JSON.stringify({
  hasBridge: typeof window.lilyChat,
  hasInput: !!document.getElementById('chat-input'),
  models: Array.from(document.querySelectorAll('#chat-model option')).map(o => o.value),
  dragRegion: getComputedStyle(document.getElementById('chat-header')).webkitAppRegion,
  headerHeight: document.getElementById('chat-header').getBoundingClientRect().height,
})`);
console.log('init:', init);

await cdp.evaluate(`(() => {
  const i = document.getElementById('chat-input');
  i.value = 'Hi Lily, say hello in one short sentence.';
  document.getElementById('chat-send').click();
  return true;
})()`);

const avatar = await connect(9333, 'index.html');
const deadline = Date.now() + 120000;
let last = '';
let speakingAfterReply = null;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 1000));
  const st = await cdp.evaluate(`JSON.stringify({
    busy: document.getElementById('chat-send').disabled,
    msgs: document.getElementById('chat-messages').innerText,
  })`);
  if (st !== last) { console.log('state:', st); last = st; }
  const o = JSON.parse(st);
  const lines = o.msgs.split('\n').filter(Boolean);
  if (!o.busy && lines.length >= 2 && !o.msgs.includes('...')) {
    speakingAfterReply = await avatar.evaluate(`window.lily ? window.lily.ping() : null`);
    break;
  }
}
console.log('avatar speaking after reply:', speakingAfterReply);

const consoleErrs = [];
for (const ev of cdp.events) {
  if (ev.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(ev.params.type)) {
    consoleErrs.push(ev.params.type + ': ' + ev.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
  } else if (ev.method === 'Runtime.exceptionThrown') {
    consoleErrs.push('EXCEPTION: ' + JSON.stringify(ev.params.exceptionDetails).slice(0, 400));
  } else if (ev.method === 'Log.entryAdded' && ev.params.entry.level === 'error') {
    consoleErrs.push('LOG: ' + String(ev.params.entry.text).slice(0, 300));
  }
}
console.log('console errors:', consoleErrs.length ? consoleErrs.join(' | ') : '(none)');
try {
  console.log('shot:', await cdp.screenshot(path.join(os.tmpdir(), 'opencode', 'lily-chat-window.png')));
} catch (e) { console.log('shot fail:', e.message); }
avatar.close();
await cdp.close();
