// Чистая логика: без DOM и localStorage, поэтому её целиком проверяют тесты.
//
// Операция: { id, type, amt, cur, cat, date: 'YYYY-MM-DD', note, goalId? }
//   type: 'inc' доход | 'exp' расход | 'goal' перевод в цель (amt < 0, если деньги вернули)
// Курсы: сколько BYN стоит одна единица валюты.

const Money = (() => {
const CURRENCIES = ['BYN', 'USD', 'EUR', 'RUB'];
const FALLBACK_RATES = { date: '2026-12-26', BYN: 1, USD: 2.9998, EUR: 3.2072, RUB: 0.036511 };

const convert = (amt, from, to, rates) => (from === to ? amt : (amt * rates[from]) / rates[to]);

/** Суммы вида «1 200,50» → 1200.5. Всё, что не положительное число, → null. */
function parseAmount(raw, digits = 2) {
  const s = String(raw).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Math.round(Number(s) * 10 ** digits) / 10 ** digits;
  return n > 0 && n < 1e12 ? n : null;
}

// ── Даты. Только строки в местном времени: toISOString() ночью давал вчерашний день ──
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthOf = iso => iso.slice(0, 7);
const dayOf = iso => Number(iso.slice(8, 10));
function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7);
}
function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
function shiftDay(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}

// ── Суммы. to: { cur, rates } задаёт валюту, в которой нужен ответ ──
const sum = (ops, to) => ops.reduce((s, o) => s + convert(o.amt, o.cur, to.cur, to.rates), 0);
const ofType = (ops, type) => ops.filter(o => o.type === type);

function totals(ops, to) {
  const inc = sum(ofType(ops, 'inc'), to);
  const exp = sum(ofType(ops, 'exp'), to);
  const goal = sum(ofType(ops, 'goal'), to);
  return { inc, exp, goal, left: inc - exp, free: inc - exp - goal };
}
const inMonth = (ops, key) => ops.filter(o => monthOf(o.date) === key);

function byCategory(ops, to) {
  const map = new Map();
  for (const o of ofType(ops, 'exp')) map.set(o.cat, (map.get(o.cat) || 0) + convert(o.amt, o.cur, to.cur, to.rates));
  return [...map].map(([cat, amt]) => ({ cat, amt })).sort((a, b) => b.amt - a.amt);
}

/** Расходы нарастающим итогом: [день 1, день 2, …, день upTo]. */
function cumulative(ops, key, upTo, to) {
  const days = Array(upTo).fill(0);
  for (const o of ofType(inMonth(ops, key), 'exp')) {
    const d = dayOf(o.date);
    if (d <= upTo) days[d - 1] += convert(o.amt, o.cur, to.cur, to.rates);
  }
  let s = 0;
  return days.map(v => (s += v));
}

/**
 * Прогноз расходов до конца месяца: уже потрачено + сколько в среднем
 * тратилось после этого же числа в прошлые месяцы (до трёх).
 * Без истории берём темп текущего месяца, но не раньше седьмого дня.
 */
function forecast(ops, today, to) {
  const key = monthOf(today);
  const day = dayOf(today);
  const spent = sum(ofType(inMonth(ops, key), 'exp').filter(o => o.date <= today), to);
  const past = [1, 2, 3]
    .map(n => ofType(inMonth(ops, shiftMonth(key, -n)), 'exp'))
    .filter(list => list.length);
  if (past.length) {
    const rest = past.reduce((s, list) => s + sum(list.filter(o => dayOf(o.date) > day), to), 0) / past.length;
    return { spent, total: spent + rest, basis: 'history', months: past.length };
  }
  if (spent > 0 && day >= 7) return { spent, total: (spent / day) * daysInMonth(key), basis: 'pace' };
  return { spent, total: null, basis: 'none' };
}

function budgetState(limit, cat, ops, key, rates) {
  const to = { cur: limit.cur, rates };
  const spent = sum(ofType(inMonth(ops, key), 'exp').filter(o => o.cat === cat), to);
  const pct = (spent / limit.amt) * 100;
  return { spent, left: limit.amt - spent, pct, level: pct > 100 ? 'over' : pct >= 85 ? 'near' : 'ok' };
}

/** Накоплено = стартовая сумма + все переводы. Удалили перевод из истории, и цель пересчиталась сама. */
function goalSaved(goal, ops, rates) {
  return goal.base + sum(ops.filter(o => o.type === 'goal' && o.goalId === goal.id), { cur: goal.cur, rates });
}

function filterOps(ops, f) {
  const q = (f.q || '').trim().toLowerCase();
  // «59,99», «59.99» и «1 000» ищем как число, остальное как текст.
  const digits = /^[\d\s.,]+$/.test(q) ? q.replace(/\s/g, '').replace(',', '.') : null;
  const found = o => `${o.cat} ${o.note}`.toLowerCase().includes(q) || (digits !== null && Math.abs(o.amt).toFixed(2).includes(digits));
  const list = ops.filter(o =>
    (!f.type || o.type === f.type) &&
    (!f.cat || o.cat === f.cat) &&
    (!f.from || o.date >= f.from) &&
    (!f.to || o.date <= f.to) &&
    (!q || found(o)));
  const [by, dir] = (f.sort || 'date-d').split('-');
  const val = o => (by === 'amt' ? Math.abs(convert(o.amt, o.cur, 'BYN', f.rates)) : o.date);
  // В ops записи идут от старых к новым: при равных датах порядок решает место в списке.
  const place = new Map(ops.map((o, i) => [o, i]));
  return list.sort((a, b) => {
    const x = val(a), y = val(b);
    return (x < y ? -1 : x > y ? 1 : place.get(a) - place.get(b)) * (dir === 'd' ? -1 : 1);
  });
}

/** Перенос данных старой версии (ключ fb3): записи не теряются, взносы становятся переводами. */
function migrate(old, newId) {
  const cur = CURRENCIES.includes(old.cur) ? old.cur : 'BYN';
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const goals = (old.goal || []).filter(g => num(g.amt) > 0).map(g => ({
    id: newId(), name: String(g.name || ''), amt: num(g.amt), cur, base: num(g.sv), due: g.dl || '',
  }));
  const ops = [];
  const add = (x, isInc) => {
    if (!(num(x.amt) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) return;
    const cat = String(x.src || x.cat || 'Другое');
    const op = { id: newId(), type: isInc ? 'inc' : 'exp', amt: num(x.amt), cur: CURRENCIES.includes(x.cur) ? x.cur : cur, cat, date: x.date, note: String(x.note || '') };
    if (cat === 'Цели') {
      op.type = 'goal';
      if (isInc) op.amt = -op.amt;
      const goal = goals.find(g => g.name && op.note.endsWith(': ' + g.name));
      if (goal && goal.base - op.amt >= 0) { op.goalId = goal.id; goal.base -= op.amt; }
    }
    ops.push(op);
  };
  (old.inc || []).forEach(x => add(x, true));
  (old.exp || []).forEach(x => add(x, false));
  const budgets = {};
  for (const [cat, lim] of Object.entries(old.bud || {})) if (num(lim) > 0) budgets[cat] = { amt: num(lim), cur };
  return { cur, ops, goals, budgets, cats: (old.cats || []).filter(c => c && c.v).map(c => ({ name: String(c.v), icon: 'tag-duotone' })) };
}

return { CURRENCIES, FALLBACK_RATES, convert, parseAmount, isoDate, monthOf, dayOf, shiftMonth, daysInMonth, shiftDay, totals, inMonth, byCategory, cumulative, forecast, budgetState, goalSaved, filterOps, migrate };
})();
