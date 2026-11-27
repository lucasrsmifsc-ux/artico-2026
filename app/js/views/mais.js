// Mais: menu e despacho para Pendências, Mala, Aurora e clima, Conquistas, Úteis e Diagnóstico.
import { h, icon, empty } from '../ui.js';
import * as time from '../time.js';
import listasView, { listItems, isDone } from './listas.js';
import auroraView from './aurora.js';
import conquistasView, { wishProgress } from './conquistas.js';
import uteisView from './uteis.js';
import diagnosticoView from './diagnostico.js';

function menu(ctx) {
  const { store, meta, travelers } = ctx;

  const pend = listItems(store, 'pendencias');
  const open = pend.filter((i) => !isDone(store, i.id));
  const tc = time.tripContext(meta, [], ctx.now);
  const today = tc.phase === 'before' ? tc.homeToday : tc.today;
  const overdue = open.filter((i) => { const d = time.deadlineInfo(i.deadline, today); return d && d.overdue; }).length;
  let pendSub = 'Nada por aqui ainda';
  if (pend.length) {
    pendSub = open.length ? (open.length === 1 ? '1 em aberto' : `${open.length} em aberto`) : 'Tudo resolvido';
    if (overdue) pendSub += overdue === 1 ? ', 1 vencida' : `, ${overdue} vencidas`;
  }

  const mala = listItems(store, 'mala');
  const malaSub = mala.length
    ? travelers.map((t) => `${t.name} ${mala.filter((i) => isDone(store, i.id, t.id)).length}/${mala.length}`).join(' · ')
    : 'Lista vazia';

  const wp = wishProgress(store, meta);
  const info = store.get('info/uteis');
  const notes = store.list('note/').length;

  const entries = [
    { href: '#/mais/pendencias', icon: 'list', title: 'Pendências', sub: pendSub, alert: overdue > 0 },
    { href: '#/mais/mala', icon: 'bag', title: 'Mala', sub: malaSub },
    { href: '#/mais/aurora', icon: 'aurora', title: 'Aurora e clima', sub: 'Kp, nuvens e temperatura da parada' },
    { href: '#/mais/conquistas', icon: 'star', title: 'Conquistas', sub: wp.wishes.length ? `${wp.done} de ${wp.wishes.length} selos` : 'Cartela de selos' },
    { href: '#/mais/uteis', icon: 'info', title: 'Úteis', sub: [info ? 'Telefones e links' : null, notes ? (notes === 1 ? '1 anotação' : `${notes} anotações`) : null].filter(Boolean).join(' · ') || 'Telefones, links e anotações' },
    { href: '#/mais/diagnostico', icon: 'gear', title: 'Diagnóstico', sub: 'Versão, sincronização e bloqueio' },
  ];

  const node = h('ul', { class: 'list' }, entries.map((e) =>
    h('li', null,
      h('a', { class: 'item', href: e.href },
        h('span', { class: 'lead' }, icon(e.icon)),
        h('span', { class: 'grow' },
          h('span', { class: 'title' }, e.title),
          h('span', { class: `sub${e.alert ? ' alert-text' : ''}` }, e.sub)),
        h('span', { class: 'chev' }, icon('chevron', 18))))));
  return { title: 'Mais', node };
}

export default function maisView(ctx) {
  const [sub] = ctx.params;
  if (!sub) return menu(ctx);
  if (sub === 'pendencias' || sub === 'mala') return listasView(ctx, sub);
  if (sub === 'aurora') return auroraView(ctx);
  if (sub === 'conquistas') return conquistasView(ctx);
  if (sub === 'uteis') return uteisView(ctx);
  if (sub === 'diagnostico') return diagnosticoView(ctx);
  return { title: 'Mais', back: '#/mais', node: empty('Esta tela não existe.') };
}
