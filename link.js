// Paid · the way to Claude. This small page is loaded only on a device where somebody connected Paid to Claude by hand
// (they opened a connection file and said yes). Paid's own page can't connect to anything, so without this page nothing is sent.
// It hands Paid the invoices that were made in Claude, and tells Claude which numbers are taken and that an invoice arrived.
(() => {
  'use strict';
  const home = location.origin;
  if (parent === self) return;
  let key = '', bell = null, wait = 1000, timer;
  const say = message => parent.postMessage(message, home);
  addEventListener('message', async event => {
    if (event.source !== parent || event.origin !== home || !/^[0-9a-f]{32}$/.test(event.data?.key || '')) return;
    const first = !key;
    key = event.data.key;
    if (first) listen();
    try {
      const answer = await fetch('/link/desk', { method: 'POST', cache: 'no-store', credentials: 'omit',
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(event.data.body) });
      if (!answer.ok) throw Error(answer.status);
      say({ answer: await answer.json() });
    } catch (error) { say({ failed: String(error.message) }); }
  });
  // The bell only rings. What is new is then fetched above.
  function listen() {
    clearTimeout(timer);
    try { bell = new WebSocket(home.replace(/^http/, 'ws') + '/link/bell', ['paid', key]); } catch { return later(); }
    bell.onopen = () => { wait = 1000; say({ bell: true }); };
    bell.onmessage = event => { if (event.data === 'new') say({ bell: true }); };
    bell.onclose = later;
  }
  function later() { bell = null; clearTimeout(timer); timer = setTimeout(listen, wait); wait = Math.min(wait * 2, 60000); }
  addEventListener('online', () => { if (key && !bell) { wait = 1000; listen(); } });
  setInterval(() => { if (bell?.readyState === 1) bell.send('ping'); }, 45000);
  say({ ready: true });
})();
