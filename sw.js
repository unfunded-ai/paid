/* Paid keeps its own static files only. Documents live separately in IndexedDB. */
'use strict';

const revision = '9033515be2aba6dc';
const scope = self.registration.scope;
const prefix = 'boing-paid:' + new URL(scope).pathname + ':';
const cacheName = prefix + revision;
const url = path => new URL(path, scope).href;
const launch = url('Paid.html');
const assets = new Set([
  'Paid.html', 'maker.css', 'jspdf.umd.min.js', 'qrcode.js',
  'en.js', 'es.js', 'paid.js', 'exports.js', 'help.js', 'paid-app.js', 'sample-1.jpg', 'manifest.webmanifest',
  'paid-logo.svg', 'paid-icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'
].map(url));

self.addEventListener('install', event => {
  // Switch releases as soon as every file of the new one is stored. The open window then
  // restarts itself at a quiet moment, so an update arrives on the first reopen, not the second.
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(Array.from(assets, href => new Request(href, { cache: 'reload' })))
  ).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function offlineCopy(href) {
  const response = await caches.match(href, { cacheName });
  if (!response) throw new Error();
  // Hosts may redirect Paid.html to Paid. A navigation needs an unredirected response.
  if (response.redirected) {
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(response.body, { headers });
  }
  return response;
}

async function networkFirst(request, fallback) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    return offlineCopy(fallback);
  }
  // A busy server can return a real response even though Paid is unavailable.
  if ([408, 429, 500, 502, 503, 504].includes(response.status)) {
    return offlineCopy(fallback).catch(() => response);
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const location = new URL(request.url);
  location.search = '';
  const href = location.href;
  if (href === launch || href === url('Paid')) {
    event.respondWith(offlineCopy(launch).catch(() => fetch(request)));
  } else if (request.mode === 'navigate' && (href === scope || href === url('index.html'))) {
    // Prefer the product page. The stored maker is the fallback for an outage.
    event.respondWith(networkFirst(request, launch));
  } else if (assets.has(href)) {
    event.respondWith(networkFirst(request, href));
  }
});
