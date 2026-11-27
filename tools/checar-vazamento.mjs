#!/usr/bin/env node
// Rode antes de cada envio ao GitHub. Procura, em tudo que está no repositório,
// qualquer dado privado da viagem: códigos de reserva, bilhetes, telefones,
// e-mails, a senha e os textos listados em ../dados/.vazamento-extra.txt.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, DADOS, ARQ_SENHA, lerViagem } from './lib.mjs';

const segredos = new Map(); // texto -> de onde veio
const add = (valor, origem) => {
  const s = String(valor || '').trim();
  if (s.length >= 4) segredos.set(s.toLowerCase(), origem);
};

let docs = {};
try { docs = await lerViagem(); } catch { console.log('aviso: sem dados/viagem.json; conferindo só senha e lista extra'); }
for (const [id, body] of Object.entries(docs)) {
  for (const c of body.codes || []) {
    add(c.value, `${id} (${c.label})`);
    add(String(c.value).replace(/[^A-Za-z0-9]/g, ''), `${id} (${c.label}, sem pontuação)`);
  }
  for (const campo of ['phone', 'email']) {
    const v = body.contact?.[campo] ?? body[campo];
    if (v) { add(v, `${id} (${campo})`); add(String(v).replace(/[\s()-]/g, ''), `${id} (${campo})`); }
  }
  if (body.counter?.headline) add(body.counter.headline, `${id} (balcão)`);
  for (const l of body.counter?.lines || []) if (/\//.test(l)) add(l, `${id} (nome no balcão)`);
}
try { add((await readFile(ARQ_SENHA, 'utf8')).trim(), 'senha'); } catch { /* ainda não definida */ }
try {
  for (const l of (await readFile(path.join(DADOS, '.vazamento-extra.txt'), 'utf8')).split('\n')) add(l, 'lista extra');
} catch { /* opcional */ }

const IGNORAR = new Set(['.git', 'node_modules']);
async function* arquivos(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (IGNORAR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* arquivos(p); else yield p;
  }
}

const achados = [];
let n = 0;
for await (const arq of arquivos(ROOT)) {
  n += 1;
  const texto = (await readFile(arq)).toString('latin1').toLowerCase();
  for (const [s, origem] of segredos) {
    if (texto.includes(Buffer.from(s, 'utf8').toString('latin1'))) achados.push(`${path.relative(ROOT, arq)}: contém ${origem}`);
  }
}

if (achados.length) {
  console.error('VAZAMENTO: não envie ao GitHub.');
  for (const a of achados) console.error('  ' + a);
  process.exit(1);
}
console.log(`OK: ${n} arquivos conferidos contra ${segredos.size} textos privados; nada encontrado.`);
