/* Small, bounded offline queue for consented driver location events. */
(function () {
  "use strict";
  const DB_NAME = "servicio-ghost-location";
  const STORE = "outbox";
  const MAX_EVENTS = 100;
  const MAX_AGE_MS = 8 * 60 * 1000;

  function openDb() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB unavailable"));
    return new Promise(function (resolve, reject) {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = function () {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "event_id" });
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("IndexedDB open failed")); };
    });
  }

  async function withStore(mode, action) {
    const db = await openDb();
    return new Promise(function (resolve, reject) {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      try { result = action(store); }
      catch (error) { db.close(); reject(error); return; }
      tx.oncomplete = function () { db.close(); resolve(result && result.result); };
      tx.onerror = function () { db.close(); reject(tx.error || new Error("IndexedDB transaction failed")); };
      tx.onabort = function () { db.close(); reject(tx.error || new Error("IndexedDB transaction aborted")); };
    });
  }

  async function list() {
    const all = await withStore("readonly", function (store) { return store.getAll(); });
    const now = Date.now();
    const valid = (all || []).filter(function (item) { return item.expires_at > now; });
    const expired = (all || []).filter(function (item) { return item.expires_at <= now; });
    for (const item of expired) await remove(item.event_id);
    return valid.sort(function (a, b) { return a.captured_at.localeCompare(b.captured_at); });
  }

  async function enqueue(event) {
    const current = await list();
    if (current.some(function (item) { return item.event_id === event.event_id; })) return;
    const item = Object.assign({}, event, { expires_at: Date.now() + MAX_AGE_MS });
    while (current.length >= MAX_EVENTS) {
      const oldest = current.shift();
      await remove(oldest.event_id);
    }
    await withStore("readwrite", function (store) { return store.put(item); });
  }

  async function remove(eventId) {
    try { await withStore("readwrite", function (store) { return store.delete(eventId); }); }
    catch (_) {}
  }

  async function clear() {
    try { await withStore("readwrite", function (store) { return store.clear(); }); }
    catch (_) {}
  }

  window.LocationOutbox = { list: list, enqueue: enqueue, remove: remove, clear: clear };
})();
