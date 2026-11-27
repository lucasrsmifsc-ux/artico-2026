// Tempo: "agora" (com ?now= para testes), fusos via Intl, fase da viagem, contagens.
// Sem acesso ao DOM: roda em Node para testes.

const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WD_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MO_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// Item sem horário de fim e sem item seguinte no mesmo dia: considerado "em andamento" por este tempo.
const OPEN_ITEM_MS = 2 * HOUR;

// ---------- agora ----------

let override; // undefined = ainda não lido da URL; null = relógio real; Date = relógio fixo

function readOverride() {
  try {
    const search = globalThis.location && globalThis.location.search;
    if (!search) return null;
    const raw = new URLSearchParams(search).get('now');
    if (!raw) return null;
    const d = new Date(raw.trim().replace(' ', '+')); // "+01:00" chega como espaço
    return Number.isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

/** Data atual; `?now=2026-12-14T09:00:00Z` fixa o relógio em toda a interface. */
export function now() {
  if (override === undefined) override = readOverride();
  return override ? new Date(override.getTime()) : new Date();
}

/** Para testes: fixa (ISO, ms ou Date) ou libera (null) o relógio. */
export function setNow(value) {
  if (value == null) { override = null; return; }
  const d = new Date(value);
  override = Number.isNaN(d.getTime()) ? null : d;
}

export function isClockFixed() {
  if (override === undefined) override = readOverride();
  return Boolean(override);
}

// ---------- fusos ----------

const dtfCache = new Map();

function dtf(tz) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export function isValidTz(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try { dtf(tz); return true; } catch { return false; }
}

function toDate(value) {
  if (value instanceof Date) return value;
  if (value == null) return now();
  return new Date(value);
}

/** Partes de um instante num fuso IANA. Fuso inválido cai em UTC. */
export function partsIn(tz, at) {
  const date = toDate(at);
  let f;
  try { f = dtf(tz); } catch { f = dtf('UTC'); }
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  const hh = o.hour === '24' ? '00' : o.hour;
  return {
    ymd: `${o.year}-${o.month}-${o.day}`,
    hm: `${hh}:${o.minute}`,
    y: Number(o.year), m: Number(o.month), d: Number(o.day),
    h: Number(hh), min: Number(o.minute), s: Number(o.second),
  };
}

export function todayIn(tz, at) { return partsIn(tz, at).ymd; }
export function timeIn(tz, at) { return partsIn(tz, at).hm; }

export function deviceTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

/** Minutos a leste de UTC num instante (ex.: Europe/Oslo em dezembro = 60). */
export function tzOffsetMin(tz, at) {
  const date = toDate(at);
  const p = partsIn(tz, date);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / MIN);
}

/** "2026-12-14T08:30" num fuso -> ms UTC. */
export function zonedToUtcMs(local, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(local || ''));
  if (!m) return NaN;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  let ms = guess - tzOffsetMin(tz, guess) * MIN;
  ms = guess - tzOffsetMin(tz, ms) * MIN; // segunda passada cobre viradas de horário de verão
  return ms;
}

/** Diferença de horas entre dois fusos: "+4 h", "-3 h", "mesma hora". */
export function tzDiffLabel(tz, baseTz, at) {
  const diff = tzOffsetMin(tz, at) - tzOffsetMin(baseTz, at);
  if (!diff) return 'mesma hora';
  const sign = diff > 0 ? '+' : '-';
  const abs = Math.abs(diff);
  const hrs = Math.floor(abs / 60);
  const mins = abs % 60;
  return `${sign}${hrs} h${mins ? ` ${mins}` : ''}`;
}

// ---------- datas "YYYY-MM-DD" ----------

function ymdParts(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

function ymdMs(ymd) {
  const p = ymdParts(ymd);
  return p ? Date.UTC(p.y, p.m - 1, p.d, 12) : NaN;
}

export function isYmd(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(ymdMs(v)); }

export function addDays(ymd, n) {
  const ms = ymdMs(ymd);
  if (Number.isNaN(ms)) return ymd;
  return new Date(ms + n * DAY).toISOString().slice(0, 10);
}

/** Dias de `from` até `to` (positivo se `to` é depois). */
export function diffDays(from, to) {
  return Math.round((ymdMs(to) - ymdMs(from)) / DAY);
}

/** "seg, 14 dez" (com { year: true }: "seg, 14 dez 2026"). */
export function fmtDate(ymd, opts = {}) {
  const p = ymdParts(ymd);
  if (!p) return '';
  const wd = WD[new Date(ymdMs(ymd)).getUTCDay()];
  return `${wd}, ${p.d} ${MO[p.m - 1]}${opts.year ? ` ${p.y}` : ''}`;
}

/** "segunda-feira, 14 de dezembro". */
export function fmtDateLong(ymd) {
  const p = ymdParts(ymd);
  if (!p) return '';
  return `${WD_LONG[new Date(ymdMs(ymd)).getUTCDay()]}, ${p.d} de ${MO_LONG[p.m - 1]}`;
}

/** "14 dez". */
export function fmtDayMonth(ymd) {
  const p = ymdParts(ymd);
  return p ? `${p.d} ${MO[p.m - 1]}` : '';
}

export function weekdayShort(ymd) {
  const ms = ymdMs(ymd);
  return Number.isNaN(ms) ? '' : WD[new Date(ms).getUTCDay()];
}

/** "13 a 16 dez" ou "28 nov a 2 dez". */
export function fmtDateRange(from, to) {
  const a = ymdParts(from);
  const b = ymdParts(to);
  if (!a) return fmtDayMonth(to);
  if (!b || from === to) return fmtDayMonth(from);
  if (a.m === b.m && a.y === b.y) return `${a.d} a ${b.d} ${MO[b.m - 1]}`;
  return `${fmtDayMonth(from)} a ${fmtDayMonth(to)}`;
}

/** Instante (ms, ISO ou Date) num fuso: "sex, 27 nov · 19:40". */
export function fmtInstant(at, tz) {
  if (at == null || at === '') return '';
  const date = toDate(at);
  if (Number.isNaN(date.getTime())) return '';
  const p = partsIn(tz || deviceTz(), date);
  return `${fmtDate(p.ymd)} · ${p.hm}`;
}

// ---------- horários T = { local, tz, utc } ----------

/** ms UTC de um T; NaN se não der para saber. */
export function tMs(T) {
  if (!T) return NaN;
  if (T.utc) {
    const ms = Date.parse(T.utc);
    if (!Number.isNaN(ms)) return ms;
  }
  if (T.local && T.tz) return zonedToUtcMs(T.local, T.tz);
  return NaN;
}

/** Data e hora locais de um T, como foram escritas: { ymd, hm } ou null. */
export function tLocal(T) {
  if (!T) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(T.local || ''));
  if (m) return { ymd: m[1], hm: m[2] };
  const ms = tMs(T);
  if (Number.isNaN(ms) || !T.tz) return null;
  const p = partsIn(T.tz, ms);
  return { ymd: p.ymd, hm: p.hm };
}

/** "08:30" de um T (hora local do lugar). */
export function fmtTTime(T) {
  const l = tLocal(T);
  return l ? l.hm : '';
}

/** "seg, 14 dez · 08:30". */
export function fmtT(T) {
  const l = tLocal(T);
  return l ? `${fmtDate(l.ymd)} · ${l.hm}` : '';
}

/** Intervalo: "seg, 14 dez · 08:30 a 12:30" ou "dom, 13 dez · 15:00 até ter, 15 dez · 11:00". */
export function fmtTRange(start, end) {
  const a = tLocal(start);
  const b = tLocal(end);
  if (!a) return b ? fmtT(end) : '';
  if (!b) return fmtT(start);
  if (a.ymd === b.ymd) return `${fmtDate(a.ymd)} · ${a.hm} a ${b.hm}`;
  return `${fmtDate(a.ymd)} · ${a.hm} até ${fmtDate(b.ymd)} · ${b.hm}`;
}

// ---------- contagens ----------

/** Tempo até um instante futuro: "agora", "em 25 min", "em 1 h 20 min", "em 3 dias". */
export function countdown(ms) {
  if (!(ms > 0) || ms < MIN) return 'agora';
  const mins = Math.round(ms / MIN);
  if (mins < 60) return `em ${mins} min`;
  if (ms < DAY) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `em ${h} h ${m} min` : `em ${h} h`;
  }
  const days = Math.floor(ms / DAY);
  return days === 1 ? 'em 1 dia' : `em ${days} dias`;
}

/** Tempo desde um instante passado: "agora há pouco", "há 5 min", "há 2 h", "há 3 dias". */
export function elapsed(ms) {
  if (!(ms >= 0)) return '';
  if (ms < MIN) return 'agora há pouco';
  const mins = Math.floor(ms / MIN);
  if (mins < 60) return `há ${mins} min`;
  if (ms < DAY) return `há ${Math.floor(mins / 60)} h`;
  const days = Math.floor(ms / DAY);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Prazo "YYYY-MM-DD" em relação a hoje. */
export function deadlineInfo(deadline, today) {
  if (!isYmd(deadline) || !isYmd(today)) return null;
  const days = diffDays(today, deadline);
  let label;
  if (days < -1) label = `venceu há ${-days} dias`;
  else if (days === -1) label = 'venceu ontem';
  else if (days === 0) label = 'vence hoje';
  else if (days === 1) label = 'vence amanhã';
  else label = `vence em ${days} dias`;
  return { days, overdue: days < 0, soon: days >= 0 && days <= 3, label };
}

// ---------- viagem ----------

/**
 * Onde a viagem está agora.
 * -> { phase: 'before'|'during'|'after', stop, tz, today, homeToday, daysToStart, dayNumber, totalDays }
 * A parada atual é a que contém a data de hoje no fuso dela; em dia de deslocamento (duas
 * paradas valem) ganha a parada do documento do dia, senão a que começa por último.
 */
export function tripContext(meta, days, at) {
  const date = toDate(at);
  const m = meta || {};
  const stops = Array.isArray(m.stops) ? m.stops : [];
  const homeTz = isValidTz(m.homeTz) ? m.homeTz : deviceTz();
  const homeToday = todayIn(homeTz, date);

  const candidates = stops.filter((s) => {
    if (!s || !isYmd(s.from) || !isYmd(s.to)) return false;
    const d = todayIn(isValidTz(s.tz) ? s.tz : homeTz, date);
    return s.from <= d && d <= s.to;
  });
  let stop = null;
  if (candidates.length === 1) {
    stop = candidates[0];
  } else if (candidates.length > 1) {
    const byDay = candidates.find((s) => {
      const d = todayIn(isValidTz(s.tz) ? s.tz : homeTz, date);
      const doc = (days || []).find((x) => x && x.date === d);
      return doc && doc.stopId === s.id;
    });
    stop = byDay || candidates.slice().sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  }

  const tz = stop && isValidTz(stop.tz) ? stop.tz : homeTz;
  const today = todayIn(tz, date);
  const hasRange = isYmd(m.start) && isYmd(m.end);
  let phase = 'during';
  if (!stop) {
    if (!hasRange) phase = 'before';
    else if (homeToday < m.start) phase = 'before';
    else if (homeToday > m.end) phase = 'after';
  }
  return {
    phase, stop, tz, today, homeTz, homeToday,
    daysToStart: hasRange ? Math.max(0, diffDays(homeToday, m.start)) : null,
    dayNumber: hasRange && phase === 'during' ? diffDays(m.start, today) + 1 : null,
    totalDays: hasRange ? diffDays(m.start, m.end) + 1 : null,
  };
}

/** Todos os itens com horário, de todos os dias, em ordem de `utc`. */
export function scheduleItems(days) {
  const out = [];
  for (const day of days || []) {
    if (!day || !Array.isArray(day.items)) continue;
    for (const item of day.items) {
      if (!item) continue;
      const startMs = tMs(item.start);
      if (Number.isNaN(startMs)) continue;
      const endMs = tMs(item.end);
      out.push({ ...item, date: day.date, stopId: day.stopId, startMs, endMs: Number.isNaN(endMs) ? null : endMs });
    }
  }
  out.sort((a, b) => a.startMs - b.startMs);
  return out;
}

/**
 * Itens em andamento e os próximos.
 * Com `end`: em andamento entre início e fim. Sem `end`: até o próximo item do mesmo dia
 * começar (ou por 2 h, se for o último do dia).
 * -> { current: [item], next: [item], nextInMs }
 */
export function nowAndNext(days, at) {
  const nowMs = toDate(at).getTime();
  const all = scheduleItems(days);
  const current = [];
  for (let i = 0; i < all.length; i += 1) {
    const it = all[i];
    if (it.startMs > nowMs) break;
    let until = it.endMs;
    if (until == null) {
      const later = all.slice(i + 1).find((x) => x.date === it.date && x.startMs > it.startMs);
      until = later ? later.startMs : it.startMs + OPEN_ITEM_MS;
    }
    if (nowMs < until) current.push({ ...it, untilMs: until, openEnded: it.endMs == null });
  }
  const first = all.find((x) => x.startMs > nowMs);
  const next = first ? all.filter((x) => x.startMs === first.startMs) : [];
  return { current, next, nextInMs: first ? first.startMs - nowMs : null };
}
