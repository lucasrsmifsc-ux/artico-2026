// Interface: criação de nós DOM (nunca innerHTML), ícones, links seguros e pequenos utilitários.

const SVG_NS = 'http://www.w3.org/2000/svg';
const FORBIDDEN = new Set(['innerhtml', 'outerhtml', 'srcdoc']);
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'htmlFor', 'required']);

// ---------- links ----------

/** Só https:, tel: e mailto: (dados dos documentos). Qualquer outra coisa vira null. */
export function safeUrl(url) {
  if (typeof url !== 'string') return null;
  const s = url.trim();
  if (!s) return null;
  if (/^tel:[+\d][\d\s().-]*$/i.test(s)) return s.replace(/\s+/g, '');
  if (/^mailto:[^\s<>"']+@[^\s<>"']+$/i.test(s)) return s;
  if (!/^https:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Para `href` montado pelo app: rotas (#/...), caminhos relativos, blob: de download, ou URL segura. */
function safeHref(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('#') || value.startsWith('./') || value.startsWith('blob:')) return value;
  return safeUrl(value);
}

export function telHref(phone) {
  const digits = String(phone ?? '').replace(/[^\d+]/g, '');
  return /^\+?\d{3,}$/.test(digits) ? `tel:${digits}` : null;
}

export function mailHref(email) {
  const s = String(email ?? '').trim();
  return /^[^\s<>"'@]+@[^\s<>"'@]+\.[^\s<>"'@]+$/.test(s) ? `mailto:${s}` : null;
}

function isApple() {
  const ua = (globalThis.navigator && navigator.userAgent) || '';
  return /iPhone|iPad|iPod|Macintosh/.test(ua);
}

/** Link de mapa a partir de um `place`: Apple Maps no iPhone, Google Maps no resto. */
export function mapsUrl(place) {
  if (!place) return null;
  const hasPoint = Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)) && place.lat !== null && place.lng !== null;
  const query = String(place.mapsQuery || [place.name, place.address].filter(Boolean).join(', ')).trim();
  if (!query && !hasPoint) return null;
  const point = hasPoint ? `${Number(place.lat)},${Number(place.lng)}` : '';
  if (isApple()) {
    const p = new URLSearchParams();
    p.set('q', query || point);
    if (point) p.set('ll', point);
    return `https://maps.apple.com/?${p}`;
  }
  const p = new URLSearchParams({ api: '1', query: query || point });
  return `https://www.google.com/maps/search/?${p}`;
}

// ---------- DOM ----------

function append(parent, child) {
  if (child == null || child === false || child === true) return;
  if (Array.isArray(child)) { for (const c of child) append(parent, c); return; }
  parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
}

function applyAttrs(el, attrs, isSvg) {
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    const lower = key.toLowerCase();
    if (FORBIDDEN.has(lower)) throw new Error(`atributo proibido: ${key}`);
    if (lower.startsWith('on')) {
      if (typeof value === 'function') el.addEventListener(lower.slice(2), value);
      continue; // nunca manipulador em texto
    }
    if (key === 'class') { if (isSvg) el.setAttribute('class', value); else el.className = value; continue; }
    if (key === 'text') { el.textContent = String(value); continue; }
    if (key === 'dataset') { for (const [k, v] of Object.entries(value)) if (v != null) el.dataset[k] = String(v); continue; }
    if (key === 'style') { for (const [k, v] of Object.entries(value)) if (v != null) el.style.setProperty(k, String(v)); continue; }
    if (key === 'href') {
      const href = safeHref(String(value));
      if (href) el.setAttribute('href', href);
      continue;
    }
    if (!isSvg && PROPS.has(key)) { el[key] = value; continue; }
    el.setAttribute(key, value === true ? '' : String(value));
  }
}

/** h('p', { class: 'x', onclick: fn }, 'texto', outroNo, [lista]) -> elemento. Textos entram como nós de texto. */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) applyAttrs(el, attrs, false);
  append(el, children);
  return el;
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) applyAttrs(el, attrs, true);
  append(el, children);
  return el;
}

const ICONS = {
  today: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
  route: [['circle', { cx: 5.5, cy: 18.5, r: 1.8 }], ['circle', { cx: 18.5, cy: 5.5, r: 1.8 }], ['path', { d: 'M7.3 18.5H14a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6.7' }]],
  ticket: [['path', { d: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z' }], ['path', { d: 'M14 7v10', 'stroke-dasharray': '2 2.4' }]],
  wallet: [['path', { d: 'M4 7.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 1 4 7.5zm0 0A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2' }], ['circle', { cx: 16.3, cy: 13.5, r: 0.6 }]],
  more: [['circle', { cx: 5, cy: 12, r: 1.3 }], ['circle', { cx: 12, cy: 12, r: 1.3 }], ['circle', { cx: 19, cy: 12, r: 1.3 }]],
  back: [['path', { d: 'M15 5l-7 7 7 7' }]],
  chevron: [['path', { d: 'M9 5l7 7-7 7' }]],
  pin: [['path', { d: 'M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z' }], ['circle', { cx: 12, cy: 10.5, r: 2.2 }]],
  phone: [['path', { d: 'M6.5 4h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z' }]],
  copy: [['rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }], ['path', { d: 'M5 15V6a2 2 0 0 1 2-2h8' }]],
  eye: [['path', { d: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z' }], ['circle', { cx: 12, cy: 12, r: 2.8 }]],
  eyeoff: [['path', { d: 'M4 4l16 16M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6.3 7.7A15.6 15.6 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9.3 9.3 0 0 0 3.9-.9' }]],
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
  close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  list: [['path', { d: 'M9 6h11M9 12h11M9 18h11' }], ['path', { d: 'M4 6l1 1 1.8-2M4 12l1 1 1.8-2M4 18l1 1 1.8-2' }]],
  bag: [['rect', { x: 5, y: 8, width: 14, height: 12, rx: 2 }], ['path', { d: 'M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M9 12v4M15 12v4' }]],
  aurora: [['path', { d: 'M3 9c3-4 6 2 9-2s6 1 9-2' }], ['path', { d: 'M3 14c3-3 6 2 9-1s6 1 9-2' }], ['path', { d: 'M3 20l5-4 3 2 4-4 6 6' }]],
  star: [['path', { d: 'M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z' }]],
  info: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 11v5.5M12 7.8v.2' }]],
  gear: [['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1' }]],
};

/** Ícone de traço (24 x 24), decorativo. */
export function icon(name, size = 22) {
  const el = s('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  });
  for (const [tag, attrs] of ICONS[name] || []) el.appendChild(s(tag, attrs));
  return el;
}

/** Link externo (https) que abre fora do app. Devolve só o texto se a URL não for segura. */
export function extLink(url, label, attrs = {}) {
  const href = safeUrl(url);
  if (!href) return document.createTextNode(String(label ?? ''));
  return h('a', { ...attrs, href, target: '_blank', rel: 'noopener noreferrer' }, label ?? href);
}

const TAG_LABEL = { fixo: 'fixo', reservado: 'reservado', reservar: 'reservar', confirmar: 'confirmar' };

export function tagPill(tag) {
  if (!tag || !TAG_LABEL[tag]) return null;
  return h('span', { class: `tag ${tag}` }, TAG_LABEL[tag]);
}

export function empty(text) {
  return h('p', { class: 'empty' }, text);
}

/** Botões Mapa / Ligar / Ver reserva, quando houver dados para eles. */
export function actionLinks({ place, phone, resSlug } = {}) {
  const out = [];
  const map = mapsUrl(place);
  if (map) out.push(h('a', { class: 'btn small', href: map, target: '_blank', rel: 'noopener noreferrer' }, icon('pin', 18), 'Mapa'));
  const tel = telHref(phone || (place && place.phone));
  if (tel) out.push(h('a', { class: 'btn small', href: tel }, icon('phone', 18), 'Ligar'));
  if (resSlug) out.push(h('a', { class: 'btn small', href: `#/reservas/${encodeURIComponent(resSlug)}` }, icon('ticket', 18), 'Ver reserva'));
  return out.length ? h('div', { class: 'btn-row' }, out) : null;
}

/** Barra de progresso; a largura é definida pelo CSSOM (a CSP proíbe style em linha). */
export function bar(fraction, cls = '') {
  const pct = Math.max(0, Math.min(1, Number(fraction) || 0)) * 100;
  const fill = h('i');
  fill.style.width = `${pct.toFixed(1)}%`;
  return h('div', { class: `bar ${cls}`.trim(), role: 'presentation' }, fill);
}

// ---------- formulários ----------

let uid = 0;
export function nextId(prefix = 'f') {
  uid += 1;
  return `${prefix}${uid}`;
}

/**
 * Campo ligado a um objeto de estado: o que é digitado fica em state[key] e sobrevive a um redesenho.
 * kind: 'text' | 'password' | 'date' | 'select' | 'textarea'
 */
export function field(state, key, { label, kind = 'text', options, hint, id, oninput, ...attrs } = {}) {
  const fid = id || `fld-${key}`;
  let control;
  const sync = (e) => {
    state[key] = e.target.value;
    if (oninput) oninput(e);
  };
  if (kind === 'select') {
    control = h('select', { id: fid, onchange: sync, ...attrs },
      (options || []).map((o) => h('option', { value: o.value, selected: String(state[key] ?? '') === String(o.value) }, o.label)));
  } else if (kind === 'textarea') {
    control = h('textarea', { id: fid, rows: 3, oninput: sync, ...attrs });
    control.value = state[key] ?? '';
  } else {
    control = h('input', { id: fid, type: kind, oninput: sync, onchange: sync, ...attrs });
    control.value = state[key] ?? '';
  }
  return h('div', { class: 'field' },
    h('label', { for: fid }, label),
    control,
    hint ? h('p', { class: 'hint' }, hint) : null);
}

/** Escolha única em botões lado a lado (rádios de verdade). */
export function segmented(state, key, { label, options, name }) {
  const group = name || `seg-${key}`;
  return h('fieldset', { class: 'field' },
    h('legend', { class: 'label' }, label),
    h('div', { class: 'seg' }, (options || []).map((o) =>
      h('label', null,
        h('input', {
          type: 'radio', name: group, id: `${group}-${o.value}`, value: o.value,
          checked: String(state[key] ?? '') === String(o.value),
          onchange: (e) => { if (e.target.checked) state[key] = o.value; },
        }),
        h('span', null, o.label)))));
}

// ---------- área de transferência, avisos, arquivos ----------

export async function copyText(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch { /* cai no método antigo */ }
  try {
    const ta = h('textarea', { class: 'sr-only', readonly: true, 'aria-hidden': 'true' });
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

let toastTimer = 0;
export function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = String(message);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/** Entrega um arquivo de texto: folha de compartilhamento (iPhone) ou download por Blob. */
export async function saveTextFile(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  try {
    if (typeof File === 'function' && navigator.canShare) {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, class: 'sr-only' }, filename);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

/** Preferências só deste aparelho (nada sensível). Tudo com prefixo, para apagar ao bloquear. */
const PREF = 'artico.ui.';
export const prefs = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREF + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(PREF + key, JSON.stringify(value)); } catch { /* sem espaço ou modo privado */ }
  },
  clearAll() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(PREF)) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch { /* nada a fazer */ }
    try { sessionStorage.removeItem(`${PREF}browser`); } catch { /* idem */ }
  },
};

// ---------- referências entre documentos ----------

/** Aceita "hotel-exemplo" ou "res/hotel-exemplo" e devolve sempre o id completo. */
export function refId(type, ref) {
  if (typeof ref !== 'string' || !ref) return null;
  return ref.startsWith(`${type}/`) ? ref : `${type}/${ref}`;
}

/** "res/hotel-exemplo" -> "hotel-exemplo". */
export function slugOf(id) {
  const s = String(id ?? '');
  const i = s.indexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}

/** Texto ou lista de textos -> lista de linhas (para campos livres dos documentos). */
export function asLines(value) {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return value.filter((v) => v != null && v !== '').map(String);
  if (typeof value === 'object') return [];
  return [String(value)];
}
