#!/usr/bin/env node
// Servidor estático simples, sem dependências, para app/ (desenvolvimento) ou docs/ (build).
//
//   node tools/serve.mjs app 4173      http://localhost:4173/?demo=1
//   node tools/serve.mjs docs 4174     confere o build, com service worker
//
// Só escuta em 127.0.0.1. Nada é guardado em cache pelo navegador (Cache-Control: no-store).
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dirArg = process.argv[2] || 'app';
const port = Number(process.argv[3] || 4173);
const base = path.resolve(ROOT, dirArg);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function fileFor(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const full = path.resolve(base, `.${path.posix.normalize(`/${decoded}`)}`);
  if (full !== base && !full.startsWith(base + path.sep)) return null; // nada fora da pasta servida
  try {
    const info = await stat(full);
    if (info.isDirectory()) {
      const index = path.join(full, 'index.html');
      return (await stat(index)).isFile() ? index : null;
    }
    return info.isFile() ? full : null;
  } catch {
    return null;
  }
}

function send(res, status, file, method) {
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') { res.end(); return; }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = await fileFor(pathname);
  if (file) { send(res, 200, file, req.method); return; }
  const notFound = await fileFor('/404.html');
  if (notFound) { send(res, 404, notFound, req.method); return; }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404');
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `A porta ${port} já está em uso.` : err.message);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Servindo ${path.relative(ROOT, base) || '.'}/ em http://localhost:${port}/`);
  if (dirArg === 'app') console.log(`Demo: http://localhost:${port}/?demo=1   (service worker só com ?sw=1 e a pasta docs/)`);
});
