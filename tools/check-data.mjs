#!/usr/bin/env node
// Confere ../dados/viagem.json antes de publicar: ids, horários, referências e fotos.
import { access } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, ID_RE, lerViagem, conferirT } from './lib.mjs';

const docs = await lerViagem(process.argv[2]);
const erros = [];
const avisos = [];
const ids = Object.keys(docs);
const tem = (id) => Object.prototype.hasOwnProperty.call(docs, id);
const porTipo = {};

function horarios(id, obj, caminho = '') {
  if (!obj || typeof obj !== 'object') return;
  if ('local' in obj && 'tz' in obj) {
    const e = conferirT(obj);
    if (e) erros.push(`${id}${caminho}: ${e}`);
    return;
  }
  for (const [k, v] of Object.entries(obj)) horarios(id, v, `${caminho}.${k}`);
}

for (const id of ids) {
  const body = docs[id];
  const tipo = id.split('/')[0];
  porTipo[tipo] = (porTipo[tipo] || 0) + 1;
  if (!ID_RE.test(id)) erros.push(`${id}: id fora do padrão`);
  const tamanho = Buffer.byteLength(JSON.stringify(body));
  if (tamanho > 20000) erros.push(`${id}: ${tamanho} bytes (máximo 20000)`);
  horarios(id, body);

  if (tipo === 'day') {
    if (id !== `day/${body.date}`) erros.push(`${id}: date não bate com o id`);
    const vistos = new Set();
    for (const it of body.items || []) {
      if (!it.id) erros.push(`${id}: item sem id (${it.title})`);
      if (vistos.has(it.id)) erros.push(`${id}: item repetido ${it.id}`);
      vistos.add(it.id);
      if (it.resId && !tem(`res/${it.resId}`)) erros.push(`${id}: resId ${it.resId} não existe`);
      if (it.placeId && !tem(`place/${it.placeId}`)) erros.push(`${id}: placeId ${it.placeId} não existe`);
      if (it.tag && !['fixo', 'reservado', 'reservar', 'confirmar'].includes(it.tag)) erros.push(`${id}: tag ${it.tag}`);
    }
    for (const ph of body.photos || []) {
      try {
        await access(path.join(ROOT, 'app', 'fotos', ph.file));
      } catch {
        erros.push(`${id}: foto ${ph.file} não está em app/fotos`);
      }
      if (!ph.credit) avisos.push(`${id}: foto ${ph.file} sem crédito`);
    }
  }
  if (tipo === 'res') {
    const v = body.verification;
    if (!v || !['doc', 'told', 'pending'].includes(v.status)) erros.push(`${id}: verification.status ausente ou inválido`);
    if (v && !v.source) erros.push(`${id}: verification.source ausente`);
    if (body.placeId && !tem(`place/${body.placeId}`)) erros.push(`${id}: placeId ${body.placeId} não existe`);
    if (v?.status === 'pending' && (body.codes || []).length) erros.push(`${id}: pendente mas tem códigos`);
    if (!['voo', 'hospedagem', 'passeio', 'transporte'].includes(body.kind)) erros.push(`${id}: kind ${body.kind}`);
  }
}

const meta = docs['meta/trip'];
if (!meta) {
  erros.push('falta meta/trip');
} else {
  const stops = new Set((meta.stops || []).map((s) => s.id));
  for (const id of ids.filter((i) => i.startsWith('day/'))) {
    if (!stops.has(docs[id].stopId)) erros.push(`${id}: stopId ${docs[id].stopId} não existe em meta.stops`);
  }
}

const texto = JSON.stringify(docs);
for (const proibido of ['autotransfer', 'bilhetes são separados', 'despachar de novo']) {
  if (texto.toLowerCase().includes(proibido)) erros.push(`texto proibido ainda presente: "${proibido}"`);
}

console.log('Documentos por tipo:', porTipo);
for (const a of avisos) console.log('aviso:', a);
if (erros.length) {
  for (const e of erros) console.error('ERRO:', e);
  process.exit(1);
}
console.log(`OK: ${ids.length} documentos conferidos.`);
