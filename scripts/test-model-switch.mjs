// Dev-only: switch the avatar to another VRM in assets/avatars/ and verify.
// Usage: node scripts/test-model-switch.mjs <model-file> <out.png>
import { connect } from './cdp.mjs';
const model = process.argv[2];
const out = process.argv[3] || null;

const cdp = await connect();
await cdp.send('Runtime.enable');
try {
  const v = await cdp.evaluate(`window.lilyDesktop.sendCommand({type:'set-model', url:'/assets/avatars/${model}'})`);
  console.log('command sent: ' + JSON.stringify(v));
} catch (e) { console.error('sendCommand failed: ' + e.message); process.exit(1); }
await new Promise((r) => setTimeout(r, 7000));
try {
  const snap = await cdp.evaluate('JSON.stringify(window.lily && window.lily.snapshot())');
  console.log('snap: ' + snap);
} catch (e) { console.error('eval fail: ' + e.message); }
if (out) {
  try { console.log('shot: ' + await cdp.screenshot(out)); } catch (e) { console.log('shot fail: ' + e.message); }
}
cdp.close();
