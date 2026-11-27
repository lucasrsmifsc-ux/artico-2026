// Roteiro: lista de dias e o dia aberto (fotos com crédito, linha do tempo com hora local e etiqueta).
import { h, icon, empty, tagPill, extLink, mapsUrl, telHref, refId, slugOf } from '../ui.js';
import * as time from '../time.js';

const PHOTO_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g|png|webp)$/i;

export function sortedDays(store) {
  return store.list('day/').filter((d) => d && time.isYmd(d.date)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Itens em ordem de `utc`; item sem horário fica logo depois do anterior, como foi escrito. */
export function orderedItems(day) {
  const items = Array.isArray(day && day.items) ? day.items.filter(Boolean) : [];
  let last = -Infinity;
  return items
    .map((item, index) => {
      const ms = time.tMs(item.start);
      if (!Number.isNaN(ms)) last = ms;
      return { item, key: Number.isNaN(ms) ? last : ms, index };
    })
    .sort((a, b) => (a.key - b.key) || (a.index - b.index))
    .map((x) => x.item);
}

/** Reserva e lugar ligados a um item (o lugar do item vale mais que o da reserva). */
export function resolveItem(store, item) {
  const resId = refId('res', item.resId);
  const res = resId ? store.get(resId) : null;
  const placeId = refId('place', item.placeId) || (res ? refId('place', res.placeId) : null);
  const place = placeId ? store.get(placeId) : null;
  const phone = (place && place.phone) || (res && res.contact && res.contact.phone) || null;
  return { res, resSlug: res ? slugOf(resId) : null, place, phone };
}

function itemLinks(store, item) {
  const { resSlug, place, phone } = resolveItem(store, item);
  const out = [];
  const map = mapsUrl(place);
  if (map) out.push(h('a', { href: map, target: '_blank', rel: 'noopener noreferrer' }, icon('pin', 16), 'Mapa'));
  const tel = telHref(phone);
  if (tel) out.push(h('a', { href: tel }, icon('phone', 16), 'Ligar'));
  if (resSlug) out.push(h('a', { href: `#/reservas/${encodeURIComponent(resSlug)}` }, icon('ticket', 16), 'Reserva'));
  return out.length ? h('div', { class: 'item-links' }, out) : null;
}

/**
 * Linha do tempo de um dia.
 * opts.nowMs marca o que já passou; opts.currentIds destaca os itens em andamento; opts.links mostra Mapa/Ligar/Reserva.
 */
export function itemsList(store, items, opts = {}) {
  const { nowMs = null, currentIds = null, links = true } = opts;
  if (!items.length) return empty('Sem itens neste dia.');
  return h('ul', { class: 'items' }, items.map((item) => {
    const startMs = time.tMs(item.start);
    const isCurrent = Boolean(currentIds && item.id != null && currentIds.has(item.id));
    const isPast = nowMs != null && !isCurrent && !Number.isNaN(startMs) && startMs < nowMs;
    const hm = time.fmtTTime(item.start);
    const endHm = time.fmtTTime(item.end);
    const twoZones = Boolean(item.start && item.end && item.start.tz && item.end.tz && item.start.tz !== item.end.tz);
    return h('li', { class: [isCurrent ? 'current' : '', isPast ? 'past' : ''].join(' ').trim() || null },
      h('span', { class: 't' }, hm || '·', endHm ? h('small', null, `até ${endHm}`) : null),
      h('div', null,
        h('div', null, item.title || '', item.tag ? ' ' : null, tagPill(item.tag)),
        item.note ? h('p', { class: 'note' }, item.note) : null,
        twoZones ? h('p', { class: 'note' }, 'Saída e chegada na hora local de cada lugar.') : null,
        links ? itemLinks(store, item) : null));
  }));
}

function photoFigure(photo) {
  if (!photo || !PHOTO_FILE.test(String(photo.file || ''))) return null;
  const credit = photo.credit ? extLink(photo.creditUrl, photo.credit) : null;
  const license = photo.license ? extLink(photo.licenseUrl, photo.license) : null;
  const hasCredit = credit || license;
  return h('figure', { class: 'ph' },
    h('img', { src: `./fotos/${photo.file}`, alt: photo.alt || '', loading: 'lazy' }),
    hasCredit
      ? h('figcaption', null, h('span', { class: 'cr' }, 'Foto: ', credit, credit && license ? ', ' : null, license, '.'))
      : null);
}

function stopName(meta, stopId) {
  const stop = (meta.stops || []).find((s) => s && s.id === stopId);
  return stop ? [stop.name, stop.country].filter(Boolean).join(', ') : '';
}

function listView(ctx) {
  const { store, meta } = ctx;
  const days = sortedDays(store);
  const tc = time.tripContext(meta, days, ctx.now);
  const stops = (meta.stops || []).filter((s) => s && s.name);

  const head = (meta.title || stops.length)
    ? h('div', { class: 'card' },
      meta.title ? h('h2', null, meta.title) : null,
      meta.subtitle ? h('p', { class: 'muted' }, meta.subtitle) : null,
      stops.length
        ? h('ul', { class: 'stack small' }, stops.map((s) =>
          h('li', { class: 'row between' },
            h('span', null, [s.name, s.country].filter(Boolean).join(', ')),
            h('span', { class: 'muted num' }, time.fmtDateRange(s.from, s.to)))))
        : null)
    : null;

  const list = days.length
    ? h('ul', { class: 'list' }, days.map((d) =>
      h('li', { class: tc.phase === 'during' && d.date === tc.today ? 'today' : null },
        h('a', { class: 'item day-link', href: `#/roteiro/${d.date}`, 'aria-current': tc.phase === 'during' && d.date === tc.today ? 'date' : null },
          h('span', { class: 'date' },
            h('b', null, String(Number(d.date.slice(8, 10)))),
            h('span', null, `${time.weekdayShort(d.date)} · ${time.fmtDayMonth(d.date).split(' ')[1] || ''}`)),
          h('span', { class: 'grow' },
            h('span', { class: 'title' }, d.title || time.fmtDateLong(d.date)),
            h('span', { class: 'sub' }, d.where || stopName(meta, d.stopId))),
          h('span', { class: 'chev' }, icon('chevron', 18))))))
    : empty('O roteiro ainda não chegou neste aparelho.');

  return { title: 'Roteiro', node: h('div', { class: 'stack' }, head, list) };
}

function dayView(ctx, date) {
  const { store, meta } = ctx;
  const days = sortedDays(store);
  const index = days.findIndex((d) => d.date === date);
  if (index < 0) {
    return { title: 'Roteiro', back: '#/roteiro', node: empty('Este dia não está no roteiro.') };
  }
  const day = days[index];
  const prev = days[index - 1];
  const next = days[index + 1];
  const tc = time.tripContext(meta, days, ctx.now);
  const isToday = tc.phase === 'during' && tc.today === day.date;
  const nn = isToday ? time.nowAndNext([day], ctx.now) : null;
  const currentIds = nn ? new Set(nn.current.map((i) => i.id).filter((id) => id != null)) : null;
  const photos = (Array.isArray(day.photos) ? day.photos : []).map(photoFigure).filter(Boolean);
  const where = day.where || stopName(meta, day.stopId);

  const node = h('article', { class: 'stack' },
    h('header', { class: 'head-block' },
      h('p', { class: 'eyebrow' }, time.fmtDateLong(day.date), isToday ? ' · hoje' : ''),
      h('h2', null, day.title || time.fmtDate(day.date)),
      where ? h('p', { class: 'muted' }, where) : null),
    day.highlight ? h('p', { class: 'hl' }, h('small', null, 'Destaque'), day.highlight) : null,
    photos.length ? h('div', { class: 'gallery' }, photos) : null,
    h('div', { class: 'card' },
      itemsList(store, orderedItems(day), { nowMs: isToday ? ctx.now.getTime() : null, currentIds })),
    h('nav', { class: 'pager', 'aria-label': 'Outros dias' },
      prev ? h('a', { class: 'btn small', href: `#/roteiro/${prev.date}` }, icon('back', 16), time.fmtDate(prev.date)) : h('span'),
      next ? h('a', { class: 'btn small', href: `#/roteiro/${next.date}` }, time.fmtDate(next.date), icon('chevron', 16)) : h('span')));

  return { title: time.fmtDate(day.date), back: '#/roteiro', node, live: isToday };
}

export default function roteiroView(ctx) {
  return ctx.params[0] ? dayView(ctx, ctx.params[0]) : listView(ctx);
}
