// Estado do app: documentos decifrados em memória, cópia cifrada no aparelho,
// fila de saída para o que foi feito offline e sincronização com o servidor.
//
// Regras de sincronização:
// - a ordem é sempre a revisão do servidor, nunca o relógio do celular;
// - cada gravação leva a revisão que o aparelho conhecia (`base`); se o servidor
//   tiver outra, devolve conflito e o conteúdo atual;
// - no conflito, se os dois lados têm o campo `at`, vence o mais recente;
//   sem `at`, vence a alteração local (é reenviada com a nova base).

import { CONFIG } from '../config.js';
import * as C from './crypto.js';
import { idbStorage } from './idb.js';
import { makeApi } from './api.js';
import { startAutoSync } from './sync.js';

const PAGE = 500;
const BATCH = 50;

export function createStore({ config, storage, api, isOnline = () => true, demoUrl = null, onReady = null }) {
  const docs = new Map();    // id -> { rev, ct, del, body }
  const outbox = new Map();  // id -> { id, base, ct, del, body }
  const subs = new Set();

  let key = null;
  let token = null;
  let unlocked = false;
  let demo = false;
  let meId = null;
  let cursor = 0;
  let lastSyncAt = null;
  let syncing = false;
  let running = null;
  let queued = null;
  let error = null;
  let halted = false;
  let persisted = null;
  let notifyQueued = false;
  let timer = null;

  function notify() {
    if (notifyQueued) return;
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      for (const fn of [...subs]) {
        try { fn(); } catch (e) { console.error(e); }
      }
    });
  }

  function view(id) {
    const o = outbox.get(id);
    if (o) return o.del ? null : o.body;
    const d = docs.get(id);
    return d && !d.del ? d.body : null;
  }

  async function open(id, ct) {
    try {
      return await C.decryptDoc(key, config.tripId, id, ct);
    } catch {
      console.warn('documento ilegível:', id);
      return null;
    }
  }

  async function applyRemote(list) {
    const rows = [];
    for (const d of list) {
      const body = d.del ? null : await open(d.id, d.ct);
      docs.set(d.id, { rev: d.rev, ct: d.ct, del: !!d.del || body === null, body });
      rows.push({ id: d.id, rev: d.rev, ct: d.ct, del: !!d.del });
      if (d.rev > cursor) cursor = d.rev;
    }
    if (rows.length) {
      await storage.docsPutMany(rows);
      await storage.kvSet('cursor', cursor);
    }
  }

  async function loadLocal() {
    docs.clear();
    outbox.clear();
    for (const r of await storage.docsAll()) {
      const body = r.del ? null : await open(r.id, r.ct);
      docs.set(r.id, { rev: r.rev, ct: r.ct, del: !!r.del || body === null, body });
    }
    for (const r of await storage.outboxAll()) {
      const body = r.del ? null : await open(r.id, r.ct);
      outbox.set(r.id, { id: r.id, base: r.base, ct: r.ct, del: !!r.del, body });
    }
  }

  function askPersist() {
    const st = globalThis.navigator?.storage;
    if (!st?.persist) return;
    st.persist().then((v) => { persisted = v; notify(); }).catch(() => {});
  }

  function schedule(ms = 400) {
    if (demo) return;
    clearTimeout(timer);
    timer = setTimeout(() => { run(false); }, ms);
  }

  const saveOutbox = (e) => storage.outboxPut({ id: e.id, base: e.base, ct: e.ct, del: e.del });

  async function settle(res, sent) {
    if (!sent) return;
    const cur = outbox.get(res.id);
    if (res.status === 'ok') {
      docs.set(res.id, { rev: res.rev, ct: sent.ct, del: sent.del, body: sent.del ? null : sent.body });
      await storage.docsPutMany([{ id: res.id, rev: res.rev, ct: sent.ct, del: sent.del }]);
      if (!cur) return;
      if (cur.ct === sent.ct) {
        outbox.delete(res.id);
        await storage.outboxDel(res.id);
      } else {
        cur.base = res.rev; // mudou de novo durante o envio
        await saveOutbox(cur);
      }
      return;
    }
    if (res.status === 'conflict') {
      const remoteBody = res.del ? null : await open(res.id, res.ct);
      docs.set(res.id, { rev: res.rev, ct: res.ct, del: !!res.del || remoteBody === null, body: remoteBody });
      await storage.docsPutMany([{ id: res.id, rev: res.rev, ct: res.ct, del: !!res.del }]);
      if (!cur) return;
      const localAt = cur.del ? null : cur.body?.at;
      const remoteAt = remoteBody?.at;
      const remoteWins = Boolean(localAt && remoteAt && String(remoteAt) >= String(localAt));
      if (remoteWins) {
        outbox.delete(res.id);
        await storage.outboxDel(res.id);
      } else {
        cur.base = res.rev;
        await saveOutbox(cur);
      }
      return;
    }
    // 'invalid' ou 'full': o servidor recusou; não insistir
    outbox.delete(res.id);
    await storage.outboxDel(res.id);
    error = 'server';
  }

  function refused(code) {
    error = code === 'auth' || code === 'locked' ? code : 'server';
    if (code === 'auth' || code === 'locked') halted = true;
  }

  // Uma sincronização por vez. Quem pede outra durante uma em curso recebe uma
  // promessa que só resolve depois de mais um ciclo completo, para que
  // `await store.syncNow()` signifique "o que eu tinha gravado já subiu".
  function run(force) {
    if (!unlocked || demo) return Promise.resolve();
    if (force) halted = false;
    if (halted) return Promise.resolve();
    if (!running) {
      running = cycle().finally(() => { running = null; });
      return running;
    }
    if (!queued) queued = running.then(() => { queued = null; return run(false); });
    return queued;
  }

  async function cycle() {
    syncing = true;
    notify();
    try {
      if (!isOnline()) throw new Error('offline');
      for (;;) {
        const r = await api.pull(token, cursor);
        if (!r?.ok) { refused(r?.error); return; }
        await applyRemote(r.docs);
        if (r.docs.length < PAGE) break;
      }
      for (let round = 0; round < 6 && outbox.size > 0; round++) {
        const batch = [...outbox.values()].slice(0, BATCH).map((e) => ({ ...e }));
        const r = await api.push(token, batch.map(({ id, base, ct, del }) => ({ id, base, ct, del })));
        if (!r?.ok) { refused(r?.error); return; }
        for (const res of r.results) await settle(res, batch.find((b) => b.id === res.id));
      }
      lastSyncAt = Date.now();
      await storage.kvSet('lastSyncAt', lastSyncAt);
      if (error !== 'server') error = null;
    } catch (e) {
      error = e?.http ? 'server' : 'offline';
    } finally {
      syncing = false;
      notify();
    }
  }

  const api_ = {
    async init(opts = {}) {
      const wantDemo = opts.demo ?? /[?&]demo=1(?:&|$)/.test(globalThis.location?.search || '');
      if (wantDemo && demoUrl) {
        const res = await fetch(demoUrl, { cache: 'no-store' });
        const data = await res.json();
        docs.clear();
        outbox.clear();
        for (const [id, body] of Object.entries(data.docs || {})) docs.set(id, { rev: 0, ct: '', del: false, body });
        demo = true;
        unlocked = true;
        meId = meId || 'lucas';
        return { unlocked: true, demo: true };
      }
      const keys = await storage.kvGet('keys');
      meId = (await storage.kvGet('me')) ?? null;
      cursor = (await storage.kvGet('cursor')) ?? 0;
      lastSyncAt = (await storage.kvGet('lastSyncAt')) ?? null;
      if (!keys) return { unlocked: false, demo: false };
      token = keys.authToken;
      key = await C.importEncKey(keys.encKeyRaw);
      await loadLocal();
      unlocked = true;
      askPersist();
      onReady?.(api_);
      schedule(0);
      return { unlocked: true, demo: false };
    },

    async unlock(pass) {
      if (!isOnline()) return { ok: false, error: 'offline' };
      let keys;
      try {
        keys = await C.deriveKeys(pass, config.kdf.salt, config.kdf.iterations);
      } catch {
        return { ok: false, error: 'server' };
      }
      let first;
      try {
        first = await api.pull(keys.authToken, 0);
      } catch (e) {
        return { ok: false, error: e?.http ? 'server' : 'offline' };
      }
      if (!first?.ok) {
        const code = first?.error;
        return { ok: false, error: code === 'auth' || code === 'locked' ? code : 'server' };
      }
      token = keys.authToken;
      key = await C.importEncKey(keys.encKeyRaw);
      await storage.kvSet('keys', { authToken: token, encKeyRaw: keys.encKeyRaw });
      unlocked = true;
      halted = false;
      error = null;
      cursor = 0;
      await applyRemote(first.docs);
      try {
        let got = first.docs.length;
        while (got === PAGE) {
          const r = await api.pull(token, cursor);
          if (!r?.ok) break;
          await applyRemote(r.docs);
          got = r.docs.length;
        }
      } catch { /* o resto vem na próxima sincronização */ }
      lastSyncAt = Date.now();
      await storage.kvSet('lastSyncAt', lastSyncAt);
      askPersist();
      onReady?.(api_);
      notify();
      return { ok: true };
    },

    async lock() {
      clearTimeout(timer);
      await storage.clearAll();
      docs.clear();
      outbox.clear();
      key = null;
      token = null;
      unlocked = false;
      demo = false;
      meId = null;
      cursor = 0;
      lastSyncAt = null;
      error = null;
      halted = false;
      notify();
    },

    list(prefix = '') {
      const ids = new Set();
      for (const id of docs.keys()) if (id.startsWith(prefix)) ids.add(id);
      for (const id of outbox.keys()) if (id.startsWith(prefix)) ids.add(id);
      const out = [];
      for (const id of [...ids].sort()) {
        const body = view(id);
        if (body) out.push({ id, ...body });
      }
      return out;
    },

    get(id) {
      const body = view(id);
      return body ? structuredClone(body) : null;
    },

    async put(id, body) {
      if (!unlocked) throw new Error('bloqueado');
      const clean = structuredClone(body);
      delete clean.id;
      if (demo) {
        docs.set(id, { rev: 0, ct: '', del: false, body: clean });
        notify();
        return;
      }
      const ct = await C.encryptDoc(key, config.tripId, id, clean);
      const prev = outbox.get(id);
      const entry = { id, base: prev ? prev.base : (docs.get(id)?.rev ?? 0), ct, del: false, body: clean };
      outbox.set(id, entry);
      await saveOutbox(entry);
      notify();
      schedule();
    },

    async remove(id) {
      if (!unlocked) throw new Error('bloqueado');
      if (demo) {
        docs.delete(id);
        notify();
        return;
      }
      const ct = await C.encryptDoc(key, config.tripId, id, {});
      const prev = outbox.get(id);
      const entry = { id, base: prev ? prev.base : (docs.get(id)?.rev ?? 0), ct, del: true, body: null };
      outbox.set(id, entry);
      await saveOutbox(entry);
      notify();
      schedule();
    },

    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },

    status() {
      return { online: isOnline(), syncing, lastSyncAt, pending: outbox.size, error, persisted, demo, unlocked };
    },

    syncNow: () => run(true),   // pedido explícito: tenta mesmo depois de erro de senha
    autoSync: () => run(false), // temporizador: respeita a pausa após erro de senha
    touch: () => notify(),

    me: () => meId,
    async setMe(id) {
      meId = id;
      if (!demo) await storage.kvSet('me', id);
      notify();
    },

    newId: () => globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16),
  };
  return api_;
}

let stopAuto = null;

// Só em desenvolvimento (localhost): `?trip=<id>` aponta para uma viagem de teste.
function configAtiva() {
  const loc = globalThis.location;
  if (!loc || !['localhost', '127.0.0.1'].includes(loc.hostname)) return CONFIG;
  const trip = new URLSearchParams(loc.search).get('trip');
  return trip && /^[a-z0-9-]{3,32}$/.test(trip) ? { ...CONFIG, tripId: trip } : CONFIG;
}
const ATIVA = configAtiva();

export const store = typeof indexedDB === 'undefined' ? null : createStore({
  config: ATIVA,
  storage: idbStorage(),
  api: makeApi(ATIVA),
  isOnline: () => globalThis.navigator?.onLine !== false,
  demoUrl: './dev/demo.json',
  onReady: (s) => { stopAuto ||= startAutoSync(s); },
});
