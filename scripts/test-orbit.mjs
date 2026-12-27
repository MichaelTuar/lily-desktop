// Dev-only: verify Orbiting mode (drag a hand -> model turns and stays turned).
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cdp = await connect(9333, 'index.html');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const snap = async () => JSON.parse(await cdp.evaluate(`JSON.stringify(window.lily.snapshot())`));
async function mouse(type, x, y, extra = {}) {
  await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseMoved' ? 1 : (type === 'mousePressed' ? 1 : 0), clickCount: 1, ...extra });
}

const s0 = await snap();
console.log('start:', JSON.stringify({ orbit: s0.orbit, hands: s0.hands }));

// Turn Orbiting mode on (same command the right-click menu sends).
await cdp.evaluate(`window.lilyDesktop.sendCommand({ type: 'orbit', enabled: true }); true`);
await sleep(300);
const s1 = await snap();
console.log('mode after enable:', s1.orbit.mode);
if (s1.orbit.mode !== 'orbiting') throw new Error('orbit mode did not turn on');
if (!s1.hands) throw new Error('no hand positions');

// Hover the right hand: cursor should become grab (body.orbit-hand).
const [rx, ry] = s1.hands.right;
await mouse('mouseMoved', rx, ry, { buttons: 0 });
await sleep(150);
await mouse('mouseMoved', rx + 1, ry, { buttons: 0 });
await sleep(150);
await mouse('mouseMoved', rx, ry, { buttons: 0 });
await sleep(400);
console.log('hover right hand:', await cdp.evaluate(`JSON.stringify({ body: document.body.className })`));

// Drag the right hand 150px to the right.
await mouse('mousePressed', rx, ry);
await sleep(80);
const mid = await snap();
console.log('dragging started:', mid.orbit.dragging, 'body:', await cdp.evaluate(`document.body.className`));
for (let i = 1; i <= 10; i++) {
  await mouse('mouseMoved', rx + i * 15, ry);
  await sleep(16);
}
await mouse('mouseReleased', rx + 150, ry);
await sleep(700);
const s2 = await snap();
console.log('after right-hand drag +150px:', JSON.stringify(s2.orbit), 'hands:', JSON.stringify(s2.hands));
console.log('body after drag:', JSON.stringify(await cdp.evaluate(`document.body.className`)));

// Drag the left hand back to the left by 120px.
const [lx, ly] = s2.hands.left;
await mouse('mouseMoved', lx, ly, { buttons: 0 });
await sleep(150);
await mouse('mouseMoved', lx + 1, ly, { buttons: 0 });
await sleep(400);
console.log('hover left hand:', JSON.stringify(await cdp.evaluate(`document.body.className`)));
await mouse('mousePressed', lx, ly);
for (let i = 1; i <= 8; i++) {
  await mouse('mouseMoved', lx - i * 15, ly);
  await sleep(16);
}
await mouse('mouseReleased', lx - 120, ly);
await sleep(700);
const s3 = await snap();
console.log('after left-hand drag -120px:', JSON.stringify(s3.orbit));
try { console.log('shot:', await cdp.screenshot(path.join(os.tmpdir(), 'opencode', 'lily-orbit.png'))); } catch (e) {}

// Saved to settings.json by main?
const fs = await import('node:fs');
const saved = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
console.log('settings saved orbitYaw:', saved.orbitYaw, 'mode:', saved.mode);

// Reset the turn (what Mode -> Reset Turn sends), then leave mode off and facing front.
await cdp.evaluate(`window.lilyDesktop.sendCommand({ type: 'orbit-yaw', yaw: 0 }); true`);
await sleep(600);
const s4 = await snap();
console.log('after reset:', JSON.stringify(s4.orbit));
await cdp.evaluate(`window.lilyDesktop.sendCommand({ type: 'orbit', enabled: false }); window.lilyDesktop.setOrbitYaw(0); true`);
await sleep(300);
const s5 = await snap();
console.log('final:', JSON.stringify(s5.orbit));

const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
console.log('errors:', errs.length ? JSON.stringify(errs).slice(0, 600) : '(none)');
await cdp.close();
