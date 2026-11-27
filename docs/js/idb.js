// Armazenamento local. Duas implementações com a mesma interface:
// IndexedDB (navegador) e memória (testes e script de publicação).
// Cada operação abre a própria transação; nada de WebCrypto dentro delas.

const DB_NAME = 'artico';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('idb_bloqueado'));
  });
}

export function idbStorage() {
  let dbp = null;
  const db = () => (dbp ||= openDb());

  async function tx(stores, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(stores, mode);
      let out;
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('idb_abortado'));
      out = fn(t);
    });
  }
  const reqValue = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  return {
    async kvGet(key) {
      const d = await db();
      return reqValue(d.transaction('kv').objectStore('kv').get(key));
    },
    kvSet: (key, value) => tx('kv', 'readwrite', (t) => { t.objectStore('kv').put(value, key); }),
    kvDel: (key) => tx('kv', 'readwrite', (t) => { t.objectStore('kv').delete(key); }),
    async docsAll() {
      const d = await db();
      return reqValue(d.transaction('docs').objectStore('docs').getAll());
    },
    docsPutMany: (rows) => tx('docs', 'readwrite', (t) => {
      const s = t.objectStore('docs');
      for (const r of rows) s.put(r);
    }),
    async outboxAll() {
      const d = await db();
      return reqValue(d.transaction('outbox').objectStore('outbox').getAll());
    },
    outboxPut: (row) => tx('outbox', 'readwrite', (t) => { t.objectStore('outbox').put(row); }),
    outboxDel: (id) => tx('outbox', 'readwrite', (t) => { t.objectStore('outbox').delete(id); }),
    clearAll: () => tx(['kv', 'docs', 'outbox'], 'readwrite', (t) => {
      t.objectStore('kv').clear();
      t.objectStore('docs').clear();
      t.objectStore('outbox').clear();
    }),
  };
}

export function memoryStorage() {
  const kv = new Map();
  const docs = new Map();
  const outbox = new Map();
  const copy = (v) => (v === undefined ? undefined : structuredClone(v));
  return {
    async kvGet(key) { return copy(kv.get(key)); },
    async kvSet(key, value) { kv.set(key, copy(value)); },
    async kvDel(key) { kv.delete(key); },
    async docsAll() { return [...docs.values()].map(copy); },
    async docsPutMany(rows) { for (const r of rows) docs.set(r.id, copy(r)); },
    async outboxAll() { return [...outbox.values()].map(copy); },
    async outboxPut(row) { outbox.set(row.id, copy(row)); },
    async outboxDel(id) { outbox.delete(id); },
    async clearAll() { kv.clear(); docs.clear(); outbox.clear(); },
  };
}
