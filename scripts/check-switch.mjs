// Dev-only: switch the avatar to another VRM and print console messages.
import { connect } from './cdp.mjs';
const cdp = await connect();
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
try {
  await cdp.evaluate(`window.lilyDesktop.sendCommand({type:'set-model', url:'/assets/avatars/6.vrm'})`);
} catch (e) { console.error('sendCommand failed: ' + e.message); process.exit(1); }
await new Promise((r) => setTimeout(r, 9000));
for (const ev of cdp.events) {
  if (ev.method === 'Runtime.consoleAPICalled') {
    const args = ev.params.args.map((a) => a.value ?? a.description ?? a.type);
    console.log('CONSOLE ' + ev.params.type + ': ' + args.join(' '));
  } else if (ev.method === 'Runtime.exceptionThrown') {
    console.log('EXCEPTION: ' + JSON.stringify(ev.params.exceptionDetails).slice(0, 400));
  } else if (ev.method === 'Log.entryAdded' && ev.params.entry.level !== 'info') {
    console.log('LOG ' + ev.params.entry.level + ': ' + String(ev.params.entry.text).slice(0, 300));
  }
}
try { console.log('snap: ' + await cdp.evaluate('JSON.stringify(window.lily && window.lily.snapshot())')); } catch (e) { console.log('eval fail: ' + e.message); }
cdp.close();
