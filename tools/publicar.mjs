#!/usr/bin/env node
// Cifra ../dados/viagem.json e envia só o que mudou, pelo mesmo caminho que os
// celulares usam. Não imprime conteúdo, só contagens e ids.
//   node tools/publicar.mjs            envia
//   node tools/publicar.mjs --dry-run  mostra o que mudaria
import { CONFIG } from '../app/config.js';
import * as C from '../app/js/crypto.js';
import { makeApi } from '../app/js/api.js';
import { lerViagem, lerSenha, canonico } from './lib.mjs';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const tripArg = args.find((a) => a.startsWith('--trip='));
const config = { ...CONFIG, tripId: tripArg ? tripArg.slice(7) : CONFIG.tripId };
const senhaArg = args.find((a) => a.startsWith('--senha-arquivo='));
// Tipos que pertencem ao Mac: o que sumir do arquivo é apagado no servidor.
const DO_MAC = ['meta/', 'day/', 'res/', 'place/', 'info/'];

const local = await lerViagem();
const { authToken, encKeyRaw } = await C.deriveKeys(await lerSenha(senhaArg ? senhaArg.slice(16) : undefined), config.kdf.salt, config.kdf.iterations);
const key = await C.importEncKey(encKeyRaw);
const api = makeApi(config);

async function baixarTudo() {
  const remoto = new Map();
  let since = 0;
  for (;;) {
    const r = await api.pull(authToken, since);
    if (!r.ok) throw new Error(`servidor recusou: ${r.error}`);
    for (const d of r.docs) {
      let body = null;
      if (!d.del) {
        try { body = await C.decryptDoc(key, config.tripId, d.id, d.ct); } catch { body = undefined; }
      }
      remoto.set(d.id, { rev: d.rev, del: d.del, body });
      since = Math.max(since, d.rev);
    }
    if (r.docs.length < 500) break;
  }
  return remoto;
}

async function planejar(remoto) {
  const envio = [];
  const resumo = { novos: [], alterados: [], apagados: [], iguais: 0 };
  for (const [id, body] of Object.entries(local)) {
    const r = remoto.get(id);
    if (r && !r.del && r.body !== undefined && canonico(r.body) === canonico(body)) { resumo.iguais += 1; continue; }
    (r ? resumo.alterados : resumo.novos).push(id);
    envio.push({ id, base: r ? r.rev : 0, ct: await C.encryptDoc(key, config.tripId, id, body), del: false });
  }
  for (const [id, r] of remoto) {
    if (r.del || id in local) continue;
    const doMac = DO_MAC.some((p) => id.startsWith(p)) || (id.startsWith('item/') && r.body?.src === 'mac');
    if (!doMac) continue;
    resumo.apagados.push(id);
    envio.push({ id, base: r.rev, ct: await C.encryptDoc(key, config.tripId, id, {}), del: true });
  }
  return { envio, resumo };
}

let { envio, resumo } = await planejar(await baixarTudo());
console.log(`Viagem "${config.tripId}": ${resumo.novos.length} novos, ${resumo.alterados.length} alterados, ${resumo.apagados.length} apagados, ${resumo.iguais} sem mudança.`);
for (const [nome, lista] of Object.entries({ novos: resumo.novos, alterados: resumo.alterados, apagados: resumo.apagados })) {
  if (lista.length) console.log(`  ${nome}: ${lista.join(', ')}`);
}
if (dry) { console.log('(--dry-run: nada foi enviado)'); process.exit(0); }

for (let tentativa = 0; tentativa < 3 && envio.length; tentativa++) {
  const conflitos = [];
  for (let i = 0; i < envio.length; i += 50) {
    const r = await api.push(authToken, envio.slice(i, i + 50));
    if (!r.ok) throw new Error(`servidor recusou: ${r.error}`);
    for (const res of r.results) {
      if (res.status === 'conflict') conflitos.push(res.id);
      else if (res.status !== 'ok') throw new Error(`${res.id}: ${res.status}`);
    }
  }
  if (!conflitos.length) { envio = []; break; }
  console.log(`  ${conflitos.length} conflito(s); relendo o servidor e tentando de novo.`);
  ({ envio } = await planejar(await baixarTudo()));
}
if (envio.length) { console.error('Não consegui enviar tudo depois de 3 tentativas.'); process.exit(1); }
console.log('Publicado.');
