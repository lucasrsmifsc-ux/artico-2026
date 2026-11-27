// Reservas: lista por tipo, detalhe (códigos, preço, contato, acesso) e "Mostrar no balcão".
import { h, icon, empty, extLink, telHref, mailHref, actionLinks, copyText, toast, refId, slugOf, asLines } from '../ui.js';
import * as time from '../time.js';
import * as money from '../money.js';

const KINDS = [
  { id: 'voo', plural: 'Voos', one: 'Voo' },
  { id: 'hospedagem', plural: 'Hospedagem', one: 'Hospedagem' },
  { id: 'passeio', plural: 'Passeios', one: 'Passeio' },
  { id: 'transporte', plural: 'Transporte', one: 'Transporte' },
];
const OTHER_KIND = { id: 'outro', plural: 'Outras', one: 'Reserva' };
const VERIFICATION = {
  doc: 'Comprovante visto',
  told: 'Informado por vocês',
  pending: 'Falta reservar',
};

function kindOf(res) {
  return KINDS.find((k) => k.id === res.kind) || OTHER_KIND;
}

function verificationBadge(res) {
  const status = res.verification && res.verification.status;
  if (!VERIFICATION[status]) return null;
  return h('span', { class: `tag ${status}` }, VERIFICATION[status]);
}

function byOrder(a, b) {
  const oa = Number.isFinite(a.order) ? a.order : Infinity;
  const ob = Number.isFinite(b.order) ? b.order : Infinity;
  if (oa !== ob) return oa - ob;
  const ta = time.tMs(a.start);
  const tb = time.tMs(b.start);
  return (Number.isNaN(ta) ? Infinity : ta) - (Number.isNaN(tb) ? Infinity : tb);
}

function listView(ctx) {
  const all = ctx.store.list('res/').filter(Boolean).sort(byOrder);
  if (!all.length) return { title: 'Reservas', node: empty('Nenhuma reserva ainda.') };
  const pending = all.filter((r) => r.verification && r.verification.status === 'pending').length;
  const groups = [...KINDS, OTHER_KIND]
    .map((k) => ({ kind: k, items: all.filter((r) => kindOf(r).id === k.id) }))
    .filter((g) => g.items.length);

  const node = h('div', { class: 'stack' },
    h('p', { class: 'muted small' },
      all.length === 1 ? '1 reserva' : `${all.length} reservas`,
      pending ? ` · ${pending === 1 ? '1 falta reservar' : `${pending} faltam reservar`}` : ''),
    groups.map((g) => h('section', { class: 'stack' },
      h('h2', null, g.kind.plural),
      h('ul', { class: 'list' }, g.items.map((r) => {
        const when = time.fmtTRange(r.start, r.end);
        return h('li', null,
          h('a', { class: 'item', href: `#/reservas/${encodeURIComponent(slugOf(r.id))}` },
            h('span', { class: 'grow' },
              h('span', { class: 'title' }, r.title || g.kind.one),
              r.provider ? h('span', { class: 'sub' }, r.provider) : null,
              when ? h('span', { class: 'sub num-wrap' }, when) : null,
              h('span', { class: 'sub' }, verificationBadge(r))),
            h('span', { class: 'chev' }, icon('chevron', 18))));
      })))));
  return { title: 'Reservas', node };
}

function codesCard(ctx, res) {
  const codes = (Array.isArray(res.codes) ? res.codes : []).filter((c) => c && c.value != null && c.value !== '');
  if (!codes.length) return null;
  const revealed = ctx.state.revealed || (ctx.state.revealed = {});
  return h('section', { class: 'card' },
    h('h3', null, codes.length === 1 ? 'Código' : 'Códigos'),
    h('div', null, codes.map((c, i) => {
      const hidden = Boolean(c.secret) && !revealed[i];
      const value = String(c.value);
      return h('div', { class: 'code-row' },
        h('div', { class: 'grow' },
          h('span', null, c.label || 'Código'),
          hidden
            ? h('button', {
              type: 'button', class: 'link-btn code hidden', id: `code-show-${i}`,
              'aria-label': `Mostrar ${c.label || 'código'}`,
              onclick: () => { revealed[i] = true; ctx.rerender(); },
            }, '••••••')
            : h('b', { class: 'code' }, value)),
        c.secret
          ? h('button', {
            type: 'button', class: 'icon-btn', id: `code-eye-${i}`,
            'aria-label': hidden ? `Mostrar ${c.label || 'código'}` : `Ocultar ${c.label || 'código'}`,
            'aria-pressed': hidden ? 'false' : 'true',
            onclick: () => { revealed[i] = hidden; ctx.rerender(); },
          }, icon(hidden ? 'eye' : 'eyeoff'))
          : null,
        h('button', {
          type: 'button', class: 'icon-btn', id: `code-copy-${i}`, 'aria-label': `Copiar ${c.label || 'código'}`,
          onclick: async () => { toast((await copyText(value)) ? 'Copiado' : 'Não deu para copiar'); },
        }, icon('copy')));
    })));
}

function priceBlock(res) {
  const p = res.price;
  if (!p || !Number.isFinite(Number(p.amount))) return null;
  // price.amount vem em unidade maior (ex.: 2200 = NOK 2.200).
  return h('div', null,
    h('dt', null, 'Preço'),
    h('dd', null,
      h('b', { class: 'num' }, money.fmtMoney(Math.round(Number(p.amount) * 100), p.currency)),
      ' ',
      typeof p.paid === 'boolean' ? h('span', { class: `tag ${p.paid ? 'doc' : 'pending'}` }, p.paid ? 'pago' : 'a pagar') : null,
      p.note ? h('p', { class: 'muted small' }, p.note) : null));
}

function contactBlock(res) {
  const c = res.contact;
  if (!c) return null;
  const rows = [];
  const tel = telHref(c.phone);
  if (c.phone) rows.push(h('li', null, tel ? h('a', { href: tel }, String(c.phone)) : String(c.phone)));
  const mail = mailHref(c.email);
  if (c.email) rows.push(h('li', null, mail ? h('a', { href: mail }, String(c.email)) : String(c.email)));
  if (c.url) rows.push(h('li', null, extLink(c.url, 'Abrir o site')));
  if (!rows.length) return null;
  return h('div', null, h('dt', null, 'Contato'), h('dd', null, h('ul', { class: 'stack' }, rows)));
}

function textBlock(label, value) {
  const lines = asLines(value);
  if (!lines.length) return null;
  return h('div', null, h('dt', null, label), h('dd', { class: 'pre' }, lines.join('\n')));
}

function detailView(ctx, slug) {
  const { store } = ctx;
  const res = store.get(`res/${slug}`);
  if (!res) return { title: 'Reservas', back: '#/reservas', node: empty('Reserva não encontrada.') };
  const kind = kindOf(res);
  const placeId = refId('place', res.placeId);
  const place = placeId ? store.get(placeId) : null;
  const v = res.verification || {};
  const who = (Array.isArray(res.travelers) ? res.travelers : []).map((id) => ctx.nameOf(id)).filter(Boolean);
  const when = time.fmtTRange(res.start, res.end);
  const twoZones = res.start && res.end && res.start.tz && res.end.tz && res.start.tz !== res.end.tz;
  const notes = asLines(res.notes);
  const hasCounter = res.counter && (res.counter.headline || asLines(res.counter.lines).length);

  const node = h('article', { class: 'stack' },
    h('header', { class: 'stack' },
      h('h2', null, res.title || kind.one),
      res.provider ? h('p', { class: 'muted' }, res.provider) : null,
      h('p', null, verificationBadge(res))),
    hasCounter
      ? h('a', { class: 'btn primary block', href: `#/reservas/${encodeURIComponent(slug)}/balcao` }, 'Mostrar no balcão')
      : null,
    h('section', { class: 'card' },
      h('dl', { class: 'kv' },
        when ? h('div', null, h('dt', null, 'Quando'), h('dd', { class: 'num-wrap' }, when, twoZones ? h('p', { class: 'muted small' }, 'Cada horário está na hora local do lugar.') : null)) : null,
        who.length ? h('div', null, h('dt', null, 'Para'), h('dd', null, who.join(' e '))) : null,
        priceBlock(res),
        textBlock('Cancelamento', res.cancel),
        textBlock('Acesso', res.access),
        contactBlock(res))),
    codesCard(ctx, res),
    place
      ? h('section', { class: 'card' },
        h('h3', null, place.name || 'Local'),
        place.address ? h('p', { class: 'muted' }, place.address) : null,
        actionLinks({ place, phone: place.phone || (res.contact && res.contact.phone) }))
      : null,
    notes.length
      ? h('section', { class: 'card' }, h('h3', null, 'Notas'), h('ul', { class: 'plain-list' }, notes.map((n) => h('li', null, n))))
      : null,
    (v.source || v.checkedOn)
      ? h('p', { class: 'muted small' },
        v.source ? `Fonte: ${v.source}` : '',
        v.source && v.checkedOn ? ' · ' : '',
        v.checkedOn ? `conferido em ${time.isYmd(v.checkedOn) ? time.fmtDate(v.checkedOn, { year: true }) : v.checkedOn}` : '')
      : null);

  return { title: kind.one, back: '#/reservas', node };
}

function counterView(ctx, slug) {
  const res = ctx.store.get(`res/${slug}`);
  const back = `#/reservas/${encodeURIComponent(slug)}`;
  const counter = res && res.counter;
  if (!counter) return { title: 'Reservas', back: '#/reservas', node: empty('Esta reserva não tem tela de balcão.') };

  // Mantém a tela acesa enquanto o balcão está aberto, onde o aparelho permitir.
  if (!ctx.state.started) {
    ctx.state.started = true;
    let lock = null;
    let gone = false;
    const acquire = async () => {
      try {
        if (navigator.wakeLock && !document.hidden) {
          const l = await navigator.wakeLock.request('screen');
          if (gone) { l.release().catch(() => {}); return; }
          lock = l;
        }
      } catch { /* sem permissão ou sem suporte */ }
    };
    const onVisible = () => { if (!document.hidden) acquire(); };
    acquire();
    document.addEventListener('visibilitychange', onVisible);
    ctx.onLeave(() => {
      gone = true;
      document.removeEventListener('visibilitychange', onVisible);
      if (lock) lock.release().catch(() => {});
    });
  }

  const lines = asLines(counter.lines);
  const node = h('div', { class: 'counter' },
    counter.headline ? h('p', { class: 'head' }, counter.headline) : null,
    lines.length ? h('div', { class: 'lines' }, lines.map((l) => h('p', null, l))) : null,
    h('div', { class: 'foot' },
      h('p', { class: 'hint' }, 'Se estiver escuro, aumente o brilho da tela.'),
      h('a', { class: 'btn block', href: back, id: 'counter-close' }, 'Fechar')));
  return { title: (res && res.title) || 'Balcão', bare: true, counter: true, node };
}

export default function reservasView(ctx) {
  const [slug, sub] = ctx.params;
  if (slug && sub === 'balcao') return counterView(ctx, slug);
  if (slug) return detailView(ctx, slug);
  return listView(ctx);
}
