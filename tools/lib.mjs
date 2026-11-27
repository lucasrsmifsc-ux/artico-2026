// Utilidades comuns dos scripts. Os dados ficam FORA do repositório, em ../dados.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DADOS = process.env.ARTICO_DADOS || path.resolve(ROOT, '..', 'dados');
export const ARQ_VIAGEM = path.join(DADOS, 'viagem.json');
export const ARQ_SENHA = path.join(DADOS, '.senha');
export const ARQ_HASH = path.join(DADOS, '.token-hash');

export const ID_RE = /^[a-z]{2,8}\/[A-Za-z0-9._~-]{1,80}$/;

export async function lerViagem(arquivo = ARQ_VIAGEM) {
  const data = JSON.parse(await readFile(arquivo, 'utf8'));
  if (!data || typeof data.docs !== 'object') throw new Error('viagem.json precisa ter a chave "docs"');
  return data.docs;
}

export async function lerSenha(arquivo = ARQ_SENHA) {
  const s = (await readFile(arquivo, 'utf8')).replace(/\r?\n$/, '');
  if (!s) throw new Error('arquivo de senha vazio');
  return s;
}

// JSON com chaves em ordem estável, para comparar conteúdo.
export function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

// Confere um horário {local, tz, utc}: o instante `utc`, visto no fuso `tz`, tem de dar `local`.
export function conferirT(t) {
  if (!t || typeof t !== 'object') return 'não é objeto';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t.local || '')) return `local inválido: ${t.local}`;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(t.utc || '')) return `utc inválido: ${t.utc}`;
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('sv-SE', {
      timeZone: t.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  } catch {
    return `fuso inválido: ${t.tz}`;
  }
  const visto = fmt.format(new Date(t.utc)).replace(' ', 'T');
  return visto === t.local ? null : `utc ${t.utc} em ${t.tz} dá ${visto}, não ${t.local}`;
}
