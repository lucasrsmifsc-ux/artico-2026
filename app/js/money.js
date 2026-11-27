// Dinheiro: unidades menores (centavos), câmbio para BRL, formatação pt-BR e CSV.
// Sem acesso ao DOM: roda em Node para testes.

export const CURRENCIES = ['NOK', 'EUR', 'BRL'];
const SYMBOL = { BRL: 'R$', EUR: '€', NOK: 'NOK' };
export const OTHER_CATEGORY = { id: 'outros', label: 'Outros' };

// ---------- entrada ----------

/**
 * Texto digitado -> centavos (inteiro) ou null.
 * Aceita "1.234,56", "1234.56", "1234,5", "2 200", "1.234" (milhar) e "R$ 10".
 */
export function parseAmount(text) {
  if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? Math.round(text * 100) : null;
  let s = String(text ?? '').replace(/[\s ]/g, '').replace(/^(R\$|NOK|EUR|BRL|€|kr)/i, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let cut = -1; // posição do separador decimal
  if (lastComma >= 0 && lastDot >= 0) {
    cut = Math.max(lastComma, lastDot);
  } else if (lastComma >= 0) {
    if (s.indexOf(',') === lastComma) cut = lastComma;
  } else if (lastDot >= 0) {
    const after = s.length - lastDot - 1;
    if (s.indexOf('.') === lastDot && after !== 3) cut = lastDot;
  }
  const intPart = (cut >= 0 ? s.slice(0, cut) : s).replace(/[.,]/g, '');
  const frac = cut >= 0 ? s.slice(cut + 1) : '';
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac)) return null;
  const minor = Number(intPart || '0') * 100 + Math.round(Number(`0.${frac || '0'}`) * 100);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Câmbio digitado ("0,56", "6.25") -> número positivo ou null. */
export function parseRate(text) {
  if (typeof text === 'number') return Number.isFinite(text) && text > 0 ? text : null;
  const s = String(text ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ---------- formatação ----------

function group(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Centavos -> "1.234,56". Com { trimZero: true }, "2.200" quando não há centavos. */
export function fmtAmount(minor, opts = {}) {
  const n = Math.round(Number(minor) || 0);
  const abs = Math.abs(n);
  const int = group(String(Math.floor(abs / 100)));
  const cents = abs % 100;
  const body = opts.trimZero && cents === 0 ? int : `${int},${String(cents).padStart(2, '0')}`;
  return n < 0 ? `-${body}` : body;
}

/** "R$ 1.234,56", "NOK 2.200", "NOK 2.200,50", "€ 147,00". */
export function fmtMoney(minor, currency) {
  const cur = String(currency || 'BRL').toUpperCase();
  const symbol = SYMBOL[cur] || cur;
  const n = Math.round(Number(minor) || 0);
  const body = fmtAmount(Math.abs(n), { trimZero: cur === 'NOK' });
  return `${n < 0 ? '-' : ''}${symbol} ${body}`;
}

export function fmtBRL(minor) { return fmtMoney(minor, 'BRL'); }

/** Valor em reais (unidade maior, como em budget.ceilingBRL) -> centavos. */
export function brlToMinor(reais) {
  const n = Number(reais);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Câmbio: "0,56", "6,25", "0,5512". */
export function fmtRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n)) return '';
  let s = n.toFixed(4).replace(/0+$/, '');
  if (s.endsWith('.')) s += '00';
  else if (/\.\d$/.test(s)) s += '0';
  return s.replace('.', ',');
}

/** Centavos -> texto para campo de formulário: "1234,56". */
export function toInputAmount(minor) {
  const n = Math.round(Number(minor) || 0);
  return `${Math.floor(n / 100)},${String(n % 100).padStart(2, '0')}`;
}

// ---------- câmbio ----------

/** Câmbio em vigor: `set/rates` sobrepõe `meta.rates`. -> { BRL: 1, EUR, NOK } (ausente = null). */
export function ratesOf(meta, setRates) {
  const base = (meta && meta.rates) || {};
  const over = setRates || {};
  const pick = (k) => {
    const a = Number(over[k]);
    if (Number.isFinite(a) && a > 0) return a;
    const b = Number(base[k]);
    return Number.isFinite(b) && b > 0 ? b : null;
  };
  return { BRL: 1, EUR: pick('EUR'), NOK: pick('NOK') };
}

export function rateFor(currency, rates) {
  if (currency === 'BRL') return 1;
  const r = rates && rates[currency];
  return Number.isFinite(r) && r > 0 ? r : null;
}

export function toBRLMinor(amountMinor, rate) {
  const n = Number(amountMinor) * Number(rate);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** Gasto em centavos de BRL: usa o câmbio gravado no gasto; sem ele, o câmbio em vigor. */
export function expenseBRLMinor(exp, rates) {
  if (!exp) return 0;
  const own = Number(exp.rateToBRL);
  const rate = Number.isFinite(own) && own > 0 ? own : rateFor(exp.currency, rates);
  return rate ? toBRLMinor(exp.amountMinor, rate) : 0;
}

// ---------- resumo ----------

/**
 * -> { totalMinor, byCategory: [{id,label,estimateMinor,spentMinor}], byDay: [{date,totalMinor,items}], byPayer: {id: minor} }
 * `categories` vem de meta.budget.categories (estimateBRL em reais). Categoria desconhecida cai em "Outros".
 * Dias em ordem decrescente; dentro do dia, o mais recente primeiro.
 */
export function summarize(expenses, { categories = [], rates } = {}) {
  const cats = categories.map((c) => ({ id: c.id, label: c.label || c.id, estimateMinor: brlToMinor(c.estimateBRL), spentMinor: 0 }));
  const byId = new Map(cats.map((c) => [c.id, c]));
  const days = new Map();
  const byPayer = {};
  let totalMinor = 0;
  let other = null;
  for (const exp of expenses || []) {
    if (!exp) continue;
    const brl = expenseBRLMinor(exp, rates);
    totalMinor += brl;
    let cat = byId.get(exp.category);
    if (!cat) {
      if (!other) {
        other = byId.get(OTHER_CATEGORY.id) || { ...OTHER_CATEGORY, estimateMinor: 0, spentMinor: 0 };
        if (!byId.has(other.id)) { cats.push(other); byId.set(other.id, other); }
      }
      cat = other;
    }
    cat.spentMinor += brl;
    if (exp.paidBy) byPayer[exp.paidBy] = (byPayer[exp.paidBy] || 0) + brl;
    const date = exp.date || '';
    if (!days.has(date)) days.set(date, { date, totalMinor: 0, items: [] });
    const day = days.get(date);
    day.totalMinor += brl;
    day.items.push({ ...exp, brlMinor: brl });
  }
  const byDay = [...days.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const d of byDay) d.items.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
  return { totalMinor, byCategory: cats, byDay, byPayer };
}

// ---------- CSV ----------

function csvText(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmula ao abrir na planilha
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV com ";" e vírgula decimal (abre direto em planilhas em pt-BR). Linhas em ordem de data.
 * labels: { categories: {id: label}, travelers: {id: nome}, stops: {id: nome} }
 */
export function buildCsv(expenses, { rates, labels = {} } = {}) {
  const head = ['data', 'categoria', 'nota', 'moeda', 'valor', 'cambio_para_brl', 'valor_brl', 'quem_pagou', 'parada'];
  const rows = [head.join(';')];
  const sorted = (expenses || []).filter(Boolean).slice().sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) || String(a.at ?? '').localeCompare(String(b.at ?? '')));
  for (const e of sorted) {
    const own = Number(e.rateToBRL);
    const rate = Number.isFinite(own) && own > 0 ? own : rateFor(e.currency, rates);
    rows.push([
      csvText(e.date),
      csvText((labels.categories && labels.categories[e.category]) || e.category),
      csvText(e.note),
      csvText(e.currency),
      fmtAmount(e.amountMinor).replace(/\./g, ''),
      rate ? fmtRate(rate) : '',
      fmtAmount(expenseBRLMinor(e, rates)).replace(/\./g, ''),
      csvText((labels.travelers && labels.travelers[e.paidBy]) || e.paidBy),
      csvText((labels.stops && labels.stops[e.stopId]) || e.stopId),
    ].join(';'));
  }
  return rows.join('\r\n') + '\r\n';
}
