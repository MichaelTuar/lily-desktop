// Dev-only: switch to each VRM in assets/avatars and screenshot + snapshot each.
import os from 'node:os';
import path from 'node:path';
import { connect } from './cdp.mjs';
const cdp = await connect();
const models = ['3.vrm', '6.vrm', 'Chocolate_.vrm', 'Lily.vrm'];
for (const m of models) {
  try {
    await cdp.send('Runtime.enable');
    await cdp.evaluate(`window.lilyDesktop.sendCommand({type:'set-model', url:'/assets/avatars/${m}'})`);
  } catch (e) { console.error(m + ' send fail: ' + e.message); continue; }
  await new Promise((r) => setTimeout(r, 3500));
  let snap;
  try { snap = await cdp.evaluate('JSON.stringify(window.lily && window.lily.snapshot())'); } catch (e) { snap = 'eval fail: ' + e.message; }
  console.log('--- ' + m + ' ---');
  console.log(String(snap));
  try { await cdp.screenshot(path.join(os.tmpdir(), 'opencode', `model-${m}.png`)); } catch (e) { console.log('shot fail: ' + e.message); }
}
await cdp.close();
