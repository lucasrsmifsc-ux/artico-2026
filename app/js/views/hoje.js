// Hoje: antes da viagem (contagem e prazos), durante (agora / a seguir) e depois (resumo).
import { h, icon, empty, tagPill, actionLinks, bar } from '../ui.js';
import * as time from '../time.js';
import * as money from '../money.js';
import { sortedDays, orderedItems, itemsList, resolveItem } from './roteiro.js';

function tickDone(store, itemId) {
  const t = store.get(`tick/${itemId.slice('item/'.length)}`);
  return Boolean(t && t.done);
}

/** Pendências em aberto com prazo, vencidas primeiro. */
export function openDeadlines(store, today) {
  return store.list('item/')
    .filter((i) => i && i.list === 'pendencias' && time.isYmd(i.deadline) && !tickDone(store, i.id))
    .map((i) => ({ ...i, info: time.deadlineInfo(i.deadline, today) }))
    .sort((a, b) => (a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0));
}

function noData(ctx) {
  const syncing = ctx.status.syncing;
  return h('div', { class: 'card stack center' },
    h('h2', null, 'Ainda sem dados da viagem'),
    h('p', { class: 'muted' }, ctx.status.online
      ? 'Os dados chegam na primeira sincronização.'
      : 'Sem internet agora. Os dados chegam quando este aparelho sincronizar.'),
    h('button', {
      type: 'button', class: 'btn primary', id: 'hoje-sync', disabled: syncing,
      onclick: () => { ctx.store.syncNow().catch((err) => console.error(err)); },
    }, syncing ? 'Sincronizando…' : 'Sincronizar agora'));
}

function deadlinesCard(ctx, today) {
  const list = openDeadlines(ctx.store, today);
  const overdue = list.filter((i) => i.info && i.info.overdue).length;
  return h('section', { class: 'stack' },
    h('div', { class: 'sec-head' },
      h('h2', null, 'Pendências com prazo'),
      h('a', { href: '#/mais/pendencias' }, 'Ver todas')),
    overdue ? h('p', { class: 'card alert' }, overdue === 1 ? '1 pendência vencida.' : `${overdue} pendências vencidas.`) : null,
    list.length
      ? h('ul', { class: 'list' }, list.map((i) =>
        h('li', null,
          h('a', { class: 'item', href: '#/mais/pendencias' },
            h('span', { class: 'grow' },
              h('span', { class: 'title' }, i.text || ''),
              h('span', { class: 'sub' }, `até ${time.fmtDate(i.deadline)}`)),
            i.info ? h('span', { class: `tag ${i.info.overdue ? 'overdue' : i.info.soon ? 'confirmar' : 'plain'}` }, i.info.label) : null))))
      : empty('Nenhuma pendência com prazo em aberto.'));
}

function before(ctx, tc) {
  const { meta, store } = ctx;
  const n = tc.daysToStart;
  const toBook = store.list('res/').filter((r) => r && r.verification && r.verification.status === 'pending').length;
  let count = null;
  if (n != null) {
    count = n === 0
      ? h('p', { class: 'big' }, 'É hoje')
      : h('p', null, h('span', { class: 'big' }, String(n)), ' ', n === 1 ? 'dia para a viagem' : 'dias para a viagem');
  }
  return h('div', { class: 'stack' },
    h('section', { class: 'hero' },
      h('p', { class: 'eyebrow' }, n != null && n > 0 ? (n === 1 ? 'Falta' : 'Faltam') : 'Contagem'),
      count,
      meta.title ? h('h2', null, meta.title) : null,
      meta.subtitle ? h('p', { class: 'lede' }, meta.subtitle) : null,
      time.isYmd(meta.start) && time.isYmd(meta.end)
        ? h('div', { class: 'facts' },
          h('div', { class: 'fact' }, h('b', null, time.fmtDateRange(meta.start, meta.end)), h('span', null, `${tc.totalDays} dias, a partir de ${time.fmtDate(meta.start)}`)))
        : null),
    deadlinesCard(ctx, tc.homeToday),
    toBook
      ? h('a', { class: 'card warn row between', href: '#/reservas' },
        h('span', null, toBook === 1 ? '1 reserva ainda por fazer' : `${toBook} reservas ainda por fazer`),
        icon('chevron', 18))
      : null);
}

function itemCard(ctx, item, kind, nowMs) {
  const { res, resSlug, place, phone } = resolveItem(ctx.store, item);
  const startHm = time.fmtTTime(item.start);
  const endHm = time.fmtTTime(item.end);
  let when;
  if (kind === 'now') {
    when = endHm ? `${startHm} a ${endHm}` : `desde ${startHm}`;
    if (item.endMs != null && item.endMs > nowMs) when += ` · termina ${time.countdown(item.endMs - nowMs)}`;
  } else {
    const local = time.tLocal(item.start);
    const sameDay = local && local.ymd === ctx.todayYmd;
    when = sameDay ? startHm : time.fmtT(item.start);
    if (endHm) when += ` a ${endHm}`;
  }
  return h('article', { class: `card ${kind === 'now' ? 'now-card' : 'next-card'}` },
    h('div', { class: 'row between' },
      h('p', { class: 'eyebrow' }, kind === 'now' ? 'Agora' : 'A seguir'),
      kind === 'next' ? h('span', { class: 'countdown' }, time.countdown(item.startMs - nowMs)) : null),
    h('h3', null, item.title || (res && res.title) || '', item.tag ? ' ' : null, tagPill(item.tag)),
    h('p', { class: 'when' }, when, place && place.name ? ` · ${place.name}` : ''),
    item.note ? h('p', { class: 'muted small' }, item.note) : null,
    actionLinks({ place, phone, resSlug }));
}

function during(ctx, tc, days) {
  const { meta } = ctx;
  const nowMs = ctx.now.getTime();
  const nn = time.nowAndNext(days, ctx.now);
  const today = days.find((d) => d.date === tc.today) || null;
  const currentIds = new Set(nn.current.map((i) => i.id).filter((id) => id != null));
  const homeTz = tc.homeTz;
  const local = time.timeIn(tc.tz, ctx.now);
  const home = time.timeIn(homeTz, ctx.now);
  const diff = time.tzDiffLabel(homeTz, tc.tz, ctx.now);
  const c = { ...ctx, todayYmd: tc.today };

  const hero = h('section', { class: 'hero' },
    h('p', { class: 'eyebrow' },
      tc.dayNumber && tc.totalDays ? `Dia ${tc.dayNumber} de ${tc.totalDays} · ` : '',
      time.fmtDate(tc.today)),
    h('h2', null, tc.stop ? tc.stop.name : (meta.title || 'Em viagem')),
    today && today.title ? h('p', { class: 'lede' }, today.title) : null,
    h('div', { class: 'facts' },
      tc.stop ? h('div', { class: 'fact' }, h('b', null, local), h('span', null, 'hora local')) : null,
      h('div', { class: 'fact' }, h('b', null, home), h('span', null, tc.stop && diff !== 'mesma hora' ? `no Brasil (${diff})` : 'no Brasil'))));

  const cards = [
    ...nn.current.map((i) => itemCard(c, i, 'now', nowMs)),
    ...nn.next.map((i) => itemCard(c, i, 'next', nowMs)),
  ];

  return h('div', { class: 'stack' },
    hero,
    cards.length ? cards : h('p', { class: 'card muted' }, 'Nada mais na agenda.'),
    today
      ? h('section', { class: 'stack' },
        h('div', { class: 'sec-head' },
          h('h2', null, 'O dia de hoje'),
          h('a', { href: `#/roteiro/${today.date}` }, 'Abrir no roteiro')),
        today.highlight ? h('p', { class: 'hl' }, h('small', null, 'Destaque'), today.highlight) : null,
        h('div', { class: 'card' }, itemsList(ctx.store, orderedItems(today), { nowMs, currentIds, links: false })))
      : h('p', { class: 'card muted' }, 'Sem roteiro para hoje.'),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn', href: '#/gastos/novo' }, icon('plus', 18), 'Anotar gasto'),
      h('a', { class: 'btn', href: '#/mais/aurora' }, icon('aurora', 18), 'Aurora e clima')));
}

function after(ctx) {
  const { meta, store } = ctx;
  const rates = money.ratesOf(meta, store.get('set/rates'));
  const budget = meta.budget || {};
  const sum = money.summarize(store.list('exp/'), { categories: budget.categories || [], rates });
  const ceiling = money.brlToMinor(budget.ceilingBRL);
  const wishes = Array.isArray(meta.wishes) ? meta.wishes : [];
  const done = wishes.filter((w) => { const t = store.get(`tick/wish~${w.id}`); return t && t.done; }).length;
  return h('div', { class: 'stack' },
    h('section', { class: 'hero' },
      h('p', { class: 'eyebrow' }, 'Viagem concluída'),
      h('h2', null, meta.title || 'Bem-vindos de volta'),
      time.isYmd(meta.start) && time.isYmd(meta.end) ? h('p', { class: 'lede' }, time.fmtDateRange(meta.start, meta.end)) : null,
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('b', null, money.fmtBRL(sum.totalMinor)), h('span', null, ceiling ? `gastos, de ${money.fmtBRL(ceiling)}` : 'gastos anotados')),
        wishes.length ? h('div', { class: 'fact' }, h('b', null, `${done} de ${wishes.length}`), h('span', null, 'conquistas')) : null)),
    ceiling ? h('div', { class: 'card' }, h('p', { class: 'eyebrow' }, 'Teto de gastos'), bar(sum.totalMinor / ceiling, sum.totalMinor > ceiling ? 'over' : 'ok')) : null,
    h('ul', { class: 'list' },
      h('li', null, h('a', { class: 'item', href: '#/gastos' }, h('span', { class: 'lead' }, icon('wallet')), h('span', { class: 'grow title' }, 'Ver os gastos'), h('span', { class: 'chev' }, icon('chevron', 18)))),
      h('li', null, h('a', { class: 'item', href: '#/mais/conquistas' }, h('span', { class: 'lead' }, icon('star')), h('span', { class: 'grow title' }, 'Ver as conquistas'), h('span', { class: 'chev' }, icon('chevron', 18)))),
      h('li', null, h('a', { class: 'item', href: '#/roteiro' }, h('span', { class: 'lead' }, icon('route')), h('span', { class: 'grow title' }, 'Rever o roteiro'), h('span', { class: 'chev' }, icon('chevron', 18))))));
}

export default function hojeView(ctx) {
  const { store, meta } = ctx;
  const days = sortedDays(store);
  if (!meta.title && !meta.start && !days.length) return { title: 'Hoje', node: noData(ctx), live: true };
  const tc = time.tripContext(meta, days, ctx.now);
  let node;
  if (tc.phase === 'before') node = before(ctx, tc);
  else if (tc.phase === 'after') node = after(ctx);
  else node = during(ctx, tc, days);
  return { title: 'Hoje', node, live: true };
}
