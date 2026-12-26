import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Обычный браузерный скрипт: выполняем файл и забираем глобальный Money.
const m = vm.runInThisContext(readFileSync(new URL('../public/js/money.js', import.meta.url), 'utf8') + ';Money');

const rates = { BYN: 1, USD: 3, EUR: 3.2, RUB: 0.04 };
const to = { cur: 'BYN', rates };
const op = (type, amt, date, extra = {}) => ({ id: Math.random(), type, amt, cur: 'BYN', cat: 'Продукты', note: '', date, ...extra });

test('валюты складываются только после пересчёта', () => {
  const ops = [op('inc', 2400, '2026-12-05'), op('inc', 100, '2026-12-12', { cur: 'USD' })];
  assert.equal(m.totals(ops, to).inc, 2700);
  assert.equal(m.totals(ops, { cur: 'USD', rates }).inc, 900);
});

test('взнос в цель уменьшает свободные деньги, но не считается расходом', () => {
  const t = m.totals([op('inc', 1000, '2026-12-01'), op('exp', 300, '2026-12-02'), op('goal', 200, '2026-12-03')], to);
  assert.deepEqual([t.exp, t.left, t.free], [300, 700, 500]);
});

test('удаление взноса возвращает прогресс цели', () => {
  const goal = { id: 'g', amt: 1000, cur: 'USD', base: 50 };
  const ops = [op('goal', 300, '2026-12-03', { goalId: 'g' }), op('goal', -30, '2026-12-04', { goalId: 'g' })];
  assert.equal(m.goalSaved(goal, ops, rates), 140);
  assert.equal(m.goalSaved(goal, [], rates), 50);
});

test('суммы: запятая, пробелы и мусор', () => {
  assert.equal(m.parseAmount('1 200,50'), 1200.5);
  assert.equal(m.parseAmount('.5'), 0.5);
  for (const bad of ['', '0', '-5', 'abc', '1e5', '1,2,3', 'Infinity', '0.001']) assert.equal(m.parseAmount(bad), null, bad);
});

test('даты считаются по местному времени и через границу года', () => {
  assert.equal(m.isoDate(new Date(2026, 11, 26, 0, 30)), '2026-12-26');
  assert.equal(m.shiftMonth('2027-01', -1), '2026-12');
  assert.equal(m.daysInMonth('2028-02'), 29);
  assert.equal(m.shiftDay('2027-01-01', -1), '2026-12-31');
});

test('прогноз опирается на прошлые месяцы', () => {
  const ops = [op('exp', 500, '2026-12-02'), op('exp', 400, '2026-11-02'), op('exp', 100, '2026-11-20'), op('exp', 300, '2026-10-25')];
  assert.deepEqual(m.forecast(ops, '2026-12-10', to), { spent: 500, total: 700, basis: 'history', months: 2 });
});

test('прогноз без истории: темп месяца, а в первые дни честное «нет данных»', () => {
  assert.equal(m.forecast([op('exp', 100, '2026-12-02')], '2026-12-10', to).total, 310);
  assert.equal(m.forecast([op('exp', 100, '2026-12-02')], '2026-12-03', to).total, null);
});

test('лимит считает только свой месяц того же года и свою валюту', () => {
  const ops = [op('exp', 90, '2026-12-02'), op('exp', 500, '2025-12-02'), op('exp', 10, '2026-12-03', { cur: 'USD' })];
  const s = m.budgetState({ amt: 100, cur: 'BYN' }, 'Продукты', ops, '2026-12', rates);
  assert.deepEqual([s.spent, s.level], [120, 'over']);
  assert.equal(m.budgetState({ amt: 120, cur: 'BYN' }, 'Продукты', ops, '2026-12', rates).level, 'near');
});

test('история: поиск, период и сортировка по сумме с учётом валюты', () => {
  const ops = [op('exp', 100, '2026-12-02', { note: 'Рынок' }), op('exp', 50, '2026-12-03', { cur: 'USD' })];
  assert.equal(m.filterOps(ops, { q: 'рынок', rates }).length, 1);
  assert.equal(m.filterOps(ops, { sort: 'amt-d', rates })[0].cur, 'USD');
  assert.equal(m.filterOps(ops, { from: '2026-12-03', rates }).length, 1);
});

test('история: внутри дня новые записи сверху, старые сначала тоже по порядку', () => {
  const ops = [op('exp', 1, '2026-12-02'), op('exp', 2, '2026-12-03'), op('exp', 3, '2026-12-02'), op('exp', 4, '2026-12-03')];
  assert.deepEqual(m.filterOps(ops, { sort: 'date-d', rates }).map(o => o.amt), [4, 2, 3, 1]);
  assert.deepEqual(m.filterOps(ops, { sort: 'date-a', rates }).map(o => o.amt), [1, 3, 2, 4]);
});

test('накопительная линия не убывает и сходится с итогом', () => {
  assert.deepEqual(m.cumulative([op('exp', 5, '2026-12-01'), op('exp', 7, '2026-12-03')], '2026-12', 4, to), [5, 5, 12, 12]);
});

test('перенос старых данных', () => {
  let n = 0;
  const s = m.migrate({
    cur: 'USD', bud: { Продукты: 300 }, goal: [{ name: 'Ноутбук', amt: 1000, sv: 250, dl: '' }], cats: [{ v: 'Кот', ic: '🐈' }],
    inc: [{ amt: 900, cur: 'BYN', src: 'Зарплата', date: '2026-07-01' }],
    exp: [{ amt: 200, cat: 'Цели', date: '2026-07-02', note: 'Взнос на цель: Ноутбук' }, { amt: NaN, cat: 'Другое', date: '2026-07-02' }],
  }, () => 'i' + n++);
  assert.equal(s.ops.length, 2);
  assert.equal(s.ops[1].type, 'goal');
  assert.equal(s.ops[1].cur, 'USD');
  assert.equal(m.goalSaved(s.goals[0], s.ops, rates), 250);
  assert.deepEqual(s.budgets, { Продукты: { amt: 300, cur: 'USD' } });
});

test('история: сумму находят запятая, точка и пробел между тысячами', () => {
  const ops = [op('exp', 59.99, '2026-12-02'), op('exp', 1000, '2026-12-03'), op('exp', 40, '2026-12-04')];
  for (const q of ['59,99', '59.99', '1 000', '1000,00']) assert.equal(m.filterOps(ops, { q, rates }).length, 1, q);
});
