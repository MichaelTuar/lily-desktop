// Dev-only: switch to one model, hide the chat, screenshot.
// Usage: node scripts/shot-model.mjs <model.vrm> [out.png]
import os from 'node:os';
import path from 'node:path';
import { connect } from './cdp.mjs';
const cdp = await connect();
const model = process.argv[2] || 'Lily.vrm';
const out = process.argv[3] || path.join(os.tmpdir(), 'opencode', 'shot.png');
try {
  await cdp.send('Runtime.enable');
  await cdp.evaluate(`window.lilyDesktop.sendCommand({type:'set-model', url:'/assets/avatars/' + ${JSON.stringify(model)}})`);
} catch (e) { console.error('send fail: ' + e.message); process.exit(1); }
await new Promise((r) => setTimeout(r, 4000));
try {
  await cdp.evaluate("document.getElementById('chat').style.display='none'");
  await new Promise((r) => setTimeout(r, 300));
  console.log('shot: ' + await cdp.screenshot(out));
} catch (e) { console.error('shot fail: ' + e.message); }
try { console.log(await cdp.evaluate('JSON.stringify(window.lily && window.lily.snapshot())')); } catch (e) {}
await cdp.close();
