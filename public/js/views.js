// Разметка экранов и окон. Данные не меняет: клики и формы разбирает app.js.

const Views = (() => {
const PAGES = {
  dashboard: ['squares-four', 'Обзор', 'Dashboard', 'Финансовая сводка', 'Financial summary'],
  income: ['arrow-circle-down', 'Доходы', 'Income', 'Добавить доход', 'Add income'],
  expenses: ['arrow-circle-up', 'Расходы', 'Expenses', 'Добавить расход', 'Add expense'],
  history: ['clock-counter-clockwise', 'История', 'History', 'Все операции', 'All transactions'],
  budget: ['wallet', 'Бюджет', 'Budget', 'Лимиты по категориям', 'Category limits'],
  goals: ['target', 'Цели', 'Goals', 'Финансовые цели', 'Financial goals'],
  reports: ['chart-bar', 'Отчёты', 'Reports', 'Аналитика', 'Analytics'],
  tips: ['lightbulb', 'Советы', 'Tips', 'Рекомендации по твоим цифрам', 'Based on your numbers'],
  convert: ['arrows-left-right', 'Конвертация', 'Convert', 'Курсы валют онлайн', 'Live exchange rates'],
  ai: ['chat-circle-text', 'AI Чат', 'AI Chat', 'Финансовый советник', 'Financial advisor'],
};
const OWN_ICONS = ['tag', 'coffee', 'airplane-tilt', 'paw-print', 't-shirt', 'barbell', 'gift', 'wrench'];
const ICON_NAMES = { tag: ['Метка', 'Tag'], coffee: ['Кофе', 'Coffee'], 'airplane-tilt': ['Самолёт', 'Plane'], 'paw-print': ['Лапа', 'Paw'], 't-shirt': ['Одежда', 'Clothes'], barbell: ['Спорт', 'Sport'], gift: ['Подарок', 'Gift'], wrench: ['Ремонт', 'Repairs'] };

// ── Общие куски ────────────────────────────────────────────
const month = () => Money.monthOf(todayISO());
const pageName = id => t(PAGES[id][1], PAGES[id][2]);
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const head = (right = '') => `<header class="ph"><div><h1>${pageName(UI.page)}</h1><p>${t(PAGES[UI.page][3], PAGES[UI.page][4])}</p></div>${right && `<div class="ph-r">${right}</div>`}</header>`;
const caption = (text, right = '') => `<div class="cap"><h2>${text}</h2>${right && `<span>${right}</span>`}</div>`;
const empty = (name, text, action = '') => `<div class="empty">${icon(name)}<p>${text}</p>${action}</div>`;
const field = (label, control, cls = '') => `<label class="fg ${cls}"><span>${label}</span>${control}</label>`;
const options = (list, value, name = x => x) => list.map(v => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(name(v))}</option>`).join('');
const select = (attrs, body) => `<span class="sel"><select ${attrs}>${body}</select>${icon('caret-down')}</span>`;
const curField = (value = S.data.cur) => field(t('Валюта', 'Currency'), select('name="cur"', options(Money.CURRENCIES, value)), 'f-cur');
const amtInput = (value = '', name = 'amt', required = true) => `<input name="${name}" class="num" inputmode="decimal" autocomplete="off" placeholder="0,00"${required ? ' required' : ''} value="${esc(value)}">`;
const submit = (text, ic = 'plus') => `<button class="btn primary">${ic && icon(ic)}${text}</button>`;
const seg = (act, items, value, label) => `<div class="seg" role="group" aria-label="${label}">${items.map(([v, text, full]) => `<button type="button" data-act="${act}" data-v="${v}"${full ? ` aria-label="${full}"` : ''} aria-pressed="${String(v) === String(value)}">${text}</button>`).join('')}</div>`;
const tile = (name, color, cls = '') => `<span class="tile ${cls}" style="--k:${color}">${icon(name)}</span>`;
const catTile = (name, cls) => { const m = catMeta(name); return tile(m.icon, m.color, cls); };
const bar = (pct, color, key = '') => { const w = Math.min(100, Math.max(0, pct)).toFixed(1); return `<span class="bar"><i data-w="${w}"${key && ` data-key="${esc(key)}"`} style="width:${w}%;--k:${color}"></i></span>`; };
const delButton = (act, id, name) => `<button type="button" class="sq danger" data-act="${act}" data-id="${esc(id)}" aria-label="${esc(name)}" title="${esc(name)}">${icon('trash')}</button>`;
const counted = n => `data-count="${n}" data-fmt="fmt"`;
const percent = (n, digits = 0) => `${n.toLocaleString(t('ru-RU', 'en-US'), { maximumFractionDigits: digits })}%`;
const more = (href, text) => `<a href="#/${href}">${text}</a>`;

function opRow(o, actions) {
  const plus = o.type === 'inc' || (o.type === 'goal' && o.amt < 0);
  const m = catMeta(o.cat);
  const title = o.type === 'goal' ? (o.amt > 0 ? t('Взнос в цель', 'To goal') : t('Из цели', 'From goal')) : m.label;
  const kind = o.type === 'goal' ? t('Перевод', 'Transfer') : plus ? t('Доход', 'Income') : t('Расход', 'Expense');
  const amt = Math.abs(o.amt);
  const small = o.cur === S.data.cur ? kind : `≈ ${fmt(Money.convert(amt, o.cur, S.data.cur, S.rates))}`;
  const main = `<b>${esc(title)}</b><small><time>${dateLabel(o.date)}</time>${o.note ? `<span class="chip">${esc(o.note)}</span>` : ''}</small>`;
  return `<li class="op ${o.type === 'goal' ? 'goal' : plus ? 'inc' : 'exp'}">
    ${tile(m.icon, m.color)}
    ${actions && o.type !== 'goal' ? `<button type="button" class="op-main" data-act="edit" data-id="${esc(o.id)}">${main}</button>` : `<span class="op-main">${main}</span>`}
    <span class="op-sum"><b>${plus ? '+' : '−'}${fmt(amt, o.cur)}</b><small>${small}</small></span>
    ${actions ? `<span class="op-act">${o.type === 'goal' ? '' : `<button type="button" class="sq" data-act="edit" data-id="${esc(o.id)}" aria-label="${t('Изменить', 'Edit')}: ${esc(title)}" title="${t('Изменить', 'Edit')}">${icon('pencil-simple')}</button>`}${delButton('del-op', o.id, t('Удалить', 'Delete'))}</span>` : ''}
  </li>`;
}
const opList = (ops, actions) => `<ul class="ops">${ops.map(o => opRow(o, actions)).join('')}</ul>`;
const recent = (type, n) => Money.filterOps(S.data.ops, { type, sort: 'date-d', rates: S.rates }).slice(0, n);

function opForm(type, op) {
  const cats = type === 'inc' ? incCats() : expCats();
  if (op && !cats.includes(op.cat)) cats.push(op.cat);
  return `<form class="form f-op" data-form="op" data-type="${type}" data-id="${esc(op?.id)}">
    ${field(t('Сумма', 'Amount'), amtInput(op ? String(op.amt).replace('.', t(',', '.')) : ''))}
    ${curField(op?.cur)}
    ${field(type === 'inc' ? t('Источник', 'Source') : t('Категория', 'Category'), select('name="cat"', options(cats, op?.cat, c => catMeta(c).label)))}
    ${field(t('Дата', 'Date'), `<input type="date" name="date" required value="${esc(op?.date || todayISO())}">`)}
    ${field(t('Комментарий', 'Note'), `<input name="note" maxlength="120" autocomplete="off" value="${esc(op?.note)}" placeholder="${t('Необязательно', 'Optional')}">`, 'f-note')}
    ${op ? submit(t('Сохранить', 'Save'), 'check') : submit(t('Добавить', 'Add'))}
  </form>`;
}

/** Список «название, сумма, доля» с полосками. */
const ranked = (rows, total, bars = true) => `<ul class="ranked">${rows.map(r => `<li>${tile(r.icon, r.color, 'sm')}<span>${esc(r.label)}</span><b>${fmt(r.amt)}</b><em>${percent(total ? (r.amt / total) * 100 : 0)}</em>${bars ? bar(total ? (r.amt / total) * 100 : 0, r.color) : ''}</li>`).join('')}</ul>`;
const catRows = list => list.map(c => ({ ...catMeta(c.cat), amt: c.amt }));

// ── Обзор ──────────────────────────────────────────────────
function dashboard() {
  const { ops } = S.data;
  const now = Money.inMonth(ops, month());
  const m = Money.totals(now, to());
  const all = Money.totals(ops, to());
  const fc = forecastInfo();
  const { items, total } = Charts.donutData();
  const span = UI.period === 12 ? t('за год', 'last year') : UI.period === 1 ? t('за этот месяц', 'this month') : t(`за ${UI.period} ${plural(UI.period, 'месяц', 'месяца', 'месяцев')}`, `last ${UI.period} months`);
  const date = new Date().toLocaleDateString(t('ru-RU', 'en-US'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
  const thisMonth = t('Этот месяц', 'This month');
  const stat = (cls, name, ic, value, note) => `<section class="card lift stat ${cls}"><div><h2>${name}</h2>${tile(ic, 'var(--tone)')}</div><strong ${counted(value)} style="--n:${fmt(value).length}">${fmt(value)}</strong><p>${note}</p></section>`;
  return `${head(`<time>${date}</time><button class="btn primary" data-act="new">${icon('plus')}${t('Операция', 'Add entry')}</button>`)}
  <div class="g4">
    ${stat('ac', t('Баланс', 'Balance'), 'wallet-duotone', all.free, t('Общий баланс', 'Total balance'))}
    ${stat('gr', t('Доходы', 'Income'), 'trend-up-duotone', m.inc, thisMonth)}
    ${stat('rd', t('Расходы', 'Expenses'), 'trend-down', m.exp, thisMonth)}
    ${stat('wh', t('Накопления', 'Savings'), 'piggy-bank-duotone', m.left, t('Доходы − Расходы', 'Income − Expenses'))}
  </div>
  <section class="card lift fc">
    <div><h2>${t('Прогноз расходов на этот месяц', 'Expense forecast for this month')}</h2>
      ${fc.value === null ? '' : `<strong ${counted(fc.value)}>${fmt(fc.value)}</strong>`}<p>${fc.trend ? icon(fc.trend > 0 ? 'trend-up' : 'trend-down') : ''}${fc.note}</p></div>
    ${fc.value ? `<div class="fc-now"><p><span>${t('Уже потрачено', 'Spent so far')}</span><b>${percent((fc.spent / fc.value) * 100)}</b></p>${bar((fc.spent / fc.value) * 100, 'var(--ac2)')}</div>` : ''}
  </section>
  <div class="g2">
    <section class="card lift"><div class="ch"><h2>${t('Динамика', 'Dynamics')}</h2>${seg('period', [1, 2, 3, 4, 5, 6, 12].map(n => (n === 12 ? [12, t('1г', '1y'), t('Год', 'Year')] : [n, t(`${n}м`, `${n}m`), t(`Месяцев: ${n}`, `Months: ${n}`)])), UI.period, t('Период', 'Period'))}</div>
      ${ops.length ? `<p class="keys"><span><i style="--k:var(--gr)"></i>${t('Доходы', 'Income')}</span><span><i style="--k:var(--ac)"></i>${t('Расходы', 'Expenses')}</span></p><div data-chart="trend"></div>` : empty('chart-bar', t('График появится после первой записи', 'The chart appears after your first entry'))}</section>
    <section class="card lift"><div class="ch"><h2>${t('Категории расходов', 'Expense categories')}</h2><span>${span}</span></div>
      ${items.length ? `<div class="pie"><div data-chart="donut"></div><ul class="legend">${items.map(c => `<li><i style="--k:${c.color}"></i><span>${esc(c.label)}</span><b>${fmt0(c.amt)}</b><em>${percent((c.amt / total) * 100)}</em></li>`).join('')}</ul></div>` : empty('tag-duotone', t('Расходов за этот период нет', 'No expenses in this period'))}</section>
  </div>
  <section class="card lift">${caption(t('Последние операции', 'Recent transactions'), more('history', t('Вся история', 'Full history')))}
    ${ops.length ? opList(recent('', 5)) : empty('wallet-duotone', t('Здесь появятся твои доходы и расходы', 'Your income and expenses will appear here'), `<button class="btn primary" data-act="new">${icon('plus')}${t('Добавить первую', 'Add the first one')}</button>`)}</section>`;
}

// ── Доходы и расходы ───────────────────────────────────────
function income() {
  const list = recent('inc', 10);
  const sums = new Map();
  for (const o of S.data.ops) if (o.type === 'inc') sums.set(o.cat, (sums.get(o.cat) || 0) + Money.convert(o.amt, o.cur, S.data.cur, S.rates));
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  const rows = catRows([...sums].map(([cat, amt]) => ({ cat, amt })).sort((a, b) => b.amt - a.amt));
  return `${head()}<section class="card">${caption(t('Новая запись', 'New entry'))}${opForm('inc')}</section>
  <div class="g2 wide">
    <section class="card">${caption(t('Последние доходы', 'Recent income'), more('history', t('Вся история', 'Full history')))}${list.length ? opList(list, true) : empty('arrow-circle-down-duotone', t('Доходов пока нет', 'No income yet'))}</section>
    <section class="card">${caption(t('Источники', 'Sources'), t('за всё время', 'all time'))}${rows.length ? ranked(rows, total) : empty('briefcase-duotone', t('Здесь будет видно, откуда приходят деньги', 'You will see where money comes from'))}</section>
  </div>`;
}
function expenses() {
  const list = recent('exp', 10);
  const { cats } = S.data;
  return `${head()}<section class="card">${caption(t('Новая запись', 'New entry'))}${opForm('exp')}</section>
  <div class="g2 wide">
    <section class="card">${caption(t('Последние расходы', 'Recent expenses'), more('history', t('Вся история', 'Full history')))}${list.length ? opList(list, true) : empty('arrow-circle-up-duotone', t('Расходов пока нет', 'No expenses yet'))}</section>
    <section class="card">${caption(t('Мои категории', 'My categories'))}
      <form class="form f-cat" data-form="cat">
        ${field(t('Название', 'Name'), `<input name="name" required maxlength="24" autocomplete="off" placeholder="${t('Например, Питомец', 'For example, Pets')}">`)}
        <fieldset><legend>${t('Иконка', 'Icon')}</legend>${OWN_ICONS.map((n, i) => `<label title="${t(...ICON_NAMES[n])}"><input type="radio" name="icon" value="${n}-duotone" aria-label="${t(...ICON_NAMES[n])}"${i ? '' : ' checked'}>${icon(`${n}-duotone`)}</label>`).join('')}</fieldset>
        ${submit(t('Добавить', 'Add'))}
      </form>
      ${cats.length ? `<ul class="own">${cats.map(c => `<li>${catTile(c.name, 'sm')}<span>${esc(c.name)}</span>${delButton('del-cat', c.name, `${t('Удалить', 'Delete')}: ${c.name}`)}</li>`).join('')}</ul>` : `<p class="hint">${t('Своих категорий пока нет', 'No custom categories yet')}</p>`}
    </section>
  </div>`;
}

// ── История ────────────────────────────────────────────────
function history() {
  const f = UI.filters;
  const cats = [...new Set(S.data.ops.map(o => o.cat))];
  const names = { '': t('Все', 'All'), inc: t('Доход', 'Income'), exp: t('Расход', 'Expense'), goal: t('Цели', 'Goals') };
  const sorts = { 'date-d': t('Дата ↓', 'Date ↓'), 'date-a': t('Дата ↑', 'Date ↑'), 'amt-d': t('Сумма ↓', 'Amount ↓'), 'amt-a': t('Сумма ↑', 'Amount ↑') };
  return `${head()}<form class="form f-filters" data-form="filters">
    ${field(t('Поиск', 'Search'), `<span class="find">${icon('magnifying-glass')}<input type="search" name="q" autocomplete="off" value="${esc(f.q)}" placeholder="${t('Категория, заметка, сумма', 'Category, note, amount')}"></span>`, 'f-q')}
    ${field(t('Категория', 'Category'), select('name="cat"', options(['', ...cats], f.cat, c => (c ? catMeta(c).label : t('Все', 'All')))))}
    ${field(t('Тип', 'Type'), select('name="type"', options(Object.keys(names), f.type, v => names[v])))}
    ${field(t('Сортировка', 'Sort'), select('name="sort"', options(Object.keys(sorts), f.sort, v => sorts[v])), 'f-sort')}
    ${field(t('С', 'From'), `<input type="date" name="from" value="${esc(f.from)}">`)}
    ${field(t('По', 'To'), `<input type="date" name="to" value="${esc(f.to)}">`)}
  </form><section class="card" id="found">${found()}</section>`;
}
function found() {
  const list = Money.filterOps(S.data.ops, { ...UI.filters, rates: S.rates });
  const f = UI.filters, active = f.q || f.cat || f.type || f.from || f.to;
  const clear = `<button type="button" class="link" data-act="clear-filters">${t('Сбросить фильтры', 'Clear filters')}</button>`;
  if (!S.data.ops.length) return empty('clock-counter-clockwise', t('Операций пока нет', 'No transactions yet'), `<button class="btn primary" data-act="new">${icon('plus')}${t('Добавить', 'Add')}</button>`);
  if (!list.length) return empty('magnifying-glass', t('Ничего не нашлось', 'Nothing found'), clear);
  const n = list.length;
  return `${caption(t(`${n} ${plural(n, 'операция', 'операции', 'операций')}`, `${n} transaction${n === 1 ? '' : 's'}`), active ? clear : '')}
    ${opList(list.slice(0, UI.limit), true)}${n > UI.limit ? `<button class="btn wide" data-act="more">${t('Показать ещё', 'Show more')}</button>` : ''}`;
}

// ── Бюджет ─────────────────────────────────────────────────
function budget() {
  const { budgets, ops } = S.data;
  const rows = Object.entries(budgets).map(([cat, l]) => ({ cat, l, s: Money.budgetState(l, cat, ops, month(), S.rates) }));
  const conv = (n, cur) => Money.convert(n, cur, S.data.cur, S.rates);
  const limit = rows.reduce((a, r) => a + conv(r.l.amt, r.l.cur), 0), spent = rows.reduce((a, r) => a + conv(r.s.spent, r.l.cur), 0);
  const free = Money.byCategory(Money.inMonth(ops, month()), to()).filter(c => !budgets[c.cat]);
  const left = Money.daysInMonth(month()) - Money.dayOf(todayISO()) + 1;
  const num = (label, value, cls = '') => `<div><dt>${label}</dt><dd class="${cls}">${value}</dd></div>`;
  const tone = { ok: 'var(--ac2)', near: 'var(--or)', over: 'var(--rd)' };
  return `${head(`<time>${monthLabel(month())}</time>`)}
  <section class="card">${caption(t('Установить лимит', 'Set limit'))}<form class="form f-budget" data-form="budget">
    ${field(t('Категория', 'Category'), select('name="cat"', options(expCats(), '', c => catMeta(c).label)))}
    ${field(t('Лимит на месяц', 'Monthly limit'), amtInput())}${curField()}${submit(t('Сохранить', 'Save'), 'check')}</form></section>
  <section class="card">${caption(t('Текущие лимиты', 'Current limits'))}
    ${rows.length ? `<ul class="limits">${rows.map(({ cat, l, s }) => `<li class="${s.level}"><div class="lim-h">${catTile(cat)}<h3>${esc(catMeta(cat).label)}</h3>${delButton('del-budget', cat, `${t('Удалить лимит', 'Delete limit')}: ${catMeta(cat).label}`)}</div>
      <dl>${num(t('Лимит', 'Limit'), fmt(l.amt, l.cur))}${num(t('Потрачено', 'Spent'), fmt(s.spent, l.cur))}${num(s.left < 0 ? t('Перерасход', 'Over') : t('Остаток', 'Left'), fmt(Math.abs(s.left), l.cur), s.left < 0 ? 'rd' : 'gr')}</dl>
      <div class="lim-b">${bar(s.pct, tone[s.level], cat)}<b>${percent(s.pct)}</b></div></li>`).join('')}</ul>` : empty('wallet-duotone', t('Лимитов пока нет. Начни с категории, где тратишь больше всего.', 'No limits yet. Start with the category you spend most on.'))}</section>
  ${rows.length || free.length ? `<div class="g2">
    <section class="card">${caption(t('Все лимиты вместе', 'All limits together'))}${rows.length ? `<div class="sum"><p><strong>${fmt(spent)}</strong> ${t('из', 'of')} ${fmt(limit)}</p>${bar((spent / limit) * 100, spent > limit ? 'var(--rd)' : 'var(--ac2)')}</div>
      <dl class="rows"><div><dt>${spent > limit ? t('Перерасход', 'Over') : t('Осталось до конца месяца', 'Left this month')}</dt><dd class="${spent > limit ? 'rd' : 'gr'}">${fmt(Math.abs(limit - spent))}</dd></div>
      <div><dt>${t(`Можно тратить в день (ещё ${left} ${plural(left, 'день', 'дня', 'дней')})`, `Per day for the ${left} day${left === 1 ? '' : 's'} left`)}</dt><dd>${fmt(Math.max(0, limit - spent) / left)}</dd></div></dl>` : `<p class="hint">${t('Появится, когда будет хотя бы один лимит', 'Appears once you set a limit')}</p>`}</section>
    <section class="card">${caption(t('Траты без лимита', 'Spending without a limit'))}${free.length ? `<ul class="plain">${free.slice(0, 5).map(c => `<li>${catTile(c.cat, 'sm')}<span>${esc(catMeta(c.cat).label)}</span><b>${fmt(c.amt)}</b></li>`).join('')}</ul>` : `<p class="hint">${t('Все траты этого месяца под лимитами', 'All spending this month is covered')}</p>`}</section></div>` : ''}`;
}

// ── Цели ───────────────────────────────────────────────────
function goalPlan(g, rest) {
  if (rest <= 0) return t('Цель достигнута', 'Goal reached');
  if (!g.due) return t(`Осталось накопить ${fmt(rest, g.cur)}`, `${fmt(rest, g.cur)} to go`);
  if (g.due <= todayISO()) return t(`Срок прошёл, осталось ${fmt(rest, g.cur)}`, `Past due, ${fmt(rest, g.cur)} to go`);
  const [y, m] = g.due.split('-').map(Number), [ty, tm] = todayISO().split('-').map(Number);
  const each = Math.ceil(rest / Math.max(1, (y - ty) * 12 + m - tm));
  return t(`По ${fmt0(each, g.cur)} в месяц, чтобы успеть к сроку`, `${fmt0(each, g.cur)} a month to make it in time`);
}
function goals() {
  const list = S.data.goals;
  return `${head()}<section class="card">${caption(t('Новая цель', 'New goal'))}<form class="form f-goal" data-form="goal">
    ${field(t('Название', 'Name'), `<input name="name" required maxlength="40" autocomplete="off" placeholder="${t('На что копишь', 'What for')}">`, 'f-name')}
    ${field(t('Целевая сумма', 'Target'), amtInput())}${curField()}
    ${field(t('Накоплено', 'Saved'), amtInput('', 'base', false))}
    ${field(t('Срок', 'Deadline'), `<input type="date" name="due" min="${todayISO()}">`)}${submit(t('Добавить', 'Add'))}</form></section>
  <section class="card">${caption(t('Мои цели', 'My goals'))}${list.length ? `<ul class="goals">${list.map((g, i) => {
    const saved = Money.goalSaved(g, S.data.ops, S.rates), pct = Math.max(0, (saved / g.amt) * 100), done = saved >= g.amt;
    const color = done ? 'var(--gr)' : ['var(--ac2)', 'var(--c4)', 'var(--c5)'][i % 3];
    return `<li><div class="goal-h"><div><h3>${esc(g.name)}</h3><p><b>${fmt(saved, g.cur)}</b> / ${fmt(g.amt, g.cur)}${g.due ? `<span>${t('до', 'by')} ${dateLabel(g.due)}</span>` : ''}</p></div>
      <span class="badge ${done ? 'gr' : ''}">${percent(Math.floor(pct))}</span><button class="btn soft" data-act="fund" data-id="${esc(g.id)}">${icon('plus')}${t('Взнос', 'Add')}</button>${delButton('del-goal', g.id, `${t('Удалить цель', 'Delete goal')}: ${g.name}`)}</div>
      ${bar(pct, color, g.id)}<p class="goal-p">${done ? icon('check') : ''}${goalPlan(g, g.amt - saved)}</p></li>`;
  }).join('')}</ul>` : empty('target-duotone', t('Целей пока нет. Взнос не считается расходом, деньги просто переходят в цель.', 'No goals yet. A contribution is not an expense, the money just moves into the goal.'))}</section>`;
}

// ── Отчёты ─────────────────────────────────────────────────
function reportParts(ops) {
  const exp = list => Money.totals(list, to()).exp;
  if (UI.report === 'week') return [t('По дням', 'By day'), Array.from({ length: 7 }, (_, i) => Money.shiftDay(todayISO(), i - 6)).map(d => [dateLabel(d), exp(ops.filter(o => o.date === d))])];
  if (UI.report === 'month') {
    const last = Money.daysInMonth(month()), name = dateLabel(todayISO()).replace(/\d+/, '').trim();
    return [t('По неделям', 'By week'), [0, 1, 2, 3, 4].filter(w => w * 7 < last).map(w => {
      const range = `${w * 7 + 1}–${Math.min(w * 7 + 7, last)}`;
      return [t(`${range} ${name}`, `${name} ${range}`), exp(ops.filter(o => Math.floor((Money.dayOf(o.date) - 1) / 7) === w))];
    }).filter(r => r[1] > 0)];
  }
  const months = [...new Set(ops.map(o => Money.monthOf(o.date)))].sort();
  if (months.length > 12) return [t('По годам', 'By year'), [...new Set(months.map(k => k.slice(0, 4)))].map(y => [y, exp(ops.filter(o => o.date.startsWith(y)))])];
  return [t('По месяцам', 'By month'), months.map(k => [monthLabel(k), exp(Money.inMonth(ops, k))])];
}
function reports() {
  const from = { week: Money.shiftDay(todayISO(), -6), month: `${month()}-01`, year: `${todayISO().slice(0, 4)}-01-01`, all: '' }[UI.report];
  const ops = S.data.ops.filter(o => o.date >= from && o.date <= todayISO());
  const sum = Money.totals(ops, to());
  const cats = Money.byCategory(ops, to());
  const [partTitle, parts] = reportParts(ops);
  const row = (label, value, cls = '') => `<div><dt>${label}</dt><dd class="${cls}">${value}</dd></div>`;
  const none = empty('chart-bar', t('За этот период расходов нет', 'No expenses in this period'));
  return `${head()}<section class="card period"><h2>${t('Период', 'Period')}</h2>${seg('report', [['week', t('Неделя', 'Week')], ['month', t('Этот месяц', 'This month')], ['year', t('Этот год', 'This year')], ['all', t('Всё время', 'All time')]], UI.report, t('Период', 'Period'))}</section>
  ${ops.length ? `<div class="g2">
    <section class="card">${caption(t('Результат', 'Result'))}<dl class="rows">${row(t('Доходы', 'Income'), fmt(sum.inc), 'gr')}${row(t('Расходы', 'Expenses'), fmt(sum.exp), 'rd')}${row(t('Сальдо', 'Balance'), fmt(sum.left), sum.left < 0 ? 'rd' : 'gr')}${sum.goal ? row(t('Переведено в цели', 'Moved to goals'), fmt(sum.goal)) : ''}</dl></section>
    <section class="card">${caption(partTitle, t('расходы', 'expenses'))}<dl class="rows">${parts.map(p => row(p[0], fmt(p[1]))).join('') || `<p class="hint">${t('Расходов нет', 'No expenses')}</p>`}</dl></section></div>
  <div class="g2">
    <section class="card">${caption(t('Топ категорий', 'Top categories'))}${cats.length ? ranked(catRows(cats.slice(0, 7)), sum.exp, false) : none}</section>
    <section class="card">${caption(t('График по категориям', 'Category chart'))}${cats.length ? '<div data-chart="report"></div>' : none}</section></div>`
  : `<section class="card">${empty('chart-bar', t('За этот период операций нет', 'No transactions in this period'))}</section>`}`;
}

// ── Советы ─────────────────────────────────────────────────
function makeTips() {
  const { ops, budgets, goals: list } = S.data;
  if (!ops.length) return [{ icon: 'plus', tone: 'ac', title: t('Начни с одной записи', 'Start with one entry'), text: t('Добавь доход и пару расходов, и здесь появятся советы по твоим цифрам.', 'Add income and a few expenses to get tips based on your numbers.') }];
  const out = [];
  const m = Money.totals(Money.inMonth(ops, month()), to());
  if (m.inc > 0) {
    const share = Math.round((m.exp / m.inc) * 100);
    const text = t(`Расходы: ${share}% доходов. `, `Expenses: ${share}% of income. `);
    if (share < 70) out.push({ icon: 'check-circle-duotone', tone: 'gr', title: t('Хороший баланс', 'Healthy balance'), text: text + t(`Осталось ${fmt(m.left)}, часть можно сразу перевести в цель.`, `${fmt(m.left)} is left, some of it could go to a goal.`) });
    else if (share <= 100) out.push({ icon: 'warning-duotone', tone: 'or', title: t('Запас небольшой', 'Thin margin'), text: text + t(`До нуля осталось ${fmt(m.left)}.`, `${fmt(m.left)} until zero.`) });
    else out.push({ icon: 'warning-duotone', tone: 'rd', title: t('Расходы больше доходов', 'Expenses exceed income'), text: text + t(`Не хватает ${fmt(-m.left)}. Начни с самой большой категории.`, `${fmt(-m.left)} short. Start with the largest category.`) });
  }
  if (!m.inc) out.push({ icon: 'arrow-circle-down-duotone', tone: 'ac', title: t('Добавь доход за этот месяц', 'Add this month’s income'), text: t('Тогда будет видно, какую его часть ты тратишь и сколько остаётся.', 'Then you will see what share you spend and what is left.') });
  for (const [cat, l] of Object.entries(budgets)) {
    const s = Money.budgetState(l, cat, ops, month(), S.rates), { label, icon: ic } = catMeta(cat);
    if (s.level === 'over') out.push({ icon: ic, tone: 'rd', title: t(`Лимит превышен: ${label}`, `Over the limit: ${label}`), text: t(`Потрачено ${fmt(s.spent, l.cur)} при лимите ${fmt(l.amt, l.cur)}. Перерасход ${fmt(-s.left, l.cur)}.`, `Spent ${fmt(s.spent, l.cur)} of ${fmt(l.amt, l.cur)}, ${fmt(-s.left, l.cur)} over.`) });
    if (s.level === 'near') out.push({ icon: ic, tone: 'or', title: t(`Лимит почти исчерпан: ${label}`, `Almost at the limit: ${label}`), text: t(`Использовано ${percent(s.pct)}. Осталось ${fmt(s.left, l.cur)}.`, `${percent(s.pct)} used, ${fmt(s.left, l.cur)} left.`) });
  }
  // Категория, которая сильнее всего выросла к среднему за три прошлых месяца.
  const past = [1, 2, 3].map(n => Money.byCategory(Money.inMonth(ops, Money.shiftMonth(month(), -n)), to())).filter(x => x.length);
  if (past.length > 1) {
    const grown = Money.byCategory(Money.inMonth(ops, month()), to()).map(c => ({ ...c, avg: past.reduce((s, p) => s + (p.find(x => x.cat === c.cat)?.amt || 0), 0) / past.length }))
      .filter(c => c.avg > 0 && c.amt > c.avg * 1.15).sort((a, b) => b.amt - b.avg - (a.amt - a.avg))[0];
    if (grown) out.push({ icon: catMeta(grown.cat).icon, tone: 'or', title: t(`Больше обычного: ${catMeta(grown.cat).label}`, `Above usual: ${catMeta(grown.cat).label}`), text: t(`${fmt(grown.amt)} против ${fmt(grown.avg)} в среднем за прошлые месяцы.`, `${fmt(grown.amt)} against an average of ${fmt(grown.avg)}.`) });
  }
  for (const g of list) {
    const saved = Money.goalSaved(g, ops, S.rates);
    if (saved >= g.amt) out.push({ icon: 'check-circle-duotone', tone: 'gr', title: t(`Цель достигнута: ${g.name}`, `Goal reached: ${g.name}`), text: t('Можно тратить по назначению.', 'Time to use it.') });
    else if (saved >= g.amt * 0.7) out.push({ icon: 'target-duotone', tone: 'gr', title: t(`Цель близко: ${g.name}`, `Goal is close: ${g.name}`), text: t(`Осталось накопить ${fmt(g.amt - saved, g.cur)}.`, `${fmt(g.amt - saved, g.cur)} to go.`) });
  }
  if (!list.length) out.push({ icon: 'target-duotone', tone: 'ac', title: t('Поставь цель', 'Set a goal'), text: t('С суммой и датой видно, сколько откладывать каждый месяц.', 'An amount and a date show how much to put aside each month.') });
  return out;
}
function tips() {
  const now = Money.inMonth(S.data.ops, month());
  const m = Money.totals(now, to()), top = Money.byCategory(now, to())[0], day = Money.dayOf(todayISO());
  const left = Money.daysInMonth(month()) - day + 1;
  const row = (label, value, cls = '') => `<div><dt>${label}</dt><dd class="${cls}">${value}</dd></div>`;
  return `${head()}<div class="g2 wide">
    <ul class="tips">${makeTips().map(x => `<li class="card ${x.tone}">${tile(x.icon, 'var(--tone)')}<div><h2>${esc(x.title)}</h2><p>${esc(x.text)}</p></div></li>`).join('')}</ul>
    <section class="card">${caption(t('Месяц в цифрах', 'Month in numbers'), monthLabel(month()))}<dl class="rows">
      ${row(t('Потрачено из доходов', 'Share of income spent'), m.inc ? percent((m.exp / m.inc) * 100) : t('нет доходов', 'no income'))}
      ${row(t('Расход в день', 'Spending per day'), fmt(m.exp / day))}
      ${row(t(`Доступно в день (ещё ${left} ${plural(left, 'день', 'дня', 'дней')})`, `Available per day, ${left} left`), fmt(Math.max(0, m.left) / left), m.left > 0 ? 'gr' : 'rd')}
      ${row(t('Главная категория', 'Top category'), top ? esc(catMeta(top.cat).label) : t('нет расходов', 'no expenses'))}
      ${top ? row(t('Её доля в расходах', 'Its share of expenses'), percent((top.amt / m.exp) * 100)) : ''}</dl></section></div>`;
}

// ── Конвертация ────────────────────────────────────────────
function convert() {
  const c = UI.conv, amt = Money.parseAmount(c.amt, 6);
  const side = (which, label, value) => `<div class="conv-side"><span id="conv-${which}">${label}</span><div><input class="num" data-conv="${which}" inputmode="decimal" autocomplete="off" value="${esc(value)}" placeholder="0" aria-labelledby="conv-${which}">${select(`data-conv-cur="${which}" aria-label="${t('Валюта', 'Currency')}"`, options(Money.CURRENCIES, c[which]))}</div></div>`;
  const rate = n => n.toLocaleString(t('ru-RU', 'en-US'), { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const others = Money.CURRENCIES.filter(x => x !== 'BYN');
  return `${head()}<div class="g2">
    <section class="card">${caption(t('Курс', 'Rate'), `1 ${c.from} = ${rate(Money.convert(1, c.from, c.to, S.rates))} ${c.to}`)}
      ${side('from', t('Отдам', 'You give'), c.amt)}
      <button type="button" class="swap" data-act="swap" aria-label="${t('Поменять валюты местами', 'Swap currencies')}">${icon('arrows-down-up')}</button>
      ${side('to', t('Получу', 'You get'), amt ? convNumber(Money.convert(amt, c.from, c.to, S.rates)) : '')}</section>
    <section class="card">${caption(t('Курсы к BYN', 'Rates to BYN'), dateLabel(S.rates.date))}<ul class="rates">${others.map(x => { const unit = x === 'RUB' ? 100 : 1; return `<li><span class="code">${SYMBOL[x]}</span><span><b>${unit} ${x}</b><small>${t(...CURRENCY_NAMES[x])}</small></span><strong>${rate(S.rates[x] * unit)}\u00a0${SYMBOL.BYN}</strong></li>`; }).join('')}</ul>
      <p class="hint">${S.liveRates ? t('Курс обновляется раз в день и носит справочный характер.', 'Rates update daily and are for reference only.') : t('Нет связи: показан запасной курс.', 'Offline: showing a backup rate.')}</p></section></div>
  <section class="card">${caption(t('Быстрый пересчёт', 'Quick table'), `${c.from} → ${c.to}`)}<ul class="quick">${[1, 10, 50, 100, 500, 1000].map(n => `<li><span>${fmt0(n, c.from)}</span><b>${fmt(Money.convert(n, c.from, c.to, S.rates), c.to, { digits: 2 })}</b></li>`).join('')}</ul></section>`;
}

// ── AI-чат ─────────────────────────────────────────────────
function ai() {
  return `${head()}<section class="card chat">
    <div class="chat-h">${tile('robot-duotone', 'var(--ac2)')}<div><h2>FinCompass Assistant</h2><p class="${CHAT_OFF ? 'off' : ''}">GPT-4o-mini · ${CHAT_OFF ? t('не работает', 'offline') : t('готов к работе', 'ready')}</p></div></div>
    ${CHAT_OFF ? `<div class="notice" role="note">${icon('key-duotone')}<p><b>${t('Ключ отозван, чат не работает', 'The key was revoked, the chat is off')}</b>${t('Помощник сейчас не отвечает. Всё остальное в приложении работает.', 'The assistant can’t reply right now. Everything else in the app works.')}</p></div>` : ''}
    <div id="log" aria-live="polite"></div>
    <form class="chat-f" data-form="chat"><textarea name="text" rows="1" maxlength="2000" placeholder="${t('Спроси о своих финансах…', 'Ask about your finances…')}" aria-label="${t('Сообщение', 'Message')}"></textarea><button class="btn primary" aria-label="${t('Отправить', 'Send')}">${icon('paper-plane-tilt')}</button></form></section>`;
}

// ── Каркас ─────────────────────────────────────────────────
const link = id => `<a href="#/${id}" data-page="${id}"${id === UI.page ? ' aria-current="page"' : ''}>${icon(PAGES[id][0])}<span>${pageName(id)}</span></a>`;
const nav = () => `<nav aria-label="${t('Разделы', 'Sections')}"><h2>${t('Главное', 'Main')}</h2>${['dashboard', 'income', 'expenses', 'history'].map(link).join('')}<h2>${t('Планирование', 'Planning')}</h2>${['budget', 'goals', 'reports', 'tips', 'convert', 'ai'].map(link).join('')}</nav>`;
// Аккаунт. Без cloud.js и в примере облака нет: приложение работает как раньше.
const cloud = () => (typeof Cloud === 'undefined' || S.demo ? null : Cloud);
const cloudState = () => ({
  syncing: ['cloud-arrow-up', t('Сохраняем…', 'Saving…')], saved: ['cloud-check', t('Сохранено в облаке', 'Saved to the cloud')],
  offline: ['cloud-slash', t('Нет сети, сохраним позже', 'Offline, will save later')], error: ['cloud-warning', t('Не сохранилось, пробуем ещё', 'Not saved, retrying')],
  expired: ['cloud-warning', t('Войди снова', 'Sign in again')],
}[cloud()?.status] || ['cloud-check', '']);
/** Содержимое кнопки аккаунта. Обновляется отдельно от меню, чтобы не сбивать фокус. */
function accountLabel() {
  const user = cloud()?.user;
  if (!user) return icon('user-circle') + `<span>${t('Войти', 'Sign in')}</span>`;
  const [ic, text] = cloudState();
  return `${icon(ic)}<span><b>${esc(user.email)}</b><small>${text}</small></span>`;
}
const accountButton = () => (S.demo ? `<button class="acc" data-act="own">${icon('user-circle')}<span>${t('Вести свои финансы', 'Use my own data')}</span></button>`
  : cloud() ? `<button class="acc${cloud().user ? ' in' : ''}" data-act="account">${accountLabel()}</button>` : '');
function showAccount() {
  for (const b of document.querySelectorAll('.acc[data-act=account]')) {
    b.classList.toggle('in', !!cloud()?.user);
    b.classList.toggle('bad', !!cloud()?.user && ['expired', 'error'].includes(cloud().status));
    const html = accountLabel();
    if (b.dataset.html !== html) { b.innerHTML = html; b.dataset.html = html; }
  }
  const line = document.querySelector('#acc-state');
  if (line && cloud()?.user) { const [ic, text] = cloudState(); line.innerHTML = icon(ic) + text; }
}
const settings = () => `<div class="settings">${accountButton()}${seg('cur', ['RUB', 'USD', 'EUR', 'BYN'].map(c => [c, SYMBOL[c], t(...CURRENCY_NAMES[c])]), S.data.cur, t('Основная валюта', 'Main currency'))}
  <button data-act="lang">${icon('translate')}${t('English', 'Русский')}</button>
  <button data-act="theme">${icon(isDark() ? 'sun' : 'moon')}${isDark() ? t('Светлая', 'Light') : t('Тёмная', 'Dark')}</button>
  <button class="danger" data-act="reset">${icon('trash')}${t('Сбросить данные', 'Clear data')}</button></div>`;
const logo = () => '<a class="logo" href="#/dashboard"><img src="favicon.svg" width="34" height="34" alt=""><span><b>Fin<i>Compass</i></b><small>Personal Finance</small></span></a>';

let drawn = '';
/** Меню перерисовываем, только если сменились язык, тема или валюта: иначе подложке пункта не от чего ехать. */
function shell() {
  const key = [S.prefs.lang, isDark(), S.data.cur, S.demo].join();
  if (key !== drawn) {
    drawn = key;
    document.querySelector('#side').innerHTML = logo() + nav() + settings();
    document.querySelector('#top').innerHTML = logo();
    document.querySelector('#tabs').setAttribute('aria-label', t('Быстрое меню', 'Quick menu'));
    document.querySelector('#tabs').innerHTML = `${link('dashboard')}${link('history')}<button class="add" data-act="new" aria-label="${t('Добавить операцию', 'Add entry')}">${icon('plus')}</button>${link('budget')}<button data-act="menu">${icon('list')}<span>${t('Меню', 'Menu')}</span></button>`;
    document.querySelector('#demo').innerHTML = S.demo ? `<div class="demo">${icon('info')}<p>${t('Примерные данные.', 'Sample data.')} <span>${t('Всё можно нажимать и менять.', 'Feel free to change anything.')}</span></p><button data-act="own">${t('Вести свои финансы', 'Use my own data')}</button></div>` : '';
  }
  showAccount();
  for (const a of document.querySelectorAll('#side a[data-page], #tabs a[data-page]')) {
    if (a.dataset.page === UI.page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

// ── Окна аккаунта ──────────────────────────────────────────
const secret = (name, label, auto, hint = '') => `<div class="fg"><label for="f-${name}">${label}</label><span class="pass"><input id="f-${name}" type="password" name="${name}" autocomplete="${auto}" autocapitalize="off" spellcheck="false" required${hint ? ` aria-describedby="h-${name}"` : ''}><button type="button" class="ghost" data-act="peek" aria-label="${t('Показать пароль', 'Show password')}" aria-pressed="false">${icon('eye')}</button></span>${hint && `<small class="note" id="h-${name}">${hint}</small>`}</div>`;
const emailField = value => `<div class="fg"><label for="f-email">${t('Почта', 'Email')}</label><input id="f-email" type="email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required maxlength="254" value="${esc(value)}"></div>`;
// Менеджеру паролей нужно знать, чей это пароль, даже если почта уже известна.
const whoami = () => `<input class="sr" type="email" name="email" autocomplete="username" value="${esc(cloud()?.user?.email || '')}" readonly tabindex="-1" aria-hidden="true">`;
const go = (text, cls = 'primary') => `<p class="err" data-err hidden role="alert"></p><button class="btn ${cls}">${text}</button>`;
const alt = (text, act, label) => `<p class="alt">${text} <button type="button" class="link" data-act="${act}">${label}</button></p>`;
const eight = () => t('Не короче 8 знаков', 'At least 8 characters');
const back = () => `<button type="button" class="btn" data-act="account">${t('Назад', 'Back')}</button>`;
const privacy = () => `<a href="privacy.html" target="_blank" rel="noopener">${t('Как хранятся данные', 'How your data is stored')}</a>`;
const authForm = (name, body) => `<form class="form auth" data-form="${name}" novalidate>${body}</form>`;

const accountDialogs = {
  login: (email = '') => ({
    title: t('Вход', 'Sign in'),
    body: authForm('login', emailField(email) + secret('password', t('Пароль', 'Password'), 'current-password') + go(t('Войти', 'Sign in')))
      + alt(t('Ещё нет аккаунта?', 'No account yet?'), 'signup', t('Создать', 'Create one')) + alt(t('Не помнишь пароль?', 'Forgot your password?'), 'recover', t('Восстановить по коду', 'Use your recovery code'))
      + (cloud()?.user ? alt('', 'logout', t('Выйти из аккаунта', 'Sign out')) : '')
      + (S.fresh ? alt('', 'choose', t('Пока без аккаунта', 'Continue without an account')) : ''),
  }),
  signup: (email = '') => ({
    title: t('Новый аккаунт', 'New account'),
    body: `<p class="lead">${t('Записи будут храниться в облаке и откроются на любом устройстве.', 'Your entries are kept in the cloud and open on any device.')}</p>`
      + authForm('signup', emailField(email) + secret('password', t('Придумай пароль', 'Choose a password'), 'new-password', eight())
      + `<p class="note">${t('Писем мы не отправляем и почту не проверяем, поэтому посмотри, нет ли в ней опечатки.', 'We don’t send emails or verify the address, so check it for typos.')} ${privacy()}</p>` + go(t('Создать аккаунт', 'Create account')))
      + alt(t('Уже есть аккаунт?', 'Already have an account?'), 'login', t('Войти', 'Sign in')),
  }),
  recover: (email = '') => ({
    title: t('Восстановление доступа', 'Recover access'),
    body: `<p class="lead">${t('Нужен код, который был показан при создании аккаунта. После входа он сменится на новый.', 'You need the code shown when the account was created. It will be replaced with a new one.')}</p>`
      + authForm('recover', emailField(email) + `<div class="fg"><label for="f-code">${t('Код восстановления', 'Recovery code')}</label><input id="f-code" class="num" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required maxlength="60"></div>`
      + secret('password', t('Новый пароль', 'New password'), 'new-password', eight()) + go(t('Сменить пароль и войти', 'Change password and sign in')))
      + alt(t('Помнишь пароль?', 'Remember your password?'), 'login', t('Войти', 'Sign in')),
  }),
  code: code => ({
    title: t('Сохрани код восстановления', 'Save your recovery code'),
    body: `<p class="lead">${t('Если забудешь пароль, войти поможет только этот код. Без пароля и кода аккаунт не вернуть. Код показываем один раз.', 'If you forget your password, only this code will get you in. Without both, the account can’t be recovered. The code is shown only once.')}</p>
      <output class="code-box" id="code">${esc(code)}</output><button type="button" class="btn wide-b" data-act="copy-code">${icon('copy')}<span>${t('Скопировать', 'Copy')}</span></button>
      <label class="check"><input type="checkbox" id="code-ok">${t('Я сохранил код', 'I saved the code')}</label>
      <button type="button" class="btn primary wide-b" data-act="code-done" disabled>${t('Готово', 'Done')}</button>
      <div class="notice" id="code-ask" role="alert" hidden>${icon('warning-duotone')}<div><b>${t('Закрыть и не сохранить код?', 'Close without saving the code?')}</b><p>${t('Забудешь пароль, и записи в облаке будут потеряны.', 'If you forget the password, your cloud entries are lost.')}</p><div class="acts"><button type="button" class="btn" data-act="code-close">${t('Закрыть', 'Close')}</button><button type="button" class="btn primary" data-act="code-stay">${t('Вернуться к коду', 'Back to the code')}</button></div></div></div>`,
  }),
  codeLost: () => ({
    title: t('Код восстановления не дошёл', 'The recovery code didn’t arrive'),
    body: `<p class="lead">${t('Аккаунт готов, пароль работает, но связь оборвалась, и код потерялся. Получи новый: без него забытый пароль не восстановить. Прежний код, если он был, перестанет работать.', 'Your account is ready and the password works, but the connection dropped and the code was lost. Get a new one: without it a forgotten password can’t be restored. Any earlier code will stop working.')}</p>
      <p class="err" data-err hidden role="alert"></p><div class="acts"><button type="button" class="btn" data-act="skip-code">${t('Позже', 'Later')}</button><button type="button" class="btn primary" data-act="get-code">${t('Получить новый код', 'Get a new code')}</button></div>`,
  }),
  account: () => ({
    title: t('Аккаунт', 'Account'),
    body: `<div class="who"><b>${esc(cloud().user.email)}</b><span id="acc-state"></span></div>
      <div class="menu-list">${cloud().guestData() ? `<button type="button" data-act="ask-adopt">${icon('cloud-arrow-up')}${t('Перенести записи с этого устройства', 'Move entries from this device')}</button>` : ''}<button type="button" data-act="ask-password">${icon('password')}${t('Сменить пароль', 'Change password')}</button>
      <button type="button" data-act="ask-new-code">${icon('key-duotone')}${t('Получить новый код восстановления', 'Get a new recovery code')}</button>
      <button type="button" data-act="logout">${icon('sign-out')}${t('Выйти', 'Sign out')}</button>
      <button type="button" class="rd" data-act="ask-remove">${icon('trash')}${t('Удалить аккаунт', 'Delete account')}</button></div>
      <p class="err" data-err hidden role="alert"></p><p class="alt">${privacy()}</p>`,
  }),
  password: () => ({
    title: t('Смена пароля', 'Change password'),
    body: authForm('password', whoami() + secret('old', t('Текущий пароль', 'Current password'), 'current-password') + secret('password', t('Новый пароль', 'New password'), 'new-password', eight()) + `<div class="acts">${back()}${go(t('Сменить', 'Change'))}</div>`),
  }),
  newCode: () => ({
    title: t('Новый код восстановления', 'New recovery code'),
    body: `<p class="lead">${t('Старый код перестанет работать.', 'The old code will stop working.')}</p>` + authForm('new-code', whoami() + secret('password', t('Пароль от аккаунта', 'Account password'), 'current-password') + `<div class="acts">${back()}${go(t('Получить код', 'Get the code'))}</div>`),
  }),
  remove: () => ({
    title: t('Удалить аккаунт?', 'Delete your account?'),
    body: `<p class="lead">${t('Аккаунт и все его записи исчезнут из облака и с этого устройства. Вернуть их нельзя.', 'The account and all its entries will be erased from the cloud and this device. This can’t be undone.')}</p>`
      + authForm('remove', whoami() + secret('password', t('Пароль от аккаунта', 'Account password'), 'current-password') + `<div class="acts">${back()}${go(t('Удалить навсегда', 'Delete forever'), 'red')}</div>`),
  }),
  unsynced: () => ({
    title: t('Не всё сохранено в облаке', 'Some changes are not in the cloud'),
    body: `<p class="lead">${t('Последние записи не отправились. Если выйти сейчас, они пропадут.', 'Your latest entries were not sent. If you sign out now, they will be lost.')}</p><div class="acts"><button type="button" class="btn red" data-act="logout-force">${t('Выйти всё равно', 'Sign out anyway')}</button><button type="button" class="btn primary" data-act="close">${t('Остаться', 'Stay')}</button></div>`,
  }),
  adopt: data => {
    const n = data.ops?.length || 0;
    const what = n ? t(`${n} ${plural(n, 'операция', 'операции', 'операций')}`, `${n} ${n === 1 ? 'entry' : 'entries'}`) : t('настройки, лимиты и цели', 'limits, goals and settings');
    return {
      title: t('Перенести записи с этого устройства?', 'Move entries from this device?'),
      body: `<p class="lead">${t(`До входа здесь были записи: ${what}. Можно добавить их в аккаунт.`, `This device had entries before you signed in: ${what}. You can add them to your account.`)}</p><p class="err" data-err hidden role="alert"></p><div class="acts"><button type="button" class="btn" data-act="skip-guest">${t('Не переносить', 'Don’t move')}</button><button type="button" class="btn primary" data-act="adopt">${t('Перенести', 'Move')}</button></div>`,
    };
  },
};

// ── Окна: заголовок и крестик добавляет app.js ─────────────
const dialogs = {
  entry: (type = 'exp', op) => ({
    title: op ? (type === 'inc' ? t('Изменить доход', 'Edit income') : t('Изменить расход', 'Edit expense')) : t('Новая операция', 'New entry'),
    body: (op ? '' : seg('entry-type', [['exp', t('Расход', 'Expense')], ['inc', t('Доход', 'Income')]], type, t('Тип', 'Type'))) + opForm(type, op),
  }),
  currency: () => ({
    title: t('Добро пожаловать в FinCompass', 'Welcome to FinCompass'),
    body: `<p class="lead">${t('Выбери основную валюту. Её можно поменять в любой момент, суммы пересчитаются.', 'Choose your main currency. You can switch any time, amounts are converted.')}</p><div class="pick">${Money.CURRENCIES.map(c => `<button data-act="start" data-v="${c}"><b>${SYMBOL[c]}</b><span>${t(...CURRENCY_NAMES[c])}</span></button>`).join('')}</div>${cloud() && !cloud().user ? `<p class="alt">${t('Уже есть аккаунт?', 'Already have an account?')} <button type="button" class="link" data-act="login">${t('Войти', 'Sign in')}</button></p>` : ''}`,
  }),
  fund: g => ({
    title: g.name,
    body: `<p class="lead">${t('Накоплено', 'Saved')} ${fmt(Money.goalSaved(g, S.data.ops, S.rates), g.cur)} ${t('из', 'of')} ${fmt(g.amt, g.cur)}</p>
      <form class="form f-fund" data-form="fund" data-id="${esc(g.id)}">${field(t('Сумма', 'Amount'), amtInput())}${curField(g.cur)}
      <button class="btn primary" name="dir" value="1">${icon('plus')}${t('Внести', 'Add')}</button><button class="btn" name="dir" value="-1">${icon('minus')}${t('Снять', 'Withdraw')}</button></form>`,
  }),
  reset: () => ({
    title: t('Очистить все данные?', 'Clear all data?'),
    body: `<p class="lead">${t('Все операции, лимиты, цели и свои категории будут удалены без возможности восстановления.', 'All transactions, limits, goals and custom categories will be permanently deleted.')}${cloud()?.user ? ' ' + t('Из облака и на других устройствах тоже.', 'In the cloud and on your other devices too.') : ''}</p><p class="err" data-err hidden role="alert"></p><div class="acts"><button class="btn" data-act="close">${t('Отмена', 'Cancel')}</button><button class="btn red" data-act="wipe">${icon('trash')}${t('Очистить всё', 'Clear all')}</button></div>`,
  }),
  menu: () => ({ title: t('Меню', 'Menu'), body: nav() + settings() }),
  ...accountDialogs,
};

return { dashboard, income, expenses, history, budget, goals, reports, tips, convert, ai, shell, found, dialogs, showAccount };
})();
