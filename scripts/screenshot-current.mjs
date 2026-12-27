// Dev-only: hide the chat bubble and screenshot the current page state.
// Usage: node scripts/screenshot-current.mjs <out.png>
import { connect } from './cdp.mjs';
const out = process.argv[2];
const cdp = await connect();
try {
  await cdp.evaluate("document.getElementById('chat').style.display='none'");
  await new Promise((r) => setTimeout(r, 500));
  console.log('shot: ' + await cdp.screenshot(out));
} catch (e) { console.error('shot fail: ' + e.message); process.exitCode = 1; }
cdp.close();
