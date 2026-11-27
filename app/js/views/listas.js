// Listas de marcar: Pendências (com prazo e link) e Mala (um tique por pessoa).
import { h, empty, bar, field, extLink, toast } from '../ui.js';
import * as time from '../time.js';
import * as money from '../money.js';

const TITLES = { pendencias: 'Pendências', mala: 'Mala' };

export function listItems(store, list) {
  return store.list('item/')
    .filter((i) => i && i.list === list)
    .sort((a, b) => {
      const oa = Number.isFinite(a.order) ? a.order : Infinity;
      const ob = Number.isFinite(b.order) ? b.order : Infinity;
      return (oa - ob) || String(a.text || '').localeCompare(String(b.text || ''), 'pt-BR');
    });
}

/** "item/mala~luvas" -> "tick/mala~luvas" (ou "tick/mala~luvas~lucas" com pessoa). */
export function tickId(itemId, person) {
  const base = `tick/${String(itemId).slice('item/'.length)}`;
  return person ? `${base}~${person}` : base;
}

export function isDone(store, itemId, person) {
  const t = store.get(tickId(itemId, person));
  return Boolean(t && t.done);
}

function setTick(ctx, id, done) {
  ctx.store.put(id, { done, ...ctx.stamp() }).catch((err) => {
    console.error(err);
    toast('Não deu para gravar');
  });
}

function priceText(price) {
  if (price == null || price === '') return '';
  if (typeof price === 'object') {
    if (Number.isFinite(Number(price.amount)) && price.currency) return money.fmtMoney(Math.round(Number(price.amount) * 100), price.currency);
    return '';
  }
  return String(price);
}

function domId(itemId, suffix = '') {
  return `chk-${String(itemId).replace(/[^A-Za-z0-9_-]/g, '-')}${suffix ? `-${suffix}` : ''}`;
}

function addForm(ctx, list, items) {
  const st = ctx.state;
  if (st.text == null) { st.text = ''; st.deadline = ''; }
  const add = async (e) => {
    e.preventDefault();
    const text = String(st.text || '').trim();
    if (!text) { st.error = 'Escreva o que falta.'; ctx.rerender(); return; }
    const maxOrder = items.reduce((m, i) => (Number.isFinite(i.order) ? Math.max(m, i.order) : m), 0);
    const body = { list, text, order: maxOrder + 1, src: 'app' };
    if (list === 'pendencias' && time.isYmd(st.deadline)) body.deadline = st.deadline;
    try {
      await ctx.store.put(`item/${list}~${ctx.store.newId()}`, body);
      st.text = '';
      st.deadline = '';
      st.error = null;
      st.open = false;
      toast('Adicionado');
    } catch (err) {
      console.error(err);
      st.error = 'Não deu para gravar. Tente de novo.';
    }
    ctx.rerender();
  };
  if (!st.open) {
    return h('button', { type: 'button', class: 'btn block', id: 'list-add-open', onclick: () => { st.open = true; ctx.rerender(); document.getElementById('fld-text')?.focus(); } },
      list === 'mala' ? 'Adicionar item' : 'Adicionar pendência');
  }
  return h('form', { class: 'form card', novalidate: true, onsubmit: add },
    field(st, 'text', { label: list === 'mala' ? 'Novo item da mala' : 'Nova pendência', autocomplete: 'off', maxlength: 160, enterkeyhint: 'done' }),
    list === 'pendencias' ? field(st, 'deadline', { label: 'Prazo (opcional)', kind: 'date' }) : null,
    st.error ? h('p', { class: 'error', role: 'alert' }, st.error) : null,
    h('div', { class: 'btn-row' },
      h('button', { type: 'submit', class: 'btn primary', id: 'list-add' }, 'Adicionar'),
      h('button', { type: 'button', class: 'btn', id: 'list-add-cancel', onclick: () => { st.open = false; st.error = null; ctx.rerender(); } }, 'Cancelar')));
}

function removeButton(ctx, item, tickIds) {
  if (item.src !== 'app') return null;
  return h('button', {
    type: 'button', class: 'link-btn small', id: domId(item.id, 'del'),
    onclick: async () => {
      try {
        for (const id of tickIds) if (ctx.store.get(id)) await ctx.store.remove(id);
        await ctx.store.remove(item.id);
        toast('Removido');
      } catch (err) {
        console.error(err);
        toast('Não deu para remover');
      }
    },
  }, 'Remover');
}

function pendencias(ctx) {
  const { store } = ctx;
  const items = listItems(store, 'pendencias');
  const tc = time.tripContext(ctx.meta, [], ctx.now);
  const today = tc.phase === 'before' ? tc.homeToday : tc.today;
  const doneCount = items.filter((i) => isDone(store, i.id)).length;

  const rows = items.map((item) => {
    const tid = tickId(item.id);
    const done = isDone(store, item.id);
    const info = !done && item.deadline ? time.deadlineInfo(item.deadline, today) : null;
    const cid = domId(item.id);
    const price = priceText(item.price);
    return h('li', { class: done ? 'done' : null },
      h('span', { class: 'box' },
        h('input', { type: 'checkbox', id: cid, checked: done, onchange: (e) => setTick(ctx, tid, e.target.checked) })),
      h('div', { class: 'txt' },
        h('label', { for: cid }, item.text || ''),
        item.note ? h('p', { class: 'muted small' }, item.note) : null,
        h('div', { class: 'meta' },
          time.isYmd(item.deadline)
            ? h('span', { class: `tag ${info ? (info.overdue ? 'overdue' : info.soon ? 'confirmar' : 'plain') : 'plain'}` },
              info ? `${info.label} · ${time.fmtDayMonth(item.deadline)}` : `até ${time.fmtDayMonth(item.deadline)}`)
            : null,
          price ? h('span', { class: 'num' }, price) : null,
          item.url ? extLink(item.url, 'Abrir link') : null,
          removeButton(ctx, item, [tid]))));
  });

  const node = h('div', { class: 'stack' },
    items.length
      ? h('div', { class: 'card' },
        h('p', { class: 'progress-line' }, h('span', null, h('b', null, `${doneCount} de ${items.length}`), ' resolvidas')),
        bar(doneCount / items.length, 'ok'))
      : null,
    items.length ? h('ul', { class: 'list checks' }, rows) : empty('Nenhuma pendência por aqui.'),
    addForm(ctx, 'pendencias', items));
  return { title: TITLES.pendencias, back: '#/mais', node };
}

function mala(ctx) {
  const { store, travelers } = ctx;
  const items = listItems(store, 'mala');
  // Quem usa o aparelho aparece primeiro.
  const people = travelers.slice().sort((a, b) => (a.id === ctx.me ? -1 : b.id === ctx.me ? 1 : 0));

  const rows = items.map((item) => {
    const all = people.every((p) => isDone(store, item.id, p.id));
    return h('li', { class: all ? 'done' : null },
      h('div', { class: 'txt' },
        h('label', { for: domId(item.id, people[0] && people[0].id) }, item.text || ''),
        item.note ? h('p', { class: 'muted small' }, item.note) : null,
        item.src === 'app' ? h('div', { class: 'meta' }, removeButton(ctx, item, people.map((p) => tickId(item.id, p.id)))) : null),
      h('div', { class: 'who' }, people.map((p) => {
        const cid = domId(item.id, p.id);
        return h('label', { for: cid },
          h('input', {
            type: 'checkbox', id: cid, checked: isDone(store, item.id, p.id),
            'aria-label': `${item.text || 'Item'}: ${p.name}`,
            onchange: (e) => setTick(ctx, tickId(item.id, p.id), e.target.checked),
          }),
          p.name);
      })));
  });

  const node = h('div', { class: 'stack' },
    items.length
      ? h('div', { class: 'card' }, people.map((p) => {
        const n = items.filter((i) => isDone(store, i.id, p.id)).length;
        return h('div', { class: 'stack' },
          h('p', { class: 'progress-line' }, h('span', null, p.name, ' ', h('b', null, `${n} de ${items.length}`))),
          bar(n / items.length, 'thin ok'));
      }))
      : null,
    items.length ? h('ul', { class: 'list checks' }, rows) : empty('A lista da mala está vazia.'),
    addForm(ctx, 'mala', items));
  return { title: TITLES.mala, back: '#/mais', node };
}

export default function listasView(ctx, list) {
  return list === 'mala' ? mala(ctx) : pendencias(ctx);
}
