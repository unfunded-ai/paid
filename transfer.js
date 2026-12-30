/* Read the original Paid book only for the installer on Paid's own address. */
(() => {
  'use strict';
  const installer = 'https://paid.unfunded.ai';
  if (location.origin !== 'https://unfunded.ai' || self === top || parent !== top) return;
  const ancestors = location.ancestorOrigins;
  if (ancestors && (ancestors.length !== 1 || ancestors[0] !== installer)) return;

  const status = (value, details) => ({type: 'paid-status', status: value, ...details});
  const fail = () => status('error');
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const fields = (value, keys) => object(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));

  // Inspect the envelope only. Keep the original bytes and never ask for a password.
  function describe(book) {
    if (!fields(book, ['rev', 'data']) || !Number.isSafeInteger(book.rev) || book.rev < 1) return fail();
    const {rev, data} = book;
    if (!object(data)) return fail();
    if (Object.hasOwn(data, 'paidLock')) {
      if (!fields(data, ['paidLock', 'language', 'salt', 'iv', 'contents']) || data.paidLock !== 1 ||
          !['en', 'es'].includes(data.language) || typeof data.salt !== 'string' || data.salt.length !== 24 ||
          typeof data.iv !== 'string' || data.iv.length !== 16 ||
          !(data.contents instanceof ArrayBuffer) || data.contents.byteLength <= 16) return fail();
      return status('available', {rev, count: null, locked: true});
    }
    let businesses = [data];
    if (data.version === 4) {
      businesses = data.businesses;
      if (!fields(data, ['version', 'language', 'current', 'businesses']) ||
          !['en', 'es'].includes(data.language) || !Array.isArray(businesses) ||
          businesses.length < 1 || businesses.length > 500 || !Number.isInteger(data.current) ||
          data.current < 0 || data.current >= businesses.length) return fail();
    }
    let count = 0;
    for (const business of businesses) {
      if (!object(business) || ![1, 2, 3].includes(business.version) ||
          !Array.isArray(business.docs) || !object(business.defaults) ||
          Object.hasOwn(business, 'link') || Object.hasOwn(business, 'paidLink')) return fail();
      count += business.docs.length;
    }
    return status('available', {rev, count, locked: false});
  }

  function read(db) {
    if (db.version !== 1 || db.objectStoreNames.length !== 1 ||
        !db.objectStoreNames.contains('records')) return fail();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readonly');
      const store = tx.objectStore('records');
      if (store.keyPath !== null || store.autoIncrement || store.indexNames.length) return resolve(fail());
      // Check both keys and the book in one snapshot. Never read a connection's value.
      const keys = store.getAllKeys(undefined, 3);
      let result = fail();
      keys.onsuccess = () => {
        if (!keys.result.length) result = status('empty');
        else if (keys.result.some(key => key !== 'book' && key !== 'link')) return;
        else if (keys.result.includes('link')) result = status('linked');
        else {
          const get = store.get('book');
          get.onsuccess = () => { result = {book: get.result}; };
        }
      };
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(result);
    });
  }

  async function snapshot() {
    // Never open a nonexistent database to look for records.
    const meta = (await indexedDB.databases()).find(db => db.name === 'boing-paid');
    if (!meta) return status('empty');
    if (meta.version !== 1) return fail();
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('boing-paid', 1);
      // The database could disappear between enumeration and opening.
      req.onupgradeneeded = () => req.transaction.abort();
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    try {
      return await read(db);
    } finally {
      db.close();
    }
  }

  let offered = null, busy = false;
  addEventListener('message', async event => {
    if (event.origin !== installer || event.source !== parent || busy) return;
    const message = event.data;
    if (message?.type !== 'paid-inspect' && message?.type !== 'paid-copy') return;
    const copy = message.type === 'paid-copy';
    const inspected = offered;
    offered = null;
    busy = true;
    try {
      const result = await snapshot();
      const info = result.type === 'paid-status' ? result : describe(result.book);
      // The installer sends paid-copy only after a click. Require a matching
      // inspection in this same frame and recheck for changes on every request.
      if (info.status === 'available' && copy && message.rev === inspected && info.rev === inspected) {
        parent.postMessage({type: 'paid-book', book: result.book}, installer);
      } else {
        if (!copy && info.status === 'available') offered = info.rev;
        parent.postMessage(info, installer);
      }
    } catch {
      offered = null;
      parent.postMessage(fail(), installer);
    } finally {
      busy = false;
    }
  });
})();
