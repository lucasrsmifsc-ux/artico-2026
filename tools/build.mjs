#!/usr/bin/env node
// Gera docs/ (o que o GitHub Pages serve) a partir de app/:
// copia tudo menos dev/, calcula a versão pelo conteúdo, grava version.json e sw.js.
//
//   node tools/build.mjs                  falha se algum import local apontar para arquivo que não existe
//   node tools/build.mjs --allow-missing  só avisa (útil enquanto partes do app ainda estão sendo escritas)
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'app');
const OUT = path.join(ROOT, 'docs');
const TEMPLATE = 'sw.template.js';
const allowMissing = process.argv.includes('--allow-missing');

// Não vão para docs/.
const SKIP_DIRS = new Set(['dev']);
const SKIP_FILES = new Set([TEMPLATE, '.DS_Store']);
// Vão para docs/, mas não entram no cache offline (não são necessários para o app abrir).
const NO_PRECACHE = [/^404\.html$/, /^fonts\/.*\.txt$/, /^icons\/.*\.svg$/];

const posix = (p) => p.split(path.sep).join('/');

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = posix(path.relative(base, full));
    if (entry.isDirectory()) {
      if (base === dir && SKIP_DIRS.has(entry.name)) continue;
      out.push(...await walk(full, base));
    } else if (entry.isFile() && !SKIP_FILES.has(entry.name)) {
      out.push(rel);
    }
  }
  return out.sort();
}

/** Imports relativos (estáticos, dinâmicos e de CSS) que apontam para arquivo inexistente. */
async function missingImports(files) {
  const missing = [];
  const known = new Set(files);
  for (const rel of files) {
    const isJs = rel.endsWith('.js');
    const isCss = rel.endsWith('.css');
    const isHtml = rel.endsWith('.html');
    if (!isJs && !isCss && !isHtml) continue;
    const text = await readFile(path.join(SRC, rel), 'utf8');
    const refs = [];
    if (isJs) {
      for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)) refs.push(m[1]);
    } else if (isCss) {
      for (const m of text.matchAll(/url\(\s*["']?(\.{1,2}\/[^"')]+)["']?\s*\)/g)) refs.push(m[1]);
    } else {
      for (const m of text.matchAll(/(?:src|href)="(\.\/[^"#?]+)"/g)) refs.push(m[1]);
    }
    for (const ref of refs) {
      const target = posix(path.normalize(path.join(path.dirname(rel), ref)));
      if (target === '' || target === '.') continue; // "./" = a própria casca
      if (!known.has(target)) missing.push(`${rel} -> ${ref}`);
    }
  }
  return missing;
}

const files = await walk(SRC);
if (!files.includes('index.html')) throw new Error('app/index.html não existe');

const missing = await missingImports(files);
if (missing.length) {
  for (const m of missing) console.error(`${allowMissing ? 'aviso' : 'ERRO'}: referência sem arquivo: ${m}`);
  if (!allowMissing) {
    console.error('Build interrompido. Use --allow-missing para gerar mesmo assim.');
    process.exit(1);
  }
}

// Versão = hash do conteúdo (caminhos + bytes) de tudo que é publicado, mais o molde do SW.
const hash = createHash('sha256');
for (const rel of files) {
  hash.update(rel);
  hash.update('\0');
  hash.update(await readFile(path.join(SRC, rel)));
  hash.update('\0');
}
const template = await readFile(path.join(SRC, TEMPLATE), 'utf8');
hash.update(template);
const version = hash.digest('hex').slice(0, 12);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const rel of files) {
  const to = path.join(OUT, rel);
  await mkdir(path.dirname(to), { recursive: true });
  await cp(path.join(SRC, rel), to);
}

const builtAt = new Date().toISOString();
await writeFile(path.join(OUT, 'version.json'), `${JSON.stringify({ version, builtAt }, null, 2)}\n`);
await writeFile(path.join(OUT, '.nojekyll'), '');

const precache = [...files, 'version.json']
  .filter((rel) => !NO_PRECACHE.some((re) => re.test(rel)))
  .sort()
  .map((rel) => `./${rel}`);

if (!template.includes("'__VERSION__'") || !template.includes('/*__FILES__*/[]')) {
  throw new Error(`${TEMPLATE} sem os marcadores '__VERSION__' e /*__FILES__*/[]`);
}
const sw = template
  .replace("'__VERSION__'", JSON.stringify(version))
  .replace('/*__FILES__*/[]', JSON.stringify(precache, null, 2));
await writeFile(path.join(OUT, 'sw.js'), sw);

// Conferência: tudo que o SW vai buscar na instalação existe (um 404 ali cancela a instalação inteira).
for (const url of precache) {
  await access(path.join(OUT, url.slice(2))).catch(() => { throw new Error(`precache aponta para arquivo ausente: ${url}`); });
}
try {
  await access(path.join(OUT, 'dev'));
  throw new Error('docs/dev existe: dados de exemplo não podem ser publicados');
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

console.log(`docs/ gerado: ${files.length + 3} arquivos, ${precache.length} no cache offline, versão ${version}`);
