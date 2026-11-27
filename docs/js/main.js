// Ponto de entrada: carrega o store, decide entre desbloqueio e app, desenha a moldura e a tela da rota.
import { h, icon, prefs } from './ui.js';
import * as time from './time.js';
import { startRouter, navigate, currentRoute } from './router.js';
import unlockView from './views/unlock.js';
import hojeView from './views/hoje.js';
import roteiroView from './views/roteiro.js';
import reservasView from './views/reservas.js';
import gastosView from './views/gastos.js';
import maisView from './views/mais.js';

const APP_NAME = 'Ártico 2026';
const TABS = [
  { id: 'hoje', label: 'Hoje', icon: 'today' },
  { id: 'roteiro', label: 'Roteiro', icon: 'route' },
  { id: 'reservas', label: 'Reservas', icon: 'ticket' },
  { id: 'gastos', label: 'Gastos', icon: 'wallet' },
  { id: 'mais', label: 'Mais', icon: 'more' },
];
const VIEWS = { hoje: hojeView, roteiro: roteiroView, reservas: reservasView, gastos: gastosView, mais: maisView };
const FALLBACK_TRAVELERS = [{ id: 'lucas', name: 'Lucas' }, { id: 'amanda', name: 'Amanda' }];
// Campos em que um redesenho atrapalharia quem está digitando ou escolhendo.
const BUSY_INPUT = 'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';
const TICK_MS = 30000;

const el = {
  topbar: document.getElementById('topbar'),
  back: document.getElementById('back'),
  title: document.getElementById('title'),
  status: document.getElementById('status'),
  view: document.getElementById('view'),
  tabbar: document.getElementById('tabbar'),
  updateBar: document.getElementById('update-bar'),
};

let store = null;
const session = { unlocked: false, demo: false };
let route = currentRoute();
let routeState = {};
let leaveFns = [];
let dirty = false;
let frame = 0;
let lastOut = null;
let firstPaint = true;

// ---------- moldura ----------

function buildTabs() {
  el.tabbar.replaceChildren(...TABS.map((t) =>
    h('a', { href: `#/${t.id}`, dataset: { tab: t.id } }, icon(t.icon, 24), h('span', null, t.label))));
  el.back.replaceChildren(icon('back', 24));
}

function safeStatus() {
  let s = null;
  try { s = store.status(); } catch { s = null; }
  const online = s && typeof s.online === 'boolean' ? s.online : navigator.onLine !== false;
  return {
    online,
    syncing: Boolean(s && s.syncing),
    lastSyncAt: s ? s.lastSyncAt ?? null : null,
    pending: s && Number.isFinite(s.pending) ? s.pending : 0,
    error: s ? s.error || null : null,
    persisted: s ? s.persisted ?? null : null,
  };
}

function paintStatus() {
  const s = safeStatus();
  const pend = s.pending === 1 ? '1 pendente' : `${s.pending} pendentes`;
  let text = '';
  let cls = '';
  if (session.demo) { text = 'demo'; cls = 'demo'; }
  else if (!s.online || s.error === 'offline') { text = s.pending > 0 ? `offline · ${pend}` : 'offline'; cls = 'off'; }
  else if (s.error) { text = 'erro ao sincronizar'; cls = 'err'; }
  else if (s.syncing) { text = 'sincronizando'; cls = 'sync'; }
  else if (s.pending > 0) { text = pend; cls = 'pend'; }
  el.status.hidden = !text;
  el.status.textContent = text;
  el.status.className = `status ${cls}`.trim();
  if (text) el.status.setAttribute('aria-label', `Estado: ${text}. Abrir diagnóstico.`);
}

function paintChrome(out, locked) {
  const bare = locked || Boolean(out.bare);
  document.body.classList.toggle('counter-mode', Boolean(out.counter));
  el.topbar.hidden = bare;
  el.tabbar.hidden = bare;
  el.view.classList.toggle('bare', bare);
  el.updateBar.classList.toggle('low', bare);
  const title = out.title || APP_NAME;
  el.title.textContent = title;
  document.title = title === APP_NAME ? APP_NAME : `${title} · ${APP_NAME}`;
  if (out.back) { el.back.hidden = false; el.back.setAttribute('href', out.back); } else { el.back.hidden = true; }
  const active = route.parts[0];
  for (const a of el.tabbar.children) {
    if (a.dataset.tab === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  paintStatus();
}

function messageView(title, text, action) {
  return {
    title, bare: true,
    node: h('div', { class: 'unlock stack' },
      h('h2', null, title),
      h('p', { class: 'lede' }, text),
      action || h('button', { type: 'button', class: 'btn primary block', onclick: () => location.reload() }, 'Tentar de novo')),
  };
}

function errorView(err) {
  return {
    title: 'Algo deu errado',
    node: h('div', { class: 'card warn' },
      h('h2', null, 'Não deu para mostrar esta tela'),
      h('p', { class: 'muted' }, 'Os seus dados continuam guardados. Tente abrir de novo; se repetir, veja o Diagnóstico.'),
      h('p', { class: 'small muted pre' }, String((err && err.message) || err)),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => render(true) }, 'Tentar de novo'),
        h('a', { class: 'btn', href: '#/mais/diagnostico' }, 'Diagnóstico'))),
  };
}

// ---------- contexto das telas ----------

async function lockDevice() {
  try { await store.lock(); } finally {
    prefs.clearAll();
    history.replaceState(null, '', `${location.pathname}${location.search}#/hoje`);
    location.reload();
  }
}

function makeCtx() {
  const meta = store.get('meta/trip') || {};
  const travelers = Array.isArray(meta.travelers) && meta.travelers.length ? meta.travelers : FALLBACK_TRAVELERS;
  const path = route.path;
  return {
    store, session, route, meta, travelers,
    params: route.parts.slice(1),
    state: routeState,
    me: store.me(),
    now: time.now(),
    status: safeStatus(),
    nameOf: (id) => { const t = travelers.find((x) => x.id === id); return t ? t.name : (id || ''); },
    /** Carimbo de autoria para gravações (relógio real, mesmo com ?now=). */
    stamp: () => ({ by: store.me(), at: new Date().toISOString() }),
    /** Redesenha já (ação de quem usa). Ignorado se a rota mudou no meio de uma operação assíncrona. */
    rerender: () => { if (route.path === path) render(true); },
    /** Redesenha quando puder (dado novo em segundo plano), sem atrapalhar quem está digitando. */
    refresh: () => { if (route.path === path) scheduleRender(); },
    navigate,
    onLeave: (fn) => { leaveFns.push(fn); },
    onUnlocked: () => { session.unlocked = true; render(true); },
    lockDevice,
  };
}

// ---------- desenho ----------

function scheduleRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; render(false); });
}

function render(force) {
  if (!store) return;
  const active = document.activeElement;
  const inView = active && el.view.contains(active);
  if (!force && inView && active.matches(BUSY_INPUT)) { dirty = true; paintStatus(); return; }
  dirty = false;
  const focusId = inView ? active.id : '';
  // Faixas com rolagem lateral (marcadas com data-keep) continuam onde estavam depois do redesenho.
  const kept = new Map();
  for (const n of el.view.querySelectorAll('[data-keep]')) kept.set(n.dataset.keep, n.scrollLeft);

  const locked = !session.unlocked || !store.me();
  let out;
  try {
    const ctx = makeCtx();
    if (locked) {
      out = unlockView(ctx);
    } else {
      const view = VIEWS[route.parts[0]];
      if (!view) { navigate('#/hoje', { replace: true }); return; }
      out = view(ctx);
    }
  } catch (err) {
    console.error(err);
    out = errorView(err);
  }
  if (!out || !out.node) return;
  lastOut = out;
  paintChrome(out, locked);
  el.view.replaceChildren(out.node);
  for (const n of el.view.querySelectorAll('[data-keep]')) {
    const left = kept.get(n.dataset.keep);
    if (left) n.scrollLeft = left;
  }
  if (focusId) {
    const again = document.getElementById(focusId);
    if (again && el.view.contains(again)) again.focus({ preventScroll: true });
  }
}

function onRoute(next, info) {
  for (const fn of leaveFns) { try { fn(); } catch (err) { console.error(err); } }
  leaveFns = [];
  route = next;
  routeState = {};
  render(true);
  window.scrollTo(0, info.scrollY || 0);
  if (!firstPaint && !el.topbar.hidden) el.title.focus({ preventScroll: true });
  firstPaint = false;
}

// ---------- partida ----------

async function boot() {
  buildTabs();
  try {
    ({ store } = await import('./store.js'));
  } catch (err) {
    console.error(err);
    paintBare(messageView('Não foi possível abrir', 'Uma parte do app não carregou. Confira a internet e tente de novo.'));
    return;
  }
  if (!store) {
    paintBare(messageView('Não foi possível abrir', 'Este navegador não oferece o armazenamento de que o app precisa. Saia do modo privado ou use outro navegador.'));
    return;
  }
  try {
    const res = await store.init();
    session.unlocked = Boolean(res && res.unlocked);
    session.demo = Boolean(res && res.demo);
  } catch (err) {
    console.error(err);
    store = null;
    paintBare(messageView('Não foi possível abrir', 'O armazenamento deste aparelho não respondeu. Feche o app e abra de novo.'));
    return;
  }
  if (session.demo && !store.me()) {
    // No modo demo não há pergunta "quem usa este celular": assume a primeira pessoa.
    const meta = store.get('meta/trip') || {};
    const first = (Array.isArray(meta.travelers) && meta.travelers[0]) || FALLBACK_TRAVELERS[0];
    try { await store.setMe(first.id); } catch (err) { console.error(err); }
  }

  store.subscribe(scheduleRender);
  window.addEventListener('online', scheduleRender);
  window.addEventListener('offline', scheduleRender);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleRender(); });
  el.view.addEventListener('focusout', () => { if (dirty) setTimeout(scheduleRender, 60); });
  setInterval(() => { if (lastOut && lastOut.live && !document.hidden) scheduleRender(); }, TICK_MS);
  startRouter(onRoute);
}

function paintBare(out) {
  el.topbar.hidden = true;
  el.tabbar.hidden = true;
  el.view.classList.add('bare');
  el.view.replaceChildren(out.node);
}

boot();
