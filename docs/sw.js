// Service worker da casca. tools/build.mjs troca a versão e a lista de arquivos e grava docs/sw.js.
// Cache único por versão: instala tudo de uma vez (ou nada), serve do cache e só troca quando a pessoa pede.
const VERSION = "b8e87cd7f547";
const FILES = [
  "./config.js",
  "./css/base.css",
  "./css/components.css",
  "./css/tokens.css",
  "./fonts/inter-latin-400-normal.woff2",
  "./fonts/inter-latin-500-normal.woff2",
  "./fonts/inter-latin-600-normal.woff2",
  "./fonts/space-grotesk-latin-500-normal.woff2",
  "./fonts/space-grotesk-latin-600-normal.woff2",
  "./fonts/space-grotesk-latin-700-normal.woff2",
  "./fotos/aurora-tromso.jpg",
  "./fotos/huskies-tromso.jpg",
  "./fotos/kvaloya-inverno.jpg",
  "./fotos/levi-topo.jpg",
  "./fotos/orca-cauda.jpg",
  "./fotos/orcas-lofoten.jpg",
  "./fotos/pallas-hora-azul.jpg",
  "./fotos/renas-lapland.jpg",
  "./fotos/snowmobile-finnmark.jpg",
  "./fotos/tromso-noite.jpg",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./index.html",
  "./js/api.js",
  "./js/crypto.js",
  "./js/idb.js",
  "./js/main.js",
  "./js/money.js",
  "./js/router.js",
  "./js/store.js",
  "./js/sw-register.js",
  "./js/sync.js",
  "./js/time.js",
  "./js/ui.js",
  "./js/views/aurora.js",
  "./js/views/conquistas.js",
  "./js/views/diagnostico.js",
  "./js/views/gastos.js",
  "./js/views/hoje.js",
  "./js/views/listas.js",
  "./js/views/mais.js",
  "./js/views/reservas.js",
  "./js/views/roteiro.js",
  "./js/views/unlock.js",
  "./js/views/uteis.js",
  "./manifest.webmanifest",
  "./version.json"
];
const PREFIX = 'artico-casca-';
const CACHE = `${PREFIX}${VERSION}`;
const INDEX = './index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // outras origens passam direto

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      // Abrir o app (com ou sem ?demo=1, ?now= etc.) sempre entrega a casca guardada, nunca uma
      // index.html mais nova que o resto do cache. Outros endereços: cache, rede e, sem rede, a casca.
      const root = new URL('./', self.location.href).pathname;
      const isShell = url.pathname === root || url.pathname === `${root}index.html`;
      const hit = isShell ? await cache.match(INDEX) : await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch {
        const shell = await cache.match(INDEX);
        if (shell) return shell;
        throw new Error('offline');
      }
    }
    const hit = await cache.match(req);
    return hit || fetch(req);
  })());
});
