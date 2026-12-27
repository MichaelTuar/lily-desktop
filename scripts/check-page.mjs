// Dev-only helper: reload the Lily page, wait, print console errors, take a PNG.
// Usage: node scripts/check-page.mjs <out.png>
import { connect } from './cdp.mjs';
const out = process.argv[2] || 'lily-check.png';
const cdp = await connect();
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
await cdp.send('Page.enable');
await cdp.send('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, 9000));
const consoleMsgs = [];
for (const ev of cdp.events) {
  if (ev.method === 'Runtime.consoleAPICalled') {
    const args = ev.params.args.map((a) => a.value ?? a.description ?? a.type);
    consoleMsgs.push(ev.params.type + ': ' + args.join(' '));
  } else if (ev.method === 'Runtime.exceptionThrown') {
    consoleMsgs.push('EXCEPTION: ' + JSON.stringify(ev.params.exceptionDetails).slice(0, 500));
  } else if (ev.method === 'Log.entryAdded' && ev.params.entry.level !== 'info') {
    consoleMsgs.push('LOG ' + ev.params.entry.level + ': ' + String(ev.params.entry.text).slice(0, 300));
  }
}
console.log('--- console ---');
for (const m of consoleMsgs) console.log(m);
console.log('--- snap ---');
try { console.log(await cdp.evaluate('JSON.stringify(window.lily && window.lily.snapshot())')); } catch (e) { console.log('eval fail ' + e.message); }
try {
  await cdp.evaluate("document.getElementById('chat').style.display='none'");
  await new Promise((r) => setTimeout(r, 500));
  console.log('shot: ' + await cdp.screenshot(out));
} catch (e) { console.log('shot fail: ' + e.message); }
cdp.close();
