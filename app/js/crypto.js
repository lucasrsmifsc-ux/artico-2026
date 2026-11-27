// Cifra de ponta a ponta. O mesmo módulo roda no navegador, no script de
// publicação (Node) e nos testes. Só usa WebCrypto.

const te = new TextEncoder();
const td = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export function b64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

export function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

// A mesma senha digitada com maiúsculas, espaços a mais ou acentos compostos
// de outro jeito precisa dar a mesma chave nos dois celulares e no Mac.
export function normalizePass(pass) {
  return String(pass).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

// senha -> { authToken (64 hex, vai ao servidor), encKeyRaw (32 bytes, fica no aparelho) }
export async function deriveKeys(pass, saltB64u, iterations) {
  const base = await subtle().importKey('raw', te.encode(normalizePass(pass)), 'PBKDF2', false, ['deriveBits']);
  const master = new Uint8Array(await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(saltB64u), iterations }, base, 256));
  const hk = await subtle().importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const zero = new Uint8Array(32);
  const part = async (info) => new Uint8Array(await subtle().deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: zero, info: te.encode(info) }, hk, 256));
  const auth = await part('artico/auth');
  const enc = await part('artico/enc');
  return { authToken: toHex(auth), encKeyRaw: enc };
}

export function importEncKey(raw) {
  return subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// O que o servidor guarda no lugar do token.
export async function tokenHashHex(authTokenHex) {
  return toHex(new Uint8Array(await subtle().digest('SHA-256', fromHex(authTokenHex))));
}

// O id do documento entra como dado autenticado: um texto cifrado copiado
// para outro id não abre.
const aad = (tripId, docId) => te.encode(`artico|1|${tripId}|${docId}`);

export async function encryptDoc(key, tripId, docId, body) {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: aad(tripId, docId) }, key, te.encode(JSON.stringify(body))));
  return `1.${b64u(nonce)}.${b64u(ct)}`;
}

export async function decryptDoc(key, tripId, docId, envelope) {
  const parts = String(envelope).split('.');
  if (parts.length !== 3 || parts[0] !== '1') throw new Error('envelope_invalido');
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: unb64u(parts[1]), additionalData: aad(tripId, docId) }, key, unb64u(parts[2]));
  return JSON.parse(td.decode(pt));
}
