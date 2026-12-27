// Minimal Chrome DevTools Protocol helper (Node 22+ global WebSocket/fetch).
// Used only for local smoke tests with LILY_DEBUG_PORT set.
export async function connect(port = Number(process.env.CDP_PORT || 9333), urlMatch = 'index.html') {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const pages = targets.filter((t) => t.type === 'page');
  const page = pages.find((t) => String(t.url || '').includes(urlMatch)) || pages[0];
  if (!page) throw new Error('No page target on port ' + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const resolve = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    } else if (msg.method) {
      events.push(msg);
    }
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  function send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('Eval failed: ' + JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async function screenshot(file) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    return file;
  }

  return { send, evaluate, screenshot, events, close: () => ws.close(), page };
}
