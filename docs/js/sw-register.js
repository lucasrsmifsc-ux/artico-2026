// Registro do service worker e faixa "Atualização disponível".
// Carregado à parte de main.js para que uma atualização chegue mesmo se o app não abrir.

const DEV_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const isDev = DEV_HOSTS.includes(location.hostname) || location.hostname.endsWith('.localhost');
const forced = new URLSearchParams(location.search).get('sw') === '1';
const supported = 'serviceWorker' in navigator;
/** Em desenvolvimento não há SW, a menos que a URL traga ?sw=1. */
export const swEnabled = supported && (!isDev || forced);

let registration = null;
let reloading = false;
let wantReload = false;

function bar() { return document.getElementById('update-bar'); }

function showBar() {
  const el = bar();
  if (el) el.hidden = false;
  document.body.classList.add('has-update'); // abre espaço para a faixa não cobrir o fim da tela
}

/** Pede ao worker em espera que assuma; a página recarrega quando ele assumir. */
export function applyUpdate() {
  const waiting = registration && registration.waiting;
  if (!waiting) return false;
  wantReload = true;
  waiting.postMessage('SKIP_WAITING');
  return true;
}

function watch(worker) {
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    // "installed" com um controlador ativo = versão nova esperando a vez.
    if (worker.state === 'installed' && navigator.serviceWorker.controller) showBar();
  });
}

/**
 * Procura versão nova agora.
 * -> 'unsupported' (sem SW neste modo) | 'found' (há versão esperando ou instalando) | 'current' | 'error'
 */
export async function checkForUpdate() {
  if (!swEnabled) return 'unsupported';
  try {
    const reg = registration || await navigator.serviceWorker.getRegistration();
    if (!reg) return 'unsupported';
    await reg.update();
    if (reg.waiting && navigator.serviceWorker.controller) { showBar(); return 'found'; }
    if (reg.installing) return 'found';
    return 'current';
  } catch {
    return 'error';
  }
}

async function start() {
  const btn = document.getElementById('update-btn');
  if (btn) btn.addEventListener('click', () => { btn.disabled = true; if (!applyUpdate()) location.reload(); });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wantReload || reloading) return; // primeira instalação não recarrega
    reloading = true;
    location.reload();
  });

  try {
    registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
  } catch (err) {
    console.warn('Service worker não registrado:', err);
    return;
  }
  if (registration.waiting && navigator.serviceWorker.controller) showBar();
  watch(registration.installing);
  registration.addEventListener('updatefound', () => watch(registration.installing));

  // Se o cache offline tiver sido apagado por fora, refaz o que falta enquanto há internet.
  const heal = () => {
    if (navigator.onLine === false) return;
    const worker = registration && (registration.active || navigator.serviceWorker.controller);
    if (worker) worker.postMessage('HEAL');
  };
  navigator.serviceWorker.ready.then(heal).catch(() => {});

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !registration) return;
    registration.update().catch(() => {});
    heal();
  });
}

if (swEnabled) {
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
