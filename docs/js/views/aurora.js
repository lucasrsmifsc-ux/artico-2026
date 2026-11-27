// Aurora e clima: índice Kp (NOAA) e nuvens/temperatura (Open-Meteo) para uma parada.
// Só busca com internet; a última leitura fica guardada neste aparelho, com o horário.
import { h, empty, bar, prefs, extLink } from '../ui.js';
import * as time from '../time.js';

const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_KEY = 'artico.aurora';
const FRESH_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 12000;
const HOUR = 3600000;

const net = { loading: false, error: null };

// ---------- leitura das respostas (funções puras) ----------

function parseUtc(text) {
  const s = String(text ?? '').trim().replace(' ', 'T');
  if (!s) return NaN;
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
}

/** Aceita a tabela com cabeçalho (lista de listas) ou lista de objetos. -> [{ t, kp, kind }] */
export function parseKp(json) {
  if (!Array.isArray(json) || !json.length) return [];
  let rows;
  if (Array.isArray(json[0])) {
    const head = json[0].map((x) => String(x).toLowerCase());
    const hasHead = head.includes('time_tag');
    const iT = hasHead ? head.indexOf('time_tag') : 0;
    const iK = hasHead ? head.indexOf('kp') : 1;
    const iO = hasHead ? head.indexOf('observed') : 2;
    rows = (hasHead ? json.slice(1) : json).map((r) => ({ t: parseUtc(r[iT]), kp: Number(r[iK]), kind: String(r[iO] ?? '') }));
  } else {
    rows = json.map((r) => ({ t: parseUtc(r && r.time_tag), kp: Number(r && (r.kp ?? r.kp_index)), kind: String((r && r.observed) ?? '') }));
  }
  return rows.filter((r) => Number.isFinite(r.t) && Number.isFinite(r.kp)).sort((a, b) => a.t - b.t);
}

/** -> { tz, hours: [{ t (ms UTC), cloud, temp }] } */
export function parseWeather(json) {
  const hourly = json && json.hourly;
  if (!hourly || !Array.isArray(hourly.time)) return null;
  const offset = Number(json.utc_offset_seconds) || 0;
  const hours = hourly.time.map((local, i) => ({
    t: Date.parse(`${local}:00Z`) - offset * 1000,
    cloud: Number(hourly.cloud_cover && hourly.cloud_cover[i]),
    temp: Number(hourly.temperature_2m && hourly.temperature_2m[i]),
  })).filter((x) => Number.isFinite(x.t));
  return { tz: typeof json.timezone === 'string' ? json.timezone : null, hours };
}

// ---------- rede e cache ----------

function readCache() {
  const c = prefs.get(CACHE_KEY, null);
  return c && typeof c === 'object' ? c : {};
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function hasPoint(stop) {
  return stop && stop.lat != null && stop.lng != null && Number.isFinite(Number(stop.lat)) && Number.isFinite(Number(stop.lng));
}

function weatherUrl(stop) {
  const p = new URLSearchParams({
    latitude: String(Number(stop.lat)), longitude: String(Number(stop.lng)),
    hourly: 'cloud_cover,temperature_2m', forecast_days: '2', timezone: 'auto',
  });
  return `${WX_URL}?${p.toString().replace(/%2C/g, ',')}`;
}

async function load(ctx, stop, force) {
  if (net.loading) return;
  const cache = readCache();
  const wantWx = hasPoint(stop);
  const needKp = force || !(cache.kp && Date.now() - cache.kp.at < FRESH_MS);
  const needWx = wantWx && (force || !(cache.wx && cache.wx[stop.id] && Date.now() - cache.wx[stop.id].at < FRESH_MS));
  if (!needKp && !needWx) return;
  if (navigator.onLine === false) { net.error = 'offline'; ctx.refresh(); return; }

  net.loading = true;
  net.error = null;
  ctx.refresh();
  const [kp, wx] = await Promise.allSettled([
    needKp ? fetchJson(KP_URL).then(parseKp) : Promise.resolve(null),
    needWx ? fetchJson(weatherUrl(stop)).then(parseWeather) : Promise.resolve(null),
  ]);
  const next = readCache();
  const at = Date.now();
  let failed = 0;
  if (needKp) {
    if (kp.status === 'fulfilled' && kp.value.length) next.kp = { at, rows: kp.value }; else failed += 1;
  }
  if (needWx) {
    if (wx.status === 'fulfilled' && wx.value) { next.wx = next.wx || {}; next.wx[stop.id] = { at, ...wx.value }; } else failed += 1;
  }
  prefs.set(CACHE_KEY, next);
  net.loading = false;
  net.error = failed ? 'network' : null;
  ctx.refresh();
}

// ---------- tela ----------

function readAt(at) {
  if (!at) return '';
  return `lido ${time.elapsed(Date.now() - at)} (${time.fmtInstant(at)})`;
}

/** "22:00" se for hoje no fuso; senão "sáb 01:00". */
function hourLabel(tz, ms, today) {
  const p = time.partsIn(tz, ms);
  return p.ymd === today ? p.hm : `${time.weekdayShort(p.ymd)} ${p.hm}`;
}

function fmtKp(kp) {
  return (Math.round(kp * 10) / 10).toFixed(1).replace('.', ',');
}

function kpCard(cache, tz, nowMs) {
  const data = cache.kp;
  if (!data || !Array.isArray(data.rows)) return h('section', { class: 'card' }, h('h2', null, 'Índice Kp'), empty('Sem leitura guardada.'));
  const rows = data.rows.filter((r) => r.t + 3 * HOUR > nowMs).slice(0, 8);
  const peak = rows.reduce((m, r) => (m == null || r.kp > m.kp ? r : m), null);
  const today = time.todayIn(tz, nowMs);
  return h('section', { class: 'card' },
    h('div', { class: 'sec-head' }, h('h2', null, 'Índice Kp'), h('span', { class: 'muted small' }, 'de 0 a 9')),
    rows.length
      ? [
        peak ? h('p', null, 'Pico previsto: ', h('b', null, `Kp ${fmtKp(peak.kp)}`), `, a partir de ${hourLabel(tz, peak.t, today)}.`) : null,
        h('div', null, rows.map((r) => {
          return h('div', { class: `kp-row ${peak && r.t === peak.t ? 'hi' : ''}`.trim() },
            h('span', { class: 'num muted' }, hourLabel(tz, r.t, today)),
            bar(r.kp / 9),
            h('b', null, fmtKp(r.kp)));
        })),
      ]
      : empty('A leitura guardada não cobre este horário.'),
    h('p', { class: 'muted small' }, 'Acima do Círculo Polar, mesmo um Kp baixo (1 a 3) pode render aurora se o céu estiver limpo e escuro.'),
    h('p', { class: 'muted small' }, `Kp ${readAt(data.at)}.`));
}

function weatherCard(cache, stop, tz, nowMs) {
  if (!stop) return null;
  if (!hasPoint(stop)) return h('section', { class: 'card' }, h('h2', null, 'Nuvens e temperatura'), empty('Esta parada não tem coordenadas.'));
  const data = cache.wx && cache.wx[stop.id];
  if (!data || !Array.isArray(data.hours)) return h('section', { class: 'card' }, h('h2', null, 'Nuvens e temperatura'), empty('Sem leitura guardada para esta parada.'));
  const hours = data.hours.filter((x) => x.t + HOUR > nowMs).slice(0, 24);
  const zone = data.tz && time.isValidTz(data.tz) ? data.tz : tz;
  const clearest = hours.filter((x) => Number.isFinite(x.cloud)).reduce((m, x) => (m == null || x.cloud < m.cloud ? x : m), null);
  let lastDay = null;
  return h('section', { class: 'card' },
    h('div', { class: 'sec-head' }, h('h2', null, 'Nuvens e temperatura'), h('span', { class: 'muted small' }, stop.name || '')),
    hours.length
      ? [
        clearest ? h('p', null, 'Céu mais limpo: ', h('b', null, hourLabel(zone, clearest.t, time.todayIn(zone, nowMs))), ` (${Math.round(clearest.cloud)}% de nuvens).`) : null,
        h('div', { class: 'hours', role: 'list', 'aria-label': 'Próximas horas', dataset: { keep: 'hours' } }, hours.map((x) => {
          const p = time.partsIn(zone, x.t);
          const newDay = lastDay !== null && p.ymd !== lastDay;
          lastDay = p.ymd;
          const fill = h('i');
          fill.style.height = `${Math.max(2, Math.min(100, Number.isFinite(x.cloud) ? x.cloud : 0))}%`;
          const clear = Number.isFinite(x.cloud) && x.cloud <= 30;
          return h('div', { class: `hour ${clear ? 'clear' : ''} ${newDay ? 'newday' : ''}`.replace(/\s+/g, ' ').trim(), role: 'listitem' },
            h('b', null, `${p.hm.slice(0, 2)}h`),
            h('div', { class: 'cloud', 'aria-hidden': 'true' }, fill),
            h('span', null, Number.isFinite(x.cloud) ? `${Math.round(x.cloud)}%` : '·'),
            h('span', { class: 'muted' }, Number.isFinite(x.temp) ? `${Math.round(x.temp)}°` : ''));
        })),
        h('p', { class: 'muted small' }, 'Barra = cobertura de nuvens; verde quando está em 30% ou menos. Temperatura em °C.'),
      ]
      : empty('A leitura guardada não cobre este horário.'),
    h('p', { class: 'muted small' }, `Clima ${readAt(data.at)}.`));
}

export default function auroraView(ctx) {
  const { meta, state: st } = ctx;
  const stops = (meta.stops || []).filter((s) => s && s.id);
  const tc = time.tripContext(meta, ctx.store.list('day/'), ctx.now);
  if (!st.stopId || !stops.some((s) => s.id === st.stopId)) st.stopId = (tc.stop && tc.stop.id) || (stops[0] && stops[0].id) || null;
  const stop = stops.find((s) => s.id === st.stopId) || null;
  const tz = stop && time.isValidTz(stop.tz) ? stop.tz : tc.tz;
  const nowMs = ctx.now.getTime();

  if (st.loadedFor !== st.stopId) {
    st.loadedFor = st.stopId;
    setTimeout(() => load(ctx, stop, false), 0);
  }

  const cache = readCache();
  const offline = navigator.onLine === false;
  let notice = null;
  if (net.loading) notice = h('p', { class: 'card soft', role: 'status' }, 'Buscando a previsão…');
  else if (offline || net.error === 'offline') notice = h('p', { class: 'card warn', role: 'status' }, 'Sem internet. Mostrando a última leitura guardada.');
  else if (net.error) notice = h('p', { class: 'card warn', role: 'status' }, 'Não deu para atualizar tudo agora. Mostrando a última leitura guardada.');

  const node = h('div', { class: 'stack' },
    stops.length > 1
      ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Parada' }, stops.map((s) =>
        h('button', {
          type: 'button', class: 'chip', id: `stop-${s.id}`, 'aria-pressed': s.id === st.stopId ? 'true' : 'false',
          onclick: () => { st.stopId = s.id; ctx.rerender(); },
        }, s.name || s.id)))
      : null,
    notice,
    kpCard(cache, tz, nowMs),
    weatherCard(cache, stop, tz, nowMs),
    h('button', { type: 'button', class: 'btn block', id: 'aurora-refresh', disabled: net.loading || offline, onclick: () => load(ctx, stop, true) },
      net.loading ? 'Atualizando…' : 'Atualizar agora'),
    h('p', { class: 'muted small' },
      'Fontes: ', extLink('https://www.swpc.noaa.gov/', 'NOAA SWPC'), ' (Kp) e ', extLink('https://open-meteo.com/', 'Open-Meteo'), ' (clima). ',
      'A consulta do clima envia as coordenadas da parada ao Open-Meteo.'));

  return { title: 'Aurora e clima', back: '#/mais', node, live: true };
}
