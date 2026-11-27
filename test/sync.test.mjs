import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../app/js/crypto.js';
import { memoryStorage } from '../app/js/idb.js';
import { createStore } from '../app/js/store.js';
import { fakeServer } from './fake-server.mjs';

const config = { tripId: 'teste', kdf: { iterations: 1000, salt: 'AAAAAAAAAAAAAAAAAAAAAA' } };
const PASS = 'quatro palavras de teste';

async function setup() {
  const { authToken } = await C.deriveKeys(PASS, config.kdf.salt, config.kdf.iterations);
  const server = fakeServer(authToken);
  const device = (storage = memoryStorage()) => {
    const net = { on: true };
    const store = createStore({ config, storage, api: server.api, isOnline: () => net.on });
    return { store, net, storage };
  };
  return { server, device };
}

test('senha errada não desbloqueia; senha certa sim', async () => {
  const { device } = await setup();
  const a = device();
  assert.deepEqual(await a.store.init({ demo: false }), { unlocked: false, demo: false });
  assert.deepEqual(await a.store.unlock('senha errada qualquer'), { ok: false, error: 'auth' });
  assert.deepEqual(await a.store.unlock(PASS), { ok: true });
});

test('sem internet na primeira vez o desbloqueio avisa offline', async () => {
  const { device } = await setup();
  const a = device();
  a.net.on = false;
  assert.deepEqual(await a.store.unlock(PASS), { ok: false, error: 'offline' });
});

test('o que um aparelho grava chega ao outro, e o servidor só vê texto cifrado', async () => {
  const { server, device } = await setup();
  const a = device();
  const b = device();
  await a.store.unlock(PASS);
  await b.store.unlock(PASS);
  await a.store.put('exp/jantar', { amountMinor: 85000, currency: 'NOK', note: 'Jantar no Maku' });
  assert.equal(a.store.status().pending, 1);
  await a.store.syncNow();
  assert.equal(a.store.status().pending, 0);
  await b.store.syncNow();
  assert.deepEqual(b.store.get('exp/jantar'), { amountMinor: 85000, currency: 'NOK', note: 'Jantar no Maku' });
  assert.deepEqual(b.store.list('exp/').map((d) => d.id), ['exp/jantar']);
  const raw = JSON.stringify([...server.rows.values()]);
  assert.ok(!raw.includes('Maku') && !raw.includes('85000'));
});

test('alterações feitas offline ficam na fila e sobem quando a rede volta', async () => {
  const { device } = await setup();
  const a = device();
  const b = device();
  await a.store.unlock(PASS);
  await b.store.unlock(PASS);
  a.net.on = false;
  await a.store.put('tick/mala~luvas~lucas', { done: true, by: 'lucas', at: '2026-12-10T10:00:00.000Z' });
  await a.store.syncNow();
  assert.equal(a.store.status().pending, 1);
  assert.equal(a.store.status().error, 'offline');
  assert.equal(a.store.get('tick/mala~luvas~lucas').done, true); // já aparece localmente
  a.net.on = true;
  await a.store.syncNow();
  assert.equal(a.store.status().pending, 0);
  assert.equal(a.store.status().error, null);
  await b.store.syncNow();
  assert.equal(b.store.get('tick/mala~luvas~lucas').done, true);
});

test('a fila sobrevive a fechar e reabrir o app', async () => {
  const { device } = await setup();
  const a = device();
  await a.store.unlock(PASS);
  a.net.on = false;
  await a.store.put('exp/cafe', { amountMinor: 500, currency: 'EUR', at: '2026-12-18T09:00:00.000Z' });
  const again = device(a.storage);
  again.net.on = false;
  assert.deepEqual(await again.store.init({ demo: false }), { unlocked: true, demo: false });
  assert.equal(again.store.status().pending, 1);
  assert.equal(again.store.get('exp/cafe').amountMinor, 500);
  again.net.on = true;
  await again.store.syncNow();
  assert.equal(again.store.status().pending, 0);
});

test('conflito no mesmo item: vence a marcação com `at` mais recente, nos dois aparelhos', async () => {
  const { device } = await setup();
  const a = device();
  const b = device();
  await a.store.unlock(PASS);
  await b.store.unlock(PASS);
  await a.store.put('tick/pendencias~onibus', { done: false, by: 'lucas', at: '2026-12-01T10:00:00.000Z' });
  await a.store.syncNow();
  await b.store.syncNow();
  await a.store.put('tick/pendencias~onibus', { done: true, by: 'lucas', at: '2026-12-02T08:00:00.000Z' });
  await b.store.put('tick/pendencias~onibus', { done: false, by: 'amanda', at: '2026-12-02T09:00:00.000Z' });
  await a.store.syncNow(); // A sobe primeiro
  await b.store.syncNow(); // B recebe conflito; o `at` de B é mais novo, então B reenvia
  await a.store.syncNow();
  assert.equal(a.store.get('tick/pendencias~onibus').by, 'amanda');
  assert.equal(b.store.get('tick/pendencias~onibus').by, 'amanda');
  assert.equal(a.store.status().pending + b.store.status().pending, 0);
});

test('conflito em que o outro lado é mais recente: a alteração local é descartada', async () => {
  const { device } = await setup();
  const a = device();
  const b = device();
  await a.store.unlock(PASS);
  await b.store.unlock(PASS);
  await a.store.put('tick/pendencias~passe', { done: true, by: 'lucas', at: '2026-12-03T12:00:00.000Z' });
  await b.store.put('tick/pendencias~passe', { done: false, by: 'amanda', at: '2026-12-03T11:00:00.000Z' });
  await a.store.syncNow();
  await b.store.syncNow();
  assert.equal(b.store.get('tick/pendencias~passe').by, 'lucas');
  assert.equal(b.store.status().pending, 0);
});

test('apagar um item some dos dois aparelhos', async () => {
  const { device } = await setup();
  const a = device();
  const b = device();
  await a.store.unlock(PASS);
  await b.store.unlock(PASS);
  await a.store.put('exp/errado', { amountMinor: 1, currency: 'BRL' });
  await a.store.syncNow();
  await b.store.syncNow();
  assert.equal(b.store.list('exp/').length, 1);
  await b.store.remove('exp/errado');
  assert.equal(b.store.list('exp/').length, 0);
  await b.store.syncNow();
  await a.store.syncNow();
  assert.equal(a.store.get('exp/errado'), null);
  assert.equal(a.store.list('exp/').length, 0);
});

test('duas edições seguidas antes de sincronizar: sobe só a última', async () => {
  const { server, device } = await setup();
  const a = device();
  await a.store.unlock(PASS);
  await a.store.put('set/rates', { EUR: 6.5, NOK: 0.6 });
  await a.store.put('set/rates', { EUR: 6.7, NOK: 0.62 });
  await a.store.syncNow();
  assert.equal(server.rows.size, 1);
  assert.equal(a.store.get('set/rates').EUR, 6.7);
  assert.equal(a.store.status().pending, 0);
});

test('queda de rede no meio não perde nada', async () => {
  const { server, device } = await setup();
  const a = device();
  await a.store.unlock(PASS);
  await a.store.put('note/n1', { text: 'lembrar do adaptador', at: '2026-12-05T10:00:00.000Z' });
  server.setDown(true);
  await a.store.syncNow();
  assert.equal(a.store.status().pending, 1);
  assert.equal(a.store.status().error, 'offline');
  server.setDown(false);
  await a.store.syncNow();
  assert.equal(a.store.status().pending, 0);
  assert.equal(server.rows.size, 1);
});

test('bloquear o aparelho apaga chaves e dados locais', async () => {
  const { device } = await setup();
  const a = device();
  await a.store.unlock(PASS);
  await a.store.put('note/n1', { text: 'x' });
  await a.store.syncNow();
  await a.store.setMe('amanda');
  await a.store.lock();
  assert.equal(a.store.list('').length, 0);
  assert.equal(a.store.me(), null);
  const again = device(a.storage);
  assert.deepEqual(await again.store.init({ demo: false }), { unlocked: false, demo: false });
});

test('subscribe avisa quando os dados mudam', async () => {
  const { device } = await setup();
  const a = device();
  await a.store.unlock(PASS);
  let n = 0;
  const off = a.store.subscribe(() => { n += 1; });
  await a.store.put('note/n1', { text: 'x' });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(n >= 1);
  off();
});
