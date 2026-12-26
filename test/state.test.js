import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = ['money', 'state'].map(f => readFileSync(new URL(`../public/js/${f}.js`, import.meta.url), 'utf8')).join('\n');

/** state.js в отдельном мире с поддельными адресом, датой и хранилищем. */
function boot({ search = '', now = '2026-12-26T12:00:00', saved = {} } = {}) {
  const box = { ...saved };
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } }
  const ctx = {
    Date: FakeDate, URLSearchParams, location: { search }, document: { documentElement: { dataset: {} } },
    matchMedia: () => ({ matches: true }), localStorage: { getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; } },
  };
  ctx.window = ctx;
  const api = vm.runInNewContext(code + ';({ S, Money, Store, forecastInfo, fmt, esc, catMeta, to, todayISO })', ctx);
  return { ...api, box };
}
const plain = x => JSON.parse(JSON.stringify(x));

test('чистый старт: пусто и нужно выбрать валюту', () => {
  const { S } = boot();
  assert.deepEqual([S.fresh, S.demo, S.data.ops.length], [true, false, 0]);
});

test('пример не читает и не перезаписывает личные данные', () => {
  const mine = JSON.stringify({ cur: 'USD', ops: [], goals: [], budgets: {}, cats: [] });
  const { S, Store, box } = boot({ search: '?demo', saved: { 'fincompass.data': mine } });
  assert.ok(S.demo && S.data.ops.length > 100);
  assert.equal(Store.save(), true);
  assert.equal(box['fincompass.data'], mine);
});

test('пример не пустой в любой день и без записей из будущего', () => {
  for (const day of ['2027-01-01', '2027-03-02', '2026-12-26', '2028-02-29']) {
    const { S, Money, to } = boot({ search: '?demo', now: day + 'T00:30:00' });
    const now = Money.totals(Money.inMonth(S.data.ops, day.slice(0, 7)), to());
    assert.ok(now.inc > 0 && now.exp > 0 && now.inc > now.exp, day);
    assert.ok(S.data.ops.every(o => o.date <= day), day);
    assert.ok(Money.totals(S.data.ops, to()).free > 0, day);
  }
});

test('данные первой версии переносятся, исходник не трогаем', () => {
  const fb3 = JSON.stringify({ cur: 'BYN', inc: [{ amt: 500, src: 'Зарплата', date: '2026-07-10' }], exp: [] });
  const { S, box } = boot({ saved: { fb3 } });
  assert.deepEqual([S.fresh, S.data.ops.length, box.fb3], [false, 1, fb3]);
});

test('прогноз считает процент к прошлому месяцу, а не показывает +3,5%', () => {
  const op = (amt, date) => ({ id: date, type: 'exp', amt, cur: 'BYN', cat: 'Другое', note: '', date });
  const data = JSON.stringify({ cur: 'BYN', ops: [op(100, '2026-11-02'), op(100, '2026-11-28'), op(50, '2026-12-02')], goals: [], budgets: {}, cats: [] });
  const f = plain(boot({ saved: { 'fincompass.data': data } }).forecastInfo());
  assert.deepEqual([f.value, f.trend, f.note], [150, -1, '−25% к прошлому месяцу']);
  assert.equal(boot().forecastInfo().value, null);
});

test('экранирование и формат', () => {
  const { esc, fmt } = boot();
  assert.equal(esc('<b "x">'), '&lt;b &quot;x&quot;&gt;');
  assert.equal(fmt(-1170, 'BYN').replace(/\s/g, ' '), '−1 170,00 \ue901');
});

test('операция будущим числом не попадает в «уже потрачено»', () => {
  const ops = [{ id: '1', type: 'exp', amt: 100, cur: 'BYN', cat: 'Продукты', date: '2026-12-10' }, { id: '2', type: 'exp', amt: 500, cur: 'BYN', cat: 'Продукты', date: '2026-12-30' }];
  const { forecastInfo } = boot({ saved: { 'fincompass.data': JSON.stringify({ cur: 'BYN', ops, goals: [], budgets: {}, cats: [] }) } });
  assert.equal(forecastInfo().spent, 100);
});
