// Usage: node scripts/cdp-eval.mjs "<javascript expression>"
// Evaluates an expression inside the running Lily renderer (debug builds only).
import { connect } from './cdp.mjs';

const expression = process.argv.slice(2).join(' ');
if (!expression) {
  console.error('usage: node scripts/cdp-eval.mjs "<expression>"');
  process.exit(2);
}
const cdp = await connect();
try {
  const value = await cdp.evaluate(expression);
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
} catch (err) {
  console.error(String(err.message || err));
  process.exitCode = 1;
} finally {
  cdp.close();
}
