import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as C from '../app/js/crypto.js';

const SALT = 'AAAAAAAAAAAAAAAAAAAAAA';
const ITER = 1000;

test('a mesma senha escrita de formas diferentes dá as mesmas chaves', async () => {
  const a = await C.deriveKeys('Aurora  Boreal em Levi', SALT, ITER);
  const b = await C.deriveKeys('  aurora boreal   em levi ', SALT, ITER);
  assert.equal(a.authToken, b.authToken);
  assert.deepEqual([...a.encKeyRaw], [...b.encKeyRaw]);
  assert.match(a.authToken, /^[0-9a-f]{64}$/);
  assert.equal(a.encKeyRaw.length, 32);
});

test('senhas diferentes dão chaves diferentes, e token e chave não coincidem', async () => {
  const a = await C.deriveKeys('senha um dois tres', SALT, ITER);
  const b = await C.deriveKeys('senha um dois quatro', SALT, ITER);
  assert.notEqual(a.authToken, b.authToken);
  assert.notEqual(a.authToken, C.toHex(a.encKeyRaw));
});

test('o hash do token bate com o SHA-256 que o Postgres calcula', async () => {
  const { authToken } = await C.deriveKeys('qualquer coisa aqui', SALT, ITER);
  const esperado = createHash('sha256').update(Buffer.from(authToken, 'hex')).digest('hex');
  assert.equal(await C.tokenHashHex(authToken), esperado);
});

test('cifra e decifra um documento com acentos', async () => {
  const { encKeyRaw } = await C.deriveKeys('senha de teste', SALT, ITER);
  const key = await C.importEncKey(encKeyRaw);
  const body = { title: 'Iglu em Levi, sábado', n: 3, lista: ['café', 'não'] };
  const env = await C.encryptDoc(key, 'viagem', 'res/iglu', body);
  assert.match(env, /^1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await C.decryptDoc(key, 'viagem', 'res/iglu', env), body);
});

test('o mesmo conteúdo cifrado duas vezes dá textos diferentes', async () => {
  const key = await C.importEncKey((await C.deriveKeys('senha de teste', SALT, ITER)).encKeyRaw);
  const a = await C.encryptDoc(key, 'viagem', 'res/x', { a: 1 });
  const b = await C.encryptDoc(key, 'viagem', 'res/x', { a: 1 });
  assert.notEqual(a, b);
});

test('texto cifrado de um documento não abre com o id de outro, nem em outra viagem', async () => {
  const key = await C.importEncKey((await C.deriveKeys('senha de teste', SALT, ITER)).encKeyRaw);
  const env = await C.encryptDoc(key, 'viagem', 'res/iglu', { codigo: '1234' });
  await assert.rejects(C.decryptDoc(key, 'viagem', 'res/outro', env));
  await assert.rejects(C.decryptDoc(key, 'outra-viagem', 'res/iglu', env));
});

test('não abre com outra chave nem depois de adulterado', async () => {
  const k1 = await C.importEncKey((await C.deriveKeys('senha certa aqui', SALT, ITER)).encKeyRaw);
  const k2 = await C.importEncKey((await C.deriveKeys('senha errada aqui', SALT, ITER)).encKeyRaw);
  const env = await C.encryptDoc(k1, 'viagem', 'res/iglu', { codigo: '1234' });
  await assert.rejects(C.decryptDoc(k2, 'viagem', 'res/iglu', env));
  const [v, n, ct] = env.split('.');
  const bytes = C.unb64u(ct);
  bytes[0] ^= 1;
  await assert.rejects(C.decryptDoc(k1, 'viagem', 'res/iglu', `${v}.${n}.${C.b64u(bytes)}`));
  await assert.rejects(C.decryptDoc(k1, 'viagem', 'res/iglu', 'lixo'));
});
