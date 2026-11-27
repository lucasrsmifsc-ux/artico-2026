// Teste manual contra o Supabase real, numa viagem de teste descartável.
//   node test/integracao.mjs hash   -> imprime o hash do token para criar a linha em artico.trips
//   node test/integracao.mjs run    -> dois aparelhos simulados sincronizando de verdade
// A senha de teste vem de ARTICO_TESTE_SENHA.
import assert from 'node:assert/strict';
import { CONFIG } from '../app/config.js';
import * as C from '../app/js/crypto.js';
import { makeApi } from '../app/js/api.js';
import { memoryStorage } from '../app/js/idb.js';
import { createStore } from '../app/js/store.js';

const config = { ...CONFIG, tripId: 'dev-teste', kdf: { ...CONFIG.kdf } };
const pass = process.env.ARTICO_TESTE_SENHA;
if (!pass) { console.error('defina ARTICO_TESTE_SENHA'); process.exit(1); }
const modo = process.argv[2];

if (modo === 'hash') {
  const t0 = performance.now();
  const { authToken } = await C.deriveKeys(pass, config.kdf.salt, config.kdf.iterations);
  console.log(await C.tokenHashHex(authToken));
  console.error(`derivação com ${config.kdf.iterations} iterações: ${Math.round(performance.now() - t0)} ms`);
  process.exit(0);
}

const api = makeApi(config);
const aparelho = () => createStore({ config, storage: memoryStorage(), api });

const errado = aparelho();
assert.deepEqual(await errado.unlock(pass + ' errada'), { ok: false, error: 'auth' });
console.log('1. senha errada recusada');

const a = aparelho();
const b = aparelho();
assert.deepEqual(await a.unlock(pass), { ok: true });
assert.deepEqual(await b.unlock(pass), { ok: true });
console.log('2. dois aparelhos desbloqueados');

const marca = Date.now().toString(36);
await a.put(`exp/${marca}`, { amountMinor: 12345, currency: 'NOK', note: 'teste de integração', at: new Date().toISOString() });
await a.syncNow();
assert.equal(a.status().pending, 0);
assert.equal(a.status().error, null);
await b.syncNow();
assert.equal(b.get(`exp/${marca}`).amountMinor, 12345);
console.log('3. gasto criado em A chegou em B');

await a.put(`tick/x~${marca}`, { done: true, by: 'lucas', at: '2026-12-02T08:00:00.000Z' });
await b.put(`tick/x~${marca}`, { done: false, by: 'amanda', at: '2026-12-02T09:00:00.000Z' });
await a.syncNow();
await b.syncNow();
await a.syncNow();
assert.equal(a.get(`tick/x~${marca}`).by, 'amanda');
assert.equal(b.get(`tick/x~${marca}`).by, 'amanda');
console.log('4. conflito resolvido igual nos dois');

await b.remove(`exp/${marca}`);
await b.syncNow();
await a.syncNow();
assert.equal(a.get(`exp/${marca}`), null);
console.log('5. remoção propagada');

const bruto = await api.pull((await C.deriveKeys(pass, config.kdf.salt, config.kdf.iterations)).authToken, 0);
assert.ok(bruto.ok && bruto.docs.length >= 2);
assert.ok(!JSON.stringify(bruto).includes('teste de integração'));
console.log(`6. servidor guarda ${bruto.docs.length} documentos, só texto cifrado (head ${bruto.head})`);
console.log('OK');
