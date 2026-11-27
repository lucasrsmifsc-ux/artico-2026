// Testes de app/js/time.js e app/js/money.js (sem DOM). Rodar: node --test test/ui-time-money.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as time from '../app/js/time.js';
import * as money from '../app/js/money.js';

const OSLO = 'Europe/Oslo';
const HEL = 'Europe/Helsinki';
const SP = 'America/Sao_Paulo';
const T = (local, tz) => ({ local, tz, utc: new Date(time.zonedToUtcMs(local, tz)).toISOString().replace('.000Z', 'Z') });

test('now() obedece ao relógio fixo e volta ao real', () => {
  time.setNow('2026-12-14T09:00:00Z');
  assert.equal(time.now().toISOString(), '2026-12-14T09:00:00.000Z');
  assert.equal(time.isClockFixed(), true);
  time.setNow(null);
  assert.ok(Math.abs(time.now().getTime() - Date.now()) < 2000);
});

test('fusos: hora local, data local e diferença', () => {
  const at = new Date('2026-12-14T09:00:00Z');
  assert.equal(time.timeIn(OSLO, at), '10:00');
  assert.equal(time.timeIn(HEL, at), '11:00');
  assert.equal(time.timeIn(SP, at), '06:00');
  assert.equal(time.todayIn(SP, new Date('2026-12-14T01:30:00Z')), '2026-12-13');
  assert.equal(time.todayIn(HEL, new Date('2026-12-14T22:30:00Z')), '2026-12-15');
  assert.equal(time.tzOffsetMin(OSLO, at), 60);
  assert.equal(time.tzDiffLabel(SP, OSLO, at), '-4 h');
  assert.equal(time.tzDiffLabel(HEL, OSLO, at), '+1 h');
  assert.equal(time.tzDiffLabel(OSLO, OSLO, at), 'mesma hora');
  assert.equal(time.timeIn('Fuso/Inexistente', at), '09:00'); // cai em UTC
});

test('zonedToUtcMs: inverno, verão e virada de horário', () => {
  assert.equal(new Date(time.zonedToUtcMs('2026-12-14T08:30', OSLO)).toISOString(), '2026-12-14T07:30:00.000Z');
  assert.equal(new Date(time.zonedToUtcMs('2026-07-01T08:30', OSLO)).toISOString(), '2026-07-01T06:30:00.000Z');
  assert.equal(new Date(time.zonedToUtcMs('2026-12-15T14:30', HEL)).toISOString(), '2026-12-15T12:30:00.000Z');
  assert.equal(new Date(time.zonedToUtcMs('2026-03-29T03:30', OSLO)).toISOString(), '2026-03-29T01:30:00.000Z');
  assert.ok(Number.isNaN(time.zonedToUtcMs('ontem', OSLO)));
});

test('datas em pt-BR', () => {
  assert.equal(time.fmtDate('2026-12-14'), 'seg, 14 dez');
  assert.equal(time.fmtDate('2026-12-14', { year: true }), 'seg, 14 dez 2026');
  assert.equal(time.fmtDateLong('2026-12-19'), 'sábado, 19 de dezembro');
  assert.equal(time.fmtDayMonth('2026-12-05'), '5 dez');
  assert.equal(time.fmtDateRange('2026-12-13', '2026-12-16'), '13 a 16 dez');
  assert.equal(time.fmtDateRange('2026-11-28', '2026-12-02'), '28 nov a 2 dez');
  assert.equal(time.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(time.diffDays('2026-11-27', '2026-12-13'), 16);
  assert.equal(time.fmtDate('lixo'), '');
  assert.equal(time.isYmd('2026-12-14'), true);
  assert.equal(time.isYmd('14/12/2026'), false);
});

test('horários T: exibe local, ordena por utc', () => {
  const a = T('2026-12-14T08:30', OSLO);
  assert.equal(a.utc, '2026-12-14T07:30:00Z');
  assert.equal(time.fmtTTime(a), '08:30');
  assert.equal(time.fmtT(a), 'seg, 14 dez · 08:30');
  assert.equal(time.tMs(a), Date.parse('2026-12-14T07:30:00Z'));
  assert.equal(time.tMs({ local: '2026-12-14T08:30', tz: OSLO }), Date.parse('2026-12-14T07:30:00Z'));
  assert.ok(Number.isNaN(time.tMs(null)));
  assert.equal(time.fmtTTime({ tz: HEL, utc: '2026-12-14T07:30:00Z' }), '09:30');
  assert.equal(time.fmtTRange(a, T('2026-12-14T12:30', OSLO)), 'seg, 14 dez · 08:30 a 12:30');
  assert.equal(time.fmtTRange(T('2026-12-13T15:00', OSLO), T('2026-12-15T11:00', OSLO)), 'dom, 13 dez · 15:00 até ter, 15 dez · 11:00');
  assert.equal(time.fmtTRange(a, undefined), 'seg, 14 dez · 08:30');
  assert.equal(time.fmtT(undefined), '');
});

test('contagens', () => {
  assert.equal(time.countdown(20 * 1000), 'agora');
  assert.equal(time.countdown(25 * 60000), 'em 25 min');
  assert.equal(time.countdown(80 * 60000), 'em 1 h 20 min');
  assert.equal(time.countdown(3 * 3600000), 'em 3 h');
  assert.equal(time.countdown(26 * 3600000), 'em 1 dia');
  assert.equal(time.countdown(3 * 86400000 + 5), 'em 3 dias');
  assert.equal(time.elapsed(5 * 60000), 'há 5 min');
  assert.equal(time.elapsed(2 * 3600000), 'há 2 h');
  assert.equal(time.elapsed(10 * 1000), 'agora há pouco');
});

test('prazos', () => {
  assert.deepEqual(time.deadlineInfo('2026-11-20', '2026-11-27'), { days: -7, overdue: true, soon: false, label: 'venceu há 7 dias' });
  assert.equal(time.deadlineInfo('2026-11-26', '2026-11-27').label, 'venceu ontem');
  assert.equal(time.deadlineInfo('2026-11-27', '2026-11-27').label, 'vence hoje');
  assert.equal(time.deadlineInfo('2026-11-28', '2026-11-27').label, 'vence amanhã');
  const later = time.deadlineInfo('2026-12-05', '2026-11-27');
  assert.equal(later.label, 'vence em 8 dias');
  assert.equal(later.overdue, false);
  assert.equal(time.deadlineInfo(undefined, '2026-11-27'), null);
});

const META = {
  start: '2026-12-13', end: '2026-12-16', homeTz: SP,
  stops: [
    { id: 'vila', name: 'Vila Exemplo', tz: OSLO, from: '2026-12-13', to: '2026-12-15' },
    { id: 'porto', name: 'Porto Fictício', tz: HEL, from: '2026-12-15', to: '2026-12-16' },
  ],
};
const DAYS = [
  { date: '2026-12-14', stopId: 'vila', items: [
    { id: 'cafe', start: T('2026-12-14T07:30', OSLO), title: 'Café' },
    { id: 'barco', start: T('2026-12-14T09:30', OSLO), end: T('2026-12-14T12:30', OSLO), title: 'Barco' },
    { id: 'almoco', start: T('2026-12-14T13:00', OSLO), title: 'Almoço' },
    { id: 'solto', title: 'Sem horário' },
  ] },
  { date: '2026-12-15', stopId: 'porto', items: [
    { id: 'onibus', start: T('2026-12-15T08:00', OSLO), end: T('2026-12-15T14:30', HEL), title: 'Ônibus' },
  ] },
];

test('fase da viagem e parada atual', () => {
  const before = time.tripContext(META, DAYS, new Date('2026-11-27T15:00:00Z'));
  assert.equal(before.phase, 'before');
  assert.equal(before.daysToStart, 16);
  assert.equal(before.stop, null);
  assert.equal(before.totalDays, 4);

  const during = time.tripContext(META, DAYS, new Date('2026-12-14T09:00:00Z'));
  assert.equal(during.phase, 'during');
  assert.equal(during.stop.id, 'vila');
  assert.equal(during.tz, OSLO);
  assert.equal(during.today, '2026-12-14');
  assert.equal(during.dayNumber, 2);

  // dia de deslocamento: duas paradas valem; ganha a do documento do dia
  const move = time.tripContext(META, DAYS, new Date('2026-12-15T09:00:00Z'));
  assert.equal(move.stop.id, 'porto');
  assert.equal(time.tripContext(META, [], new Date('2026-12-15T09:00:00Z')).stop.id, 'porto');

  // madrugada do primeiro dia: já é dia 13 em Oslo, ainda dia 12 em São Paulo
  assert.equal(time.tripContext(META, DAYS, new Date('2026-12-12T23:30:00Z')).phase, 'during');

  const after = time.tripContext(META, DAYS, new Date('2026-12-18T12:00:00Z'));
  assert.equal(after.phase, 'after');
  assert.equal(time.tripContext({}, [], new Date('2026-12-18T12:00:00Z')).phase, 'before');
  assert.equal(time.tripContext(null, null, new Date()).stop, null);
});

test('agora e a seguir', () => {
  const at = new Date('2026-12-14T09:00:00Z'); // 10:00 em Oslo
  const nn = time.nowAndNext(DAYS, at);
  assert.deepEqual(nn.current.map((i) => i.id), ['barco']);
  assert.deepEqual(nn.next.map((i) => i.id), ['almoco']);
  assert.equal(nn.nextInMs, 3 * 3600000);

  // item sem fim vale até o próximo do mesmo dia
  const early = time.nowAndNext(DAYS, new Date('2026-12-14T07:00:00Z')); // 08:00
  assert.deepEqual(early.current.map((i) => i.id), ['cafe']);
  assert.equal(early.current[0].openEnded, true);
  assert.deepEqual(early.next.map((i) => i.id), ['barco']);

  // último do dia sem fim: 2 h
  assert.deepEqual(time.nowAndNext(DAYS, new Date('2026-12-14T13:30:00Z')).current.map((i) => i.id), ['almoco']);
  assert.deepEqual(time.nowAndNext(DAYS, new Date('2026-12-14T14:30:00Z')).current, []);
  assert.deepEqual(time.nowAndNext(DAYS, new Date('2026-12-14T14:30:00Z')).next.map((i) => i.id), ['onibus']);

  const end = time.nowAndNext(DAYS, new Date('2026-12-16T00:00:00Z'));
  assert.deepEqual(end.current, []);
  assert.deepEqual(end.next, []);
  assert.equal(end.nextInMs, null);
  assert.deepEqual(time.nowAndNext([], at), { current: [], next: [], nextInMs: null });
  assert.equal(time.scheduleItems(DAYS).length, 4);
});

test('dinheiro: leitura do que foi digitado', () => {
  assert.equal(money.parseAmount('1.234,56'), 123456);
  assert.equal(money.parseAmount('1234.56'), 123456);
  assert.equal(money.parseAmount('1,234.56'), 123456);
  assert.equal(money.parseAmount('1234,5'), 123450);
  assert.equal(money.parseAmount('2 200'), 220000);
  assert.equal(money.parseAmount('1.234'), 123400);
  assert.equal(money.parseAmount('12.5'), 1250);
  assert.equal(money.parseAmount('R$ 10'), 1000);
  assert.equal(money.parseAmount('0,07'), 7);
  assert.equal(money.parseAmount('89,90'), 8990);
  assert.equal(money.parseAmount(''), null);
  assert.equal(money.parseAmount('abc'), null);
  assert.equal(money.parseAmount('-5'), null);
  assert.equal(money.parseRate('0,56'), 0.56);
  assert.equal(money.parseRate('6.25'), 6.25);
  assert.equal(money.parseRate('0'), null);
  assert.equal(money.parseRate('x'), null);
});

test('dinheiro: formatação', () => {
  assert.equal(money.fmtMoney(123456, 'BRL'), 'R$ 1.234,56');
  assert.equal(money.fmtMoney(220000, 'NOK'), 'NOK 2.200');
  assert.equal(money.fmtMoney(220050, 'NOK'), 'NOK 2.200,50');
  assert.equal(money.fmtMoney(14700, 'EUR'), '€ 147,00');
  assert.equal(money.fmtMoney(0, 'BRL'), 'R$ 0,00');
  assert.equal(money.fmtMoney(-1050, 'BRL'), '-R$ 10,50');
  assert.equal(money.fmtBRL(12000000), 'R$ 120.000,00');
  assert.equal(money.fmtRate(0.56), '0,56');
  assert.equal(money.fmtRate(6.2), '6,20');
  assert.equal(money.fmtRate(0.5512), '0,5512');
  assert.equal(money.fmtRate(6), '6,00');
  assert.equal(money.toInputAmount(123450), '1234,50');
  assert.equal(money.brlToMinor(20000), 2000000);
});

test('dinheiro: câmbio e resumo', () => {
  const meta = { rates: { EUR: 6.2, NOK: 0.55 } };
  assert.deepEqual(money.ratesOf(meta, null), { BRL: 1, EUR: 6.2, NOK: 0.55 });
  assert.deepEqual(money.ratesOf(meta, { EUR: 6.25, NOK: 0.56 }), { BRL: 1, EUR: 6.25, NOK: 0.56 });
  assert.deepEqual(money.ratesOf(meta, { EUR: 6.25 }), { BRL: 1, EUR: 6.25, NOK: 0.55 });
  assert.deepEqual(money.ratesOf(null, null), { BRL: 1, EUR: null, NOK: null });
  const rates = money.ratesOf(meta, { EUR: 6.25, NOK: 0.56 });
  assert.equal(money.rateFor('BRL', rates), 1);
  assert.equal(money.rateFor('NOK', rates), 0.56);
  assert.equal(money.toBRLMinor(220000, 0.56), 123200);
  assert.equal(money.expenseBRLMinor({ amountMinor: 2500, currency: 'EUR', rateToBRL: 6 }, rates), 15000); // câmbio gravado vence
  assert.equal(money.expenseBRLMinor({ amountMinor: 2500, currency: 'EUR' }, rates), 15625);

  const exps = [
    { id: 'exp/a', amountMinor: 48000, currency: 'BRL', rateToBRL: 1, category: 'x', paidBy: 'lucas', date: '2026-11-20', at: '2026-11-20T15:00:00.000Z' },
    { id: 'exp/b', amountMinor: 64000, currency: 'NOK', rateToBRL: 0.56, category: 'comida', paidBy: 'lucas', date: '2026-12-13', at: '2026-12-13T19:40:00.000Z' },
    { id: 'exp/c', amountMinor: 2500, currency: 'EUR', rateToBRL: 6.25, category: 'transporte', paidBy: 'amanda', date: '2026-12-13', at: '2026-12-13T10:50:00.000Z' },
  ];
  const sum = money.summarize(exps, { rates, categories: [{ id: 'comida', label: 'Comida', estimateBRL: 1500 }, { id: 'transporte', label: 'Transporte', estimateBRL: 1000 }] });
  assert.equal(sum.totalMinor, 48000 + 35840 + 15625);
  assert.deepEqual(sum.byCategory.map((c) => [c.id, c.spentMinor, c.estimateMinor]), [['comida', 35840, 150000], ['transporte', 15625, 100000], ['outros', 48000, 0]]);
  assert.deepEqual(sum.byDay.map((d) => d.date), ['2026-12-13', '2026-11-20']);
  assert.deepEqual(sum.byDay[0].items.map((e) => e.id), ['exp/b', 'exp/c']);
  assert.equal(sum.byDay[0].totalMinor, 51465);
  assert.deepEqual(sum.byPayer, { lucas: 83840, amanda: 15625 });
  assert.equal(money.summarize([], {}).totalMinor, 0);
});

test('dinheiro: CSV', () => {
  const rates = { BRL: 1, EUR: 6.25, NOK: 0.56 };
  const csv = money.buildCsv([
    { amountMinor: 220000, currency: 'NOK', rateToBRL: 0.56, category: 'passeios', note: 'Barco; "baleias"', paidBy: 'amanda', date: '2026-12-14', stopId: 'vila', at: '2' },
    { amountMinor: 48000, currency: 'BRL', rateToBRL: 1, category: 'outros', note: '=SOMA(A1)', paidBy: 'lucas', date: '2026-11-20', at: '1' },
  ], { rates, labels: { categories: { passeios: 'Passeios' }, travelers: { amanda: 'Amanda', lucas: 'Lucas' }, stops: { vila: 'Vila Exemplo' } } });
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'data;categoria;nota;moeda;valor;cambio_para_brl;valor_brl;quem_pagou;parada');
  assert.equal(lines[1], "2026-11-20;outros;'=SOMA(A1);BRL;480,00;1,00;480,00;Lucas;");
  assert.equal(lines[2], '2026-12-14;Passeios;"Barco; ""baleias""";NOK;2200,00;0,56;1232,00;Amanda;Vila Exemplo');
  assert.equal(lines.length, 3);
  assert.ok(csv.endsWith('\r\n'));
});
