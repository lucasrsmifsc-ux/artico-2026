// Gastos: total contra o teto, por categoria, lista por dia, formulário, câmbio e CSV.
import { h, icon, empty, bar, field, segmented, toast, saveTextFile, prefs, slugOf } from '../ui.js';
import * as time from '../time.js';
import * as money from '../money.js';

function context(ctx) {
  const { store, meta } = ctx;
  const budget = meta.budget || {};
  const categories = Array.isArray(budget.categories) ? budget.categories.filter((c) => c && c.id) : [];
  const rates = money.ratesOf(meta, store.get('set/rates'));
  return { budget, categories, rates };
}

function categoryOptions(categories) {
  const opts = categories.map((c) => ({ value: c.id, label: c.label || c.id }));
  if (!opts.some((o) => o.value === money.OTHER_CATEGORY.id)) opts.push({ value: money.OTHER_CATEGORY.id, label: money.OTHER_CATEGORY.label });
  return opts;
}

function ratesLine(rates) {
  const parts = [];
  if (rates.EUR) parts.push(`€ 1 = R$ ${money.fmtRate(rates.EUR)}`);
  if (rates.NOK) parts.push(`NOK 1 = R$ ${money.fmtRate(rates.NOK)}`);
  return parts.length ? parts.join(' · ') : 'Câmbio ainda não definido';
}

// ---------- lista ----------

function listView(ctx) {
  const { store, meta } = ctx;
  const { budget, categories, rates } = context(ctx);
  const expenses = store.list('exp/').filter(Boolean);
  const sum = money.summarize(expenses, { categories, rates });
  const ceiling = money.brlToMinor(budget.ceilingBRL);
  const estimate = money.brlToMinor(budget.estimateBRL);
  const left = ceiling - sum.totalMinor;
  const catLabel = Object.fromEntries(categoryOptions(categories).map((o) => [o.value, o.label]));

  const exportCsv = async () => {
    const csv = money.buildCsv(expenses, {
      rates,
      labels: {
        categories: catLabel,
        travelers: Object.fromEntries(ctx.travelers.map((t) => [t.id, t.name])),
        stops: Object.fromEntries((meta.stops || []).filter(Boolean).map((s) => [s.id, s.name])),
      },
    });
    try {
      const how = await saveTextFile('gastos-artico.csv', `﻿${csv}`, 'text/csv');
      if (how === 'downloaded') toast('CSV gerado');
    } catch (err) {
      console.error(err);
      toast('Não deu para exportar');
    }
  };

  const totalCard = h('section', { class: 'card' },
    h('p', { class: 'eyebrow' }, 'Total gasto'),
    h('p', { class: 'total' }, money.fmtBRL(sum.totalMinor)),
    ceiling
      ? [
        bar(sum.totalMinor / ceiling, left < 0 ? 'over' : ''),
        h('p', { class: 'row between small' },
          h('span', { class: 'muted' }, `teto de ${money.fmtBRL(ceiling)}`),
          h('span', { class: 'num' }, left >= 0 ? `restam ${money.fmtBRL(left)}` : `passou ${money.fmtBRL(-left)}`)),
      ]
      : null,
    estimate ? h('p', { class: 'muted small' }, `Estimativa da viagem: ${money.fmtBRL(estimate)}`) : null);

  const shown = sum.byCategory.filter((c) => c.spentMinor > 0 || c.estimateMinor > 0);
  const catCard = shown.length
    ? h('section', { class: 'card' },
      h('h2', null, 'Por categoria'),
      h('div', { class: 'stack' }, shown.map((c) =>
        h('div', { class: 'cat-row' },
          h('span', null, c.label),
          h('span', { class: 'num small' },
            money.fmtBRL(c.spentMinor),
            c.estimateMinor ? h('span', { class: 'muted' }, ` de ${money.fmtBRL(c.estimateMinor)}`) : null),
          c.estimateMinor ? bar(c.spentMinor / c.estimateMinor, `thin ${c.spentMinor > c.estimateMinor ? 'over' : ''}`) : null))))
    : null;

  const dayBlocks = sum.byDay.map((d) => [
    h('div', { class: 'day-head' },
      h('span', null, d.date ? time.fmtDate(d.date) : 'Sem data'),
      h('span', { class: 'num' }, money.fmtBRL(d.totalMinor))),
    h('ul', { class: 'list' }, d.items.map((e) =>
      h('li', null,
        h('a', { class: 'item', href: `#/gastos/${encodeURIComponent(slugOf(e.id))}` },
          h('span', { class: 'grow' },
            h('span', { class: 'title' }, e.note || catLabel[e.category] || 'Gasto'),
            h('span', { class: 'sub' }, [e.note ? catLabel[e.category] || e.category : null, e.paidBy ? ctx.nameOf(e.paidBy) : null].filter(Boolean).join(' · '))),
          h('span', { class: 'amt' },
            h('b', null, money.fmtMoney(e.amountMinor, e.currency)),
            e.currency !== 'BRL' ? h('span', { class: 'sub num' }, money.fmtBRL(e.brlMinor)) : null))))),
  ]);

  const node = h('div', { class: 'stack' },
    totalCard,
    h('a', { class: 'btn primary block', href: '#/gastos/novo' }, icon('plus', 18), 'Anotar gasto'),
    catCard,
    h('section', null,
      h('h2', null, 'Por dia'),
      expenses.length ? dayBlocks : empty('Nenhum gasto anotado ainda.')),
    h('section', { class: 'card' },
      h('div', { class: 'row between' },
        h('div', { class: 'grow' }, h('p', { class: 'eyebrow' }, 'Câmbio'), h('p', { class: 'num-wrap small' }, ratesLine(rates))),
        h('a', { class: 'btn small', href: '#/gastos/cambio' }, 'Editar')),
      h('button', { type: 'button', class: 'btn block', id: 'gastos-csv', disabled: !expenses.length, onclick: exportCsv }, 'Exportar CSV')));

  return { title: 'Gastos', node };
}

// ---------- formulário ----------

function stopForDate(meta, date) {
  const stop = (meta.stops || []).find((s) => s && time.isYmd(s.from) && time.isYmd(s.to) && s.from <= date && date <= s.to);
  return stop ? stop.id : null;
}

function formView(ctx, slug) {
  const { store, meta, state: st } = ctx;
  const { categories, rates } = context(ctx);
  const id = slug ? `exp/${slug}` : null;
  const existing = id ? store.get(id) : null;
  if (id && !existing && (!st.init || st.gone)) return { title: 'Gastos', back: '#/gastos', node: empty('Gasto não encontrado.') };
  const catOpts = categoryOptions(categories);

  if (!st.init) {
    st.init = true;
    const tc = time.tripContext(meta, store.list('day/'), ctx.now);
    st.amount = existing ? money.toInputAmount(existing.amountMinor) : '';
    st.currency = (existing && existing.currency) || prefs.get('currency') || 'NOK';
    if (!money.CURRENCIES.includes(st.currency)) st.currency = 'NOK';
    st.category = (existing && existing.category) || catOpts[0].value;
    st.paidBy = (existing && existing.paidBy) || ctx.me || (ctx.travelers[0] && ctx.travelers[0].id);
    st.note = (existing && existing.note) || '';
    st.date = (existing && existing.date) || tc.today;
    st.error = null;
    st.confirmDelete = false;
  }

  // Câmbio do gasto: ao editar sem trocar a moeda, mantém o que foi gravado no dia.
  const rateNow = () => {
    if (existing && existing.currency === st.currency && Number(existing.rateToBRL) > 0) return Number(existing.rateToBRL);
    return money.rateFor(st.currency, rates);
  };
  const hintText = () => {
    const minor = money.parseAmount(st.amount);
    const rate = rateNow();
    if (st.currency === 'BRL') return 'Em reais, sem conversão.';
    if (!rate) return `Sem câmbio para ${st.currency}. Defina em Gastos, Câmbio.`;
    if (minor == null || minor === 0) return `Câmbio: 1 ${st.currency} = R$ ${money.fmtRate(rate)}`;
    return `≈ ${money.fmtBRL(money.toBRLMinor(minor, rate))} (1 ${st.currency} = R$ ${money.fmtRate(rate)})`;
  };
  const hint = h('p', { class: 'hint num-wrap', id: 'exp-hint', 'aria-live': 'polite' }, hintText());
  const refresh = () => { hint.textContent = hintText(); };

  const save = async (e) => {
    e.preventDefault();
    const amountMinor = money.parseAmount(st.amount);
    const rate = rateNow();
    if (amountMinor == null || amountMinor <= 0) st.error = 'Digite um valor maior que zero, como 250 ou 89,90.';
    else if (!time.isYmd(st.date)) st.error = 'Escolha a data do gasto.';
    else if (!rate) st.error = `Falta o câmbio de ${st.currency}. Defina em Gastos, Câmbio.`;
    else st.error = null;
    if (st.error) { ctx.rerender(); return; }
    const body = {
      amountMinor, currency: st.currency, rateToBRL: rate,
      category: st.category, paidBy: st.paidBy, date: st.date,
      ...ctx.stamp(),
    };
    const note = String(st.note || '').trim();
    if (note) body.note = note;
    const stopId = stopForDate(meta, st.date);
    if (stopId) body.stopId = stopId;
    try {
      await store.put(id || `exp/${store.newId()}`, body);
      prefs.set('currency', st.currency);
      toast(existing ? 'Gasto atualizado' : 'Gasto anotado');
      ctx.navigate('#/gastos');
    } catch (err) {
      console.error(err);
      st.error = 'Não deu para gravar. Tente de novo.';
      ctx.rerender();
    }
  };

  const remove = async () => {
    try {
      st.gone = true;
      await store.remove(id);
      toast('Gasto apagado');
      ctx.navigate('#/gastos');
    } catch (err) {
      console.error(err);
      st.gone = false;
      st.error = 'Não deu para apagar. Tente de novo.';
      ctx.rerender();
    }
  };

  const node = h('form', { class: 'form', novalidate: true, onsubmit: save },
    h('div', { class: 'two-col' },
      field(st, 'amount', { label: 'Valor', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', enterkeyhint: 'next', oninput: refresh }),
      field(st, 'currency', { label: 'Moeda', kind: 'select', options: money.CURRENCIES.map((c) => ({ value: c, label: c })), oninput: refresh, 'aria-describedby': 'exp-hint' })),
    hint,
    field(st, 'category', { label: 'Categoria', kind: 'select', options: catOpts }),
    segmented(st, 'paidBy', { label: 'Quem pagou', options: ctx.travelers.map((t) => ({ value: t.id, label: t.name })) }),
    field(st, 'note', { label: 'Nota (opcional)', autocomplete: 'off', maxlength: 140, placeholder: 'Ex.: jantar, táxi, mercado' }),
    field(st, 'date', { label: 'Data', kind: 'date' }),
    st.error ? h('p', { class: 'error', role: 'alert' }, st.error) : null,
    h('button', { type: 'submit', class: 'btn primary block', id: 'exp-save' }, existing ? 'Salvar' : 'Anotar gasto'),
    existing
      ? (st.confirmDelete
        ? h('div', { class: 'card alert' },
          h('p', null, 'Apagar este gasto? Não dá para desfazer.'),
          h('div', { class: 'btn-row' },
            h('button', { type: 'button', class: 'btn danger solid', id: 'exp-del-yes', onclick: remove }, 'Sim, apagar'),
            h('button', { type: 'button', class: 'btn', id: 'exp-del-no', onclick: () => { st.confirmDelete = false; ctx.rerender(); } }, 'Cancelar')))
        : h('button', { type: 'button', class: 'btn danger block', id: 'exp-del', onclick: () => { st.confirmDelete = true; ctx.rerender(); } }, 'Apagar gasto'))
      : null,
    existing && (existing.by || existing.at)
      ? h('p', { class: 'muted small center' },
        'Anotado', existing.by ? ` por ${ctx.nameOf(existing.by)}` : '',
        existing.at ? ` em ${time.fmtInstant(existing.at)}` : '')
      : null);

  return { title: existing ? 'Editar gasto' : 'Novo gasto', back: '#/gastos', node };
}

// ---------- câmbio ----------

function ratesView(ctx) {
  const { store, meta, state: st } = ctx;
  const { rates } = context(ctx);
  const saved = store.get('set/rates');
  if (!st.init) {
    st.init = true;
    st.EUR = rates.EUR ? money.fmtRate(rates.EUR) : '';
    st.NOK = rates.NOK ? money.fmtRate(rates.NOK) : '';
    st.error = null;
  }
  const save = async (e) => {
    e.preventDefault();
    const EUR = money.parseRate(st.EUR);
    const NOK = money.parseRate(st.NOK);
    if (!EUR || !NOK) {
      st.error = 'Preencha os dois valores com números, como 6,25 e 0,56.';
      ctx.rerender();
      return;
    }
    try {
      await store.put('set/rates', { EUR, NOK, ...ctx.stamp() });
      toast('Câmbio atualizado');
      ctx.navigate('#/gastos');
    } catch (err) {
      console.error(err);
      st.error = 'Não deu para gravar. Tente de novo.';
      ctx.rerender();
    }
  };
  const base = meta.rates || {};
  const node = h('form', { class: 'form', novalidate: true, onsubmit: save },
    h('p', { class: 'muted' }, 'Vale para os próximos gastos. Os já anotados mantêm o câmbio com que foram lançados.'),
    field(st, 'EUR', { label: '1 euro em reais', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00' }),
    field(st, 'NOK', { label: '1 coroa norueguesa em reais', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00' }),
    st.error ? h('p', { class: 'error', role: 'alert' }, st.error) : null,
    h('button', { type: 'submit', class: 'btn primary block', id: 'rates-save' }, 'Salvar câmbio'),
    saved && (saved.by || saved.at)
      ? h('p', { class: 'muted small center' },
        'Última alteração', saved.by ? ` por ${ctx.nameOf(saved.by)}` : '', saved.at ? ` em ${time.fmtInstant(saved.at)}` : '')
      : null,
    (Number(base.EUR) > 0 || Number(base.NOK) > 0)
      ? h('p', { class: 'muted small center' },
        'Câmbio do roteiro: ',
        [Number(base.EUR) > 0 ? `€ 1 = R$ ${money.fmtRate(base.EUR)}` : null, Number(base.NOK) > 0 ? `NOK 1 = R$ ${money.fmtRate(base.NOK)}` : null].filter(Boolean).join(' · '))
      : null);
  return { title: 'Câmbio', back: '#/gastos', node };
}

export default function gastosView(ctx) {
  const [first] = ctx.params;
  if (first === 'novo') return formView(ctx, null);
  if (first === 'cambio') return ratesView(ctx);
  if (first) return formView(ctx, first);
  return listView(ctx);
}
