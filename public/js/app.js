import * as money from './money.js';
import { store, save, savePrefs, loadRates, showDemo, emptyState, newId, today } from './store.js';
import { demoMonth } from './demo.js';
import { h, raw, icon, L, plural, fmt, fmt0, SYMBOL, monthName, dayName, toast } from './ui.js';
import { monthBars, paceLine, compass, rankBars } from './charts.js';
import { SYSTEM_PROMPT } from './prompt.js';

// Ключ OpenAI отозван. Когда появится новый, поставь false: чат снова пойдёт через сервер.
const CHAT_OFF = true;

const $ = (s, root = document) => root.querySelector(s);
const view = $('#view');
const dlg = $('#dlg');

// ── Справочники ────────────────────────────────────────────
const EXP_CATS = {
  Продукты: ['Groceries', 'shopping-cart'], Транспорт: ['Transport', 'car'], Жильё: ['Housing', 'house-line'],
  Развлечения: ['Fun', 'game-controller'], Здоровье: ['Health', 'first-aid-kit'], Образование: ['Education', 'graduation-cap'], Другое: ['Other', 'package'],
};
const INC_CATS = {
  Зарплата: ['Salary', 'briefcase'], Подработка: ['Freelance', 'wrench'], Инвестиции: ['Investments', 'trend-up'], Подарок: ['Gift', 'gift'], Другое: ['Other', 'package'],
};
const CAT_ICONS = ['tag', 'coffee', 'airplane-tilt', 'paw-print', 't-shirt', 'barbell', 'gift', 'wrench'];
const CURRENCY_NAMES = { BYN: ['Белорусский рубль', 'Belarusian ruble'], USD: ['Доллар США', 'US dollar'], EUR: ['Евро', 'Euro'], RUB: ['Российский рубль', 'Russian ruble'] };

const catInfo = c => EXP_CATS[c] || INC_CATS[c];
const catName = c => (c === 'Цели' ? L('Цели', 'Goals') : catInfo(c) ? L(c, catInfo(c)[0]) : c);
const catIcon = c => (c === 'Цели' ? 'target' : catInfo(c)?.[1] || store.data.cats.find(x => x.name === c)?.icon || 'tag');
const expCats = () => [...Object.keys(EXP_CATS), ...store.data.cats.map(c => c.name)];

const PAGES = {
  dashboard: ['squares-four', 'Обзор', 'Overview'],
  income: ['arrow-down-left', 'Доходы', 'Income'],
  expenses: ['arrow-up-right', 'Расходы', 'Expenses'],
  history: ['clock-counter-clockwise', 'История', 'History'],
  budget: ['wallet', 'Бюджет', 'Budget'],
  goals: ['target', 'Цели', 'Goals'],
  reports: ['chart-bar', 'Отчёты', 'Reports'],
  tips: ['lightbulb', 'Советы', 'Tips'],
  convert: ['arrows-left-right', 'Конвертер', 'Converter'],
  ai: ['chat-circle-text', 'AI-чат', 'AI chat'],
};

// ── Состояние экрана ───────────────────────────────────────
const ui = {
  page: 'dashboard',
  month: store.data.demo ? demoMonth(today()) : money.monthOf(today()),
  range: 6,
  report: 'month',
  filters: { sort: 'date-d' },
  conv: { from: 'USD', to: 'BYN', amt: '100' },
  angle: -120,
  limit: 60,
};
const target = (cur = store.data.cur) => ({ cur, rates: store.rates });
const thisMonth = () => money.monthOf(today());

function commit(change) {
  change(store.data);
  if (!save()) toast(L('Браузер не даёт сохранить данные', 'The browser blocked saving'));
  render();
}
/** Удаление без «вы уверены?»: действие сразу, и рядом кнопка «Вернуть». */
function remove(text, change) {
  const before = structuredClone(store.data);
  commit(change);
  toast(text, { label: L('Вернуть', 'Undo'), run: () => { store.data = before; save(); render(); } });
}

// ── Общие куски ────────────────────────────────────────────
const head = (title, right = '') => h`<header class="head"><h1>${title}</h1>${right}</header>`;
const empty = (text, action = '') => h`<div class="empty"><p>${text}</p>${action}</div>`;
const field = (label, control, cls = '') => h`<label class="field ${cls}"><span>${label}</span>${control}</label>`;
const options = (list, value, name = x => x) => list.map(v => h`<option value="${v}" ${v === value ? 'selected' : ''}>${name(v)}</option>`);
const curSelect = (value, name = 'cur') => h`<select name="${name}" aria-label="${L('Валюта', 'Currency')}">${options(money.CURRENCIES, value)}</select>`;
const amountField = (label, amt = '', cur = store.data.cur) => field(label, h`<span class="amount"><input name="amt" inputmode="decimal" autocomplete="off" placeholder="0" required value="${amt}">${curSelect(cur)}</span>`, 'wide');
const segmented = (act, items, value) => h`<div class="seg" role="group">${items.map(([v, text]) => h`<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${text}</button>`)}</div>`;
const catLabel = c => h`${icon(catIcon(c))}<span>${catName(c)}</span>`;

function opRow(o, actions) {
  const positive = o.type === 'inc' || (o.type === 'goal' && o.amt < 0);
  const title = o.type === 'goal' ? (o.amt > 0 ? L('В цель', 'To goal') : L('Из цели', 'From goal')) : catName(o.cat);
  const own = `${positive ? '+' : '−'}${fmt(Math.abs(o.amt), o.cur)}`;
  return h`<li class="op">
    <span class="op-ic ${o.type}">${icon(o.type === 'goal' ? 'target' : catIcon(o.cat))}</span>
    <span class="op-main"><b>${title}</b>${o.note ? h`<small>${o.note}</small>` : ''}</span>
    <span class="op-sum ${positive ? 'plus' : ''}">${own}${o.cur !== store.data.cur ? h`<small>≈ ${fmt(money.convert(Math.abs(o.amt), o.cur, store.data.cur, store.rates))}</small>` : ''}</span>
    ${actions ? h`<span class="op-act">
      ${o.type === 'goal' ? '' : h`<button class="ghost" data-act="edit" data-id="${o.id}" aria-label="${L('Изменить', 'Edit')}: ${title}">${icon('pencil-simple')}</button>`}
      <button class="ghost" data-act="del-op" data-id="${o.id}" aria-label="${L('Удалить', 'Delete')}: ${title}">${icon('trash')}</button>
    </span>` : ''}
  </li>`;
}
function opList(ops, actions) {
  const days = new Map();
  for (const o of ops) days.set(o.date, [...(days.get(o.date) || []), o]);
  const year = today().slice(0, 4);
  return [...days].map(([date, list]) => h`<section class="day"><h3>${dayName(date, date.startsWith(year) ? undefined : { day: 'numeric', month: 'long', year: 'numeric' })}</h3><ul>${list.map(o => opRow(o, actions))}</ul></section>`);
}

/** Без заголовков по дням: дата стоит в строке. */
const flatList = (ops, actions) => h`<ul>${ops.map(o => opRow({ ...o, note: [dayName(o.date), o.note].filter(Boolean).join(', ') }, actions))}</ul>`;

function opForm(type, op) {
  const cats = type === 'inc' ? Object.keys(INC_CATS) : expCats();
  if (op && !cats.includes(op.cat)) cats.push(op.cat);
  return h`<form class="form" data-form="op" data-type="${type}" data-id="${op?.id}">
    ${amountField(L('Сумма', 'Amount'), op ? String(op.amt).replace('.', L(',', '.')) : '', op?.cur)}
    <fieldset class="wide cats"><legend>${type === 'inc' ? L('Источник', 'Source') : L('Категория', 'Category')}</legend>
      ${cats.map((c, i) => h`<label class="cat"><input type="radio" name="cat" value="${c}" ${(op ? op.cat === c : i === 0) ? 'checked' : ''}>${catLabel(c)}</label>`)}
    </fieldset>
    ${field(L('Дата', 'Date'), h`<input type="date" name="date" required value="${op?.date || today()}">`)}
    ${field(L('Комментарий', 'Note'), h`<input name="note" maxlength="120" value="${op?.note}" placeholder="${L('Необязательно', 'Optional')}">`)}
    <button class="btn primary wide">${op ? L('Сохранить', 'Save') : type === 'inc' ? L('Добавить доход', 'Add income') : L('Добавить расход', 'Add expense')}</button>
  </form>`;
}

// ── Страницы ───────────────────────────────────────────────
const pages = {
  dashboard() {
    const { ops, budgets, cur } = store.data;
    const to = target();
    const month = money.inMonth(ops, ui.month);
    const now = money.totals(month, to);
    const { free } = money.totals(ops, to);
    const current = ui.month === thisMonth();
    // Незаконченный месяц сравниваем с теми же днями прошлого, а не с целым.
    const prev = money.totals(money.inMonth(ops, money.shiftMonth(ui.month, -1)).filter(o => !current || money.dayOf(o.date) <= money.dayOf(today())), to);
    const rate = now.inc > 0 ? now.left / now.inc : null;
    const dial = compass(rate, ui.angle);
    ui.angle = dial.angle;
    const delta = (a, b) => (b > 0 ? h`<small>${a >= b ? '+' : '−'}${Math.round(Math.abs(a / b - 1) * 100)}% ${current ? L('к тем же дням прошлого месяца', 'vs same days last month') : L('к прошлому месяцу', 'vs previous month')}</small>` : '');
    const cats = money.byCategory(month, to);
    const days = money.daysInMonth(ui.month);
    const fc = current ? money.forecast(ops, today(), to) : null;
    const line = money.cumulative(ops, ui.month, current ? money.dayOf(today()) : days, to);
    const verdict = rate === null ? L('В этом месяце ещё нет доходов', 'No income yet this month')
      : rate < 0 ? L(`Потрачено на ${fmt0(-now.left)} больше дохода`, `Spent ${fmt0(-now.left)} more than earned`)
      : L(`Осталось ${Math.round(rate * 100)}% дохода`, `${Math.round(rate * 100)}% of income kept`);
    const limits = Object.entries(budgets).map(([cat, l]) => ({ cat, l, s: money.budgetState(l, cat, ops, ui.month, store.rates) })).sort((a, b) => b.s.pct - a.s.pct).slice(0, 4);
    const chart = Array.from({ length: ui.range }, (_, i) => {
      const key = money.shiftMonth(thisMonth(), i - ui.range + 1);
      return { key, ...money.totals(money.inMonth(ops, key), to) };
    });
    const paceText = !fc ? h`<b>${fmt0(line.at(-1))}</b> ${L('потрачено за месяц', 'spent in the month')}`
      : fc.total === null ? L('Для прогноза нужна хотя бы неделя расходов', 'A forecast needs at least a week of spending')
      : h`<b>≈ ${fmt0(fc.total)}</b> ${L('к концу месяца', 'by the end of the month')}`;
    const basis = !fc || fc.total === null ? '' : fc.basis === 'history'
      ? L(`Уже потрачено плюс обычные траты после ${money.dayOf(today())}-го числа. Считаем по ${fc.months === 1 ? 'прошлому месяцу' : `${fc.months} прошлым месяцам`}.`, `Spent so far plus what you usually spend after this day, based on ${fc.months} past month${fc.months > 1 ? 's' : ''}.`)
      : L('По темпу трат этого месяца. Когда накопится история, прогноз станет точнее.', 'Based on this month’s pace. It gets better with history.');
    const whole = fmt(Math.trunc(free), cur, { digits: 0 });

    return h`
    <header class="head"><h1>${L('Обзор', 'Overview')}</h1>
      <div class="month">
        <button class="ghost" data-act="month" data-v="-1" aria-label="${L('Предыдущий месяц', 'Previous month')}">${icon('caret-left')}</button>
        <span aria-live="polite">${monthName(ui.month)}</span>
        <button class="ghost" data-act="month" data-v="1" ${current ? 'disabled' : ''} aria-label="${L('Следующий месяц', 'Next month')}">${icon('caret-right')}</button>
      </div>
      <button class="btn primary add" data-act="new">${icon('plus')}${L('Операция', 'Add entry')}</button>
    </header>

    <section class="hero">
      <div class="hero-sum">
        <p>${L('Свободные деньги', 'Free money')}</p>
        <strong class="big" data-count="${Math.trunc(free)}">${whole}</strong>
        <dl class="flow">
          <div><dt><i class="key inc"></i>${L('Доходы', 'Income')}</dt><dd>${fmt0(now.inc)}${delta(now.inc, prev.inc)}</dd></div>
          <div><dt><i class="key exp"></i>${L('Расходы', 'Expenses')}</dt><dd>${fmt0(now.exp)}${delta(now.exp, prev.exp)}</dd></div>
          <div><dt><i class="key goal"></i>${L('Отложено на цели', 'Put into goals')}</dt><dd>${fmt0(now.goal)}</dd></div>
        </dl>
      </div>
      <figure class="hero-dial">${dial.svg}<figcaption>${verdict}</figcaption></figure>
    </section>

    <div class="split">
      <section class="panel"><div class="panel-head"><h2>${L('Доходы и расходы', 'Income and expenses')}</h2>${segmented('range', [[6, L('6 месяцев', '6 months')], [12, L('Год', 'Year')]], ui.range)}</div>
        <div class="plot" data-plot="months"></div>
        <p class="legend"><span><i class="key inc"></i>${L('Доходы', 'Income')}</span><span><i class="key exp"></i>${L('Расходы', 'Expenses')}</span></p>
        <table class="sr"><caption>${L('Доходы и расходы', 'Income and expenses')}</caption>${chart.map(r => h`<tr><th>${monthName(r.key)}</th><td>${fmt(r.inc)}</td><td>${fmt(r.exp)}</td></tr>`)}</table>
      </section>
      <section class="panel"><div class="panel-head"><h2>${L('На что ушло', 'Where it went')}</h2></div>
        ${cats.length ? rankBars(cats.slice(0, 7), now.exp, catName) : empty(L('В этом месяце расходов нет', 'No expenses this month'))}
      </section>
    </div>

    <div class="split even">
      <section class="panel"><div class="panel-head"><h2>${current ? L('Прогноз расходов', 'Spending forecast') : L('Расходы по дням', 'Spending by day')}</h2></div>
        <p class="lead">${paceText}</p>
        <div class="plot" data-plot="pace"></div>
        ${basis ? h`<p class="note">${basis}</p>` : ''}
      </section>
      <section class="panel"><div class="panel-head"><h2>${L('Лимиты', 'Limits')}</h2><a href="#/budget">${L('Все лимиты', 'All limits')}</a></div>
        ${limits.length ? h`<ul class="limits">${limits.map(limitRow)}</ul>` : empty(L('Поставь лимит, и он будет виден здесь', 'Set a limit to see it here'))}
      </section>
    </div>

    <section class="panel"><div class="panel-head"><h2>${L('Последние операции', 'Recent entries')}</h2><a href="#/history">${L('Вся история', 'Full history')}</a></div>
      ${month.length ? flatList(money.filterOps(month, { rates: store.rates }).slice(0, 6)) : empty(L('За этот месяц записей нет', 'Nothing recorded this month'), h`<button class="btn" data-act="new">${L('Добавить операцию', 'Add entry')}</button>`)}
    </section>`;
  },

  income: () => entryPage('inc', L('Доходы', 'Income'), L('Последние доходы', 'Recent income')),
  expenses: () => entryPage('exp', L('Расходы', 'Expenses'), L('Последние расходы', 'Recent expenses')),

  history() {
    const f = ui.filters;
    const cats = [...new Set(store.data.ops.map(o => o.cat))];
    return h`${head(L('История', 'History'))}
    <form class="filters" data-form="filters">
      <label class="search">${icon('magnifying-glass')}<input type="search" name="q" value="${f.q}" placeholder="${L('Поиск', 'Search')}" aria-label="${L('Поиск', 'Search')}"></label>
      <select name="type" aria-label="${L('Тип', 'Type')}">${options(['', 'inc', 'exp', 'goal'], f.type || '', v => ({ '': L('Все типы', 'All types'), inc: L('Доходы', 'Income'), exp: L('Расходы', 'Expenses'), goal: L('Цели', 'Goals') })[v])}</select>
      <select name="cat" aria-label="${L('Категория', 'Category')}">${options(['', ...cats], f.cat || '', c => (c ? catName(c) : L('Все категории', 'All categories')))}</select>
      <select name="sort" aria-label="${L('Порядок', 'Sort')}">${options(['date-d', 'date-a', 'amt-d', 'amt-a'], f.sort, v => ({ 'date-d': L('Сначала новые', 'Newest first'), 'date-a': L('Сначала старые', 'Oldest first'), 'amt-d': L('Сначала крупные', 'Largest first'), 'amt-a': L('Сначала мелкие', 'Smallest first') })[v])}</select>
      <div class="dates"><label>${L('с', 'from')} <input type="date" name="from" value="${f.from}"></label><label>${L('по', 'to')} <input type="date" name="to" value="${f.to}"></label></div>
    </form>
    <div id="found">${historyList()}</div>`;
  },

  budget() {
    const { budgets, ops, cats } = store.data;
    const rows = Object.entries(budgets).map(([cat, l]) => ({ cat, l, s: money.budgetState(l, cat, ops, thisMonth(), store.rates) }));
    return h`${head(L('Бюджет', 'Budget'), h`<span class="aside">${monthName(thisMonth())}</span>`)}
    <div class="split form-left list-first">
      <div>
        <section class="panel"><h2>${L('Новый лимит', 'New limit')}</h2>
          <form class="form" data-form="budget">
            ${amountField(L('Не больше, в месяц', 'Monthly maximum'))}
            ${field(L('Категория', 'Category'), h`<select name="cat">${options(expCats(), '', catName)}</select>`, 'wide')}
            <button class="btn primary wide">${L('Поставить лимит', 'Set limit')}</button>
          </form></section>
        <section class="panel"><h2>${L('Свои категории', 'Custom categories')}</h2>
          <form class="form" data-form="cat">
            ${field(L('Название', 'Name'), h`<input name="name" required maxlength="24">`, 'wide')}
            <fieldset class="wide cats icons"><legend>${L('Значок', 'Icon')}</legend>${CAT_ICONS.map((n, i) => h`<label class="cat"><input type="radio" name="icon" value="${n}" aria-label="${n}" ${i ? '' : 'checked'}>${icon(n)}</label>`)}</fieldset>
            <button class="btn wide">${L('Добавить категорию', 'Add category')}</button>
          </form>
          ${cats.length ? h`<ul class="own">${cats.map(c => h`<li>${catLabel(c.name)}<button class="ghost" data-act="del-cat" data-id="${c.name}" aria-label="${L('Удалить', 'Delete')}: ${c.name}">${icon('trash')}</button></li>`)}</ul>` : ''}
        </section>
      </div>
      <section class="panel"><h2>${L('Лимиты этого месяца', 'This month’s limits')}</h2>
        ${rows.length ? h`<ul class="limits full">${rows.map(r => limitRow(r, true))}</ul>` : empty(L('Лимитов пока нет. Начни с категории, где тратишь больше всего.', 'No limits yet. Start with the category you spend most on.'))}
      </section>
    </div>`;
  },

  goals() {
    const { goals, ops } = store.data;
    return h`${head(L('Цели', 'Goals'))}
    <div class="split form-left list-first">
      <section class="panel"><h2>${L('Новая цель', 'New goal')}</h2>
        <form class="form" data-form="goal">
          ${field(L('На что копишь', 'What for'), h`<input name="name" required maxlength="40">`, 'wide')}
          ${amountField(L('Сколько нужно', 'Target amount'))}
          ${field(L('Уже есть', 'Already saved'), h`<input name="base" inputmode="decimal" autocomplete="off" placeholder="0">`)}
          ${field(L('К какой дате', 'Due date'), h`<input type="date" name="due" min="${today()}">`)}
          <button class="btn primary wide">${L('Создать цель', 'Create goal')}</button>
        </form></section>
      <div>${goals.length ? goals.map(g => goalCard(g, ops)) : h`<section class="panel">${empty(L('Целей пока нет. Взносы не считаются расходами: деньги просто переходят в цель.', 'No goals yet. Contributions are not expenses: the money just moves into the goal.'))}</section>`}</div>
    </div>`;
  },

  reports() {
    const from = { week: money.shiftDay(today(), -6), month: thisMonth() + '-01', year: today().slice(0, 4) + '-01-01', all: '' }[ui.report];
    const ops = store.data.ops.filter(o => o.date >= from && o.date <= today());
    const to = target();
    const t = money.totals(ops, to);
    const cats = money.byCategory(ops, to);
    const biggest = money.filterOps(ops, { type: 'exp', sort: 'amt-d', rates: store.rates }).slice(0, 5);
    const weeks = ui.report === 'month' ? [0, 1, 2, 3, 4].map(w => ({ w, amt: money.totals(ops.filter(o => Math.floor((money.dayOf(o.date) - 1) / 7) === w), to).exp })).filter(x => x.amt > 0) : [];
    return h`${head(L('Отчёты', 'Reports'), segmented('report', [['week', L('7 дней', '7 days')], ['month', L('Месяц', 'Month')], ['year', L('Год', 'Year')], ['all', L('Всё время', 'All time')]], ui.report))}
    ${ops.length ? h`
      <dl class="totals"><div><dt>${L('Доходы', 'Income')}</dt><dd>${fmt0(t.inc)}</dd></div><div><dt>${L('Расходы', 'Expenses')}</dt><dd>${fmt0(t.exp)}</dd></div><div><dt>${L('Разница', 'Difference')}</dt><dd>${fmt(t.left, undefined, { digits: 0, sign: true })}</dd></div></dl>
      <div class="split even">
        <section class="panel"><h2>${L('По категориям', 'By category')}</h2>${cats.length ? rankBars(cats, t.exp, catName) : empty(L('Расходов нет', 'No expenses'))}</section>
        <div>${weeks.length ? h`<section class="panel"><h2>${L('По неделям', 'By week')}</h2>${rankBars(weeks.map(x => ({ cat: `${x.w * 7 + 1}–${Math.min(x.w * 7 + 7, money.daysInMonth(thisMonth()))} ${dayName(today(), { day: 'numeric', month: 'long' }).replace(/\d+/, '').trim()}`, amt: x.amt })), t.exp, x => x)}</section>` : ''}
        <section class="panel"><h2>${L('Самые крупные траты', 'Largest expenses')}</h2>${biggest.length ? flatList(biggest) : empty(L('Расходов нет', 'No expenses'))}</section></div>
      </div>` : h`<section class="panel">${empty(L('За этот период записей нет', 'Nothing recorded for this period'))}</section>`}`;
  },

  tips() {
    return h`${head(L('Советы', 'Tips'), h`<span class="aside">${monthName(ui.month)}</span>`)}
    <ul class="tips">${makeTips().map(t => h`<li class="${t.tone}"><span class="tip-ic">${icon(t.icon)}</span><div><h2>${t.title}</h2><p>${t.text}</p></div></li>`)}</ul>`;
  },

  convert() {
    const c = ui.conv;
    const amt = money.parseAmount(c.amt);
    const side = (which, value) => h`<div class="conv-side"><input data-conv="${which}" inputmode="decimal" autocomplete="off" value="${value}" aria-label="${which === 'from' ? L('Отдаёшь', 'You give') : L('Получаешь', 'You get')}">
      <select data-conv-cur="${which}" aria-label="${L('Валюта', 'Currency')}">${options(money.CURRENCIES, c[which], x => `${x}, ${L(...CURRENCY_NAMES[x])}`)}</select></div>`;
    return h`${head(L('Конвертер', 'Converter'))}
    <section class="panel conv">${side('from', c.amt)}
      <button class="btn round" data-act="swap" aria-label="${L('Поменять валюты местами', 'Swap currencies')}">${icon('arrows-left-right')}</button>
      ${side('to', amt ? convNumber(money.convert(amt, c.from, c.to, store.rates)) : '')}
    </section>
    <section class="panel"><div class="panel-head"><h2>${L('Курсы к белорусскому рублю', 'Rates to the Belarusian ruble')}</h2></div>
      <ul class="rates">${['USD', 'EUR', 'RUB'].map(x => { const unit = x === 'RUB' ? 100 : 1; return h`<li><span>${unit} ${x}</span><b>${(store.rates[x] * unit).toLocaleString(L('ru-RU', 'en-US'), { minimumFractionDigits: 4, maximumFractionDigits: 4 })} Br</b></li>`; })}</ul>
      <p class="note">${store.liveRates ? L('Курс open.er-api.com от', 'open.er-api.com rate of') : L('Нет связи, взят запасной курс от', 'Offline, using a backup rate of')} ${dayName(store.rates.date, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
    </section>`;
  },

  ai() {
    return h`${head(L('AI-чат', 'AI chat'))}
    <section class="panel chat">
      <div class="chat-head">${icon('chat-circle-text')}<div><b>FinCompass Assistant</b><small>GPT-4o-mini</small></div></div>
      ${CHAT_OFF ? h`<div class="off" role="note">${icon('key')}<p><b>${L('Чат сейчас не работает', 'The chat is off right now')}</b> ${L('Ключ OpenAI отозван, поэтому помощник не отвечает. Всё остальное в приложении работает.', 'The OpenAI key was revoked, so the assistant can’t reply. Everything else in the app works.')}</p></div>` : ''}
      <div class="chat-log" id="log" aria-live="polite">${chat.map(bubble)}</div>
      <form class="chat-form" data-form="chat"><textarea name="text" rows="1" maxlength="2000" placeholder="${L('Спроси о своих финансах', 'Ask about your finances')}" aria-label="${L('Сообщение', 'Message')}"></textarea><button class="btn primary round" aria-label="${L('Отправить', 'Send')}">${icon('paper-plane-tilt')}</button></form>
    </section>`;
  },
};

function entryPage(type, title, recent) {
  const list = money.filterOps(store.data.ops, { type, rates: store.rates }).slice(0, 12);
  return h`${head(title)}<div class="split form-left">
    <section class="panel"><h2>${type === 'inc' ? L('Новый доход', 'New income') : L('Новый расход', 'New expense')}</h2>${opForm(type)}</section>
    <section class="panel"><h2>${recent}</h2>${list.length ? opList(list, true) : empty(L('Пока ничего нет. Первая запись появится здесь.', 'Nothing yet. Your first entry will appear here.'))}</section>
  </div>`;
}

function limitRow({ cat, l, s }, full) {
  const text = s.level === 'over' ? L(`Перерасход ${fmt0(-s.left, l.cur)}`, `${fmt0(-s.left, l.cur)} over`) : L(`Осталось ${fmt0(s.left, l.cur)}`, `${fmt0(s.left, l.cur)} left`);
  return h`<li class="limit ${s.level}">
    <span class="limit-name">${catLabel(cat)}</span><span class="limit-sum">${fmt0(s.spent, l.cur)} <small>${L('из', 'of')} ${fmt0(l.amt, l.cur)}</small></span>
    <span class="track"><i style="width:${Math.min(100, s.pct)}%"></i></span>
    <span class="limit-note">${s.level === 'ok' ? '' : icon('warning')}${text}</span>
    ${full === true ? h`<button class="ghost" data-act="del-budget" data-id="${cat}" aria-label="${L('Удалить лимит', 'Delete limit')}: ${catName(cat)}">${icon('trash')}</button>` : ''}
  </li>`;
}

function goalCard(g, ops) {
  const saved = money.goalSaved(g, ops, store.rates);
  const pct = Math.min(100, Math.max(0, (saved / g.amt) * 100));
  const rest = g.amt - saved;
  let plan = '';
  if (rest <= 0) plan = L('Цель достигнута', 'Goal reached');
  else if (g.due && g.due > today()) {
    const [y, m] = g.due.split('-').map(Number), [ty, tm] = today().split('-').map(Number);
    const months = Math.max(1, (y - ty) * 12 + m - tm);
    plan = L(`По ${fmt0(Math.ceil(rest / months), g.cur)} в месяц, чтобы успеть к ${dayName(g.due, { day: 'numeric', month: 'long', year: 'numeric' })}`, `${fmt0(Math.ceil(rest / months), g.cur)} a month to make it by ${dayName(g.due, { day: 'numeric', month: 'long', year: 'numeric' })}`);
  } else plan = g.due ? L(`Срок прошёл, осталось ${fmt0(rest, g.cur)}`, `Past due, ${fmt0(rest, g.cur)} to go`) : L(`Осталось ${fmt0(rest, g.cur)}`, `${fmt0(rest, g.cur)} to go`);
  return h`<section class="panel goal ${rest <= 0 ? 'done' : ''}">
    <div class="goal-top"><h2>${g.name}</h2><span class="goal-pct">${Math.floor(pct)}%</span></div>
    <p class="goal-sum"><b>${fmt0(saved, g.cur)}</b> ${L('из', 'of')} ${fmt0(g.amt, g.cur)}</p>
    <span class="track"><i style="width:${pct}%"></i></span>
    <div class="goal-foot"><p>${rest <= 0 ? icon('check') : ''}${plan}</p>
      <button class="btn" data-act="fund" data-id="${g.id}">${L('Пополнить', 'Add money')}</button>
      <button class="ghost" data-act="del-goal" data-id="${g.id}" aria-label="${L('Удалить цель', 'Delete goal')}: ${g.name}">${icon('trash')}</button></div>
  </section>`;
}

function historyList() {
  const list = money.filterOps(store.data.ops, { ...ui.filters, rates: store.rates });
  if (!list.length) return empty(store.data.ops.length ? L('По этим условиям ничего не нашлось', 'Nothing matches these filters') : L('История пока пустая', 'History is empty'), store.data.ops.length ? h`<button class="btn" data-act="clear-filters">${L('Сбросить фильтры', 'Clear filters')}</button>` : '');
  const shown = list.slice(0, ui.limit);
  const n = list.length;
  return h`<section class="panel"><p class="note count">${L(`${n} ${plural(n, 'операция', 'операции', 'операций')}`, `${n} entr${n === 1 ? 'y' : 'ies'}`)}</p>
    ${ui.filters.sort.startsWith('amt') ? flatList(shown, true) : opList(shown, true)}
    ${n > shown.length ? h`<button class="btn more" data-act="more">${L('Показать ещё', 'Show more')}</button>` : ''}</section>`;
}

function makeTips() {
  const { ops, budgets, goals } = store.data;
  if (!ops.length) return [{ icon: 'plus', tone: '', title: L('Начни с одной записи', 'Start with one entry'), text: L('Добавь доход и пару расходов, и здесь появятся советы по твоим цифрам.', 'Add income and a few expenses to get tips based on your numbers.') }];
  const tips = [];
  const to = target();
  const t = money.totals(money.inMonth(ops, ui.month), to);
  if (t.inc > 0) {
    const share = Math.round((t.exp / t.inc) * 100);
    const text = L(`Расходы: ${share}% дохода за месяц. `, `Spending is ${share}% of this month’s income. `);
    if (share < 70) tips.push({ icon: 'trend-up', tone: 'good', title: L('Хороший запас', 'Healthy margin'), text: text + L(`Свободно ${fmt0(t.left)}, часть можно сразу перевести в цель.`, `${fmt0(t.left)} is left, some of it could go to a goal.`) });
    else if (share <= 100) tips.push({ icon: 'warning', tone: 'warn', title: L('Запас небольшой', 'Thin margin'), text: text + L(`До нуля осталось ${fmt0(t.left)}.`, `${fmt0(t.left)} until zero.`) });
    else tips.push({ icon: 'warning', tone: 'bad', title: L('Расходы больше доходов', 'Spending exceeds income'), text: text + L(`Не хватает ${fmt0(-t.left)}. Начни с самой большой категории.`, `${fmt0(-t.left)} short. Start with the largest category.`) });
  }
  for (const [cat, l] of Object.entries(budgets)) {
    const s = money.budgetState(l, cat, ops, ui.month, store.rates);
    if (s.level === 'over') tips.push({ icon: catIcon(cat), tone: 'bad', title: L(`${catName(cat)}: лимит превышен`, `${catName(cat)}: over the limit`), text: L(`Потрачено ${fmt0(s.spent, l.cur)} при лимите ${fmt0(l.amt, l.cur)}. Перерасход ${fmt0(-s.left, l.cur)}.`, `Spent ${fmt0(s.spent, l.cur)} of ${fmt0(l.amt, l.cur)}, ${fmt0(-s.left, l.cur)} over.`) });
    if (s.level === 'near') tips.push({ icon: catIcon(cat), tone: 'warn', title: L(`${catName(cat)}: лимит почти исчерпан`, `${catName(cat)}: almost at the limit`), text: L(`Осталось ${fmt0(s.left, l.cur)} из ${fmt0(l.amt, l.cur)}.`, `${fmt0(s.left, l.cur)} of ${fmt0(l.amt, l.cur)} left.`) });
  }
  // Категория, которая сильнее всего выросла к среднему за три прошлых месяца.
  const now = money.byCategory(money.inMonth(ops, ui.month), to);
  const past = [1, 2, 3].map(n => money.byCategory(money.inMonth(ops, money.shiftMonth(ui.month, -n)), to)).filter(x => x.length);
  if (past.length >= 2) {
    const grown = now.map(c => ({ ...c, avg: past.reduce((s, m) => s + (m.find(x => x.cat === c.cat)?.amt || 0), 0) / past.length })).filter(c => c.avg > 0 && c.amt > c.avg * 1.15).sort((a, b) => b.amt - b.avg - (a.amt - a.avg))[0];
    if (grown) tips.push({ icon: catIcon(grown.cat), tone: 'warn', title: L(`${catName(grown.cat)}: больше обычного`, `${catName(grown.cat)}: above usual`), text: L(`${fmt0(grown.amt)} против ${fmt0(grown.avg)} в среднем за прошлые месяцы.`, `${fmt0(grown.amt)} against an average of ${fmt0(grown.avg)}.`) });
  }
  for (const g of goals) {
    const saved = money.goalSaved(g, ops, store.rates);
    if (saved >= g.amt) tips.push({ icon: 'check', tone: 'good', title: L(`Цель «${g.name}» достигнута`, `Goal “${g.name}” reached`), text: L('Можно тратить по назначению.', 'Time to use it.') });
    else if (saved >= g.amt * 0.7) tips.push({ icon: 'target', tone: 'good', title: L(`«${g.name}» уже близко`, `“${g.name}” is close`), text: L(`Осталось ${fmt0(g.amt - saved, g.cur)}.`, `${fmt0(g.amt - saved, g.cur)} to go.`) });
  }
  if (!goals.length) tips.push({ icon: 'target', tone: '', title: L('Поставь цель', 'Set a goal'), text: L('С конкретной суммой и датой видно, сколько откладывать каждый месяц.', 'An amount and a date show how much to put aside each month.') });
  if (!tips.length) tips.push({ icon: 'check', tone: 'good', title: L('Всё ровно', 'All steady'), text: L('В этом месяце ничего необычного.', 'Nothing unusual this month.') });
  return tips;
}
const convNumber = n => n.toLocaleString(L('ru-RU', 'en-US'), { maximumFractionDigits: 2, useGrouping: false });

// ── AI-чат ─────────────────────────────────────────────────
const chat = [];
const bubble = m => h`<p class="msg ${m.role}">${m.content}</p>`;
function financeContext() {
  const to = target();
  const t = money.totals(store.data.ops, to);
  return `\n\nTotal income: ${fmt(t.inc)}, total expenses: ${fmt(t.exp)}, free balance: ${fmt(t.free)}. Expenses by category: ${money.byCategory(store.data.ops, to).map(c => `${c.cat}: ${fmt(c.amt)}`).join(', ')}. Goals: ${store.data.goals.map(g => `${g.name} (${fmt(money.goalSaved(g, store.data.ops, store.rates), g.cur)} of ${fmt(g.amt, g.cur)})`).join(', ') || 'none'}. Reply in ${L('Russian', 'English')}.`;
}
async function sendChat(form) {
  const text = form.text.value.trim();
  if (!text || form.dataset.busy) return;
  form.reset();
  const push = m => { chat.push(m); const log = $('#log'); if (log) { log.insertAdjacentHTML('beforeend', bubble(m)); log.scrollTop = log.scrollHeight; } };
  push({ role: 'user', content: text });
  if (CHAT_OFF) return push({ role: 'error', content: L('Ответа не будет: ключ OpenAI отозван и чат отключён.', 'No reply: the OpenAI key was revoked and the chat is off.') });
  form.dataset.busy = '1';
  try {
    const messages = [{ role: 'system', content: SYSTEM_PROMPT + financeContext() }, ...chat.filter(m => m.role !== 'error').slice(-20)];
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
    if (!res.ok) throw new Error(res.status);
    push({ role: 'assistant', content: (await res.json()).choices[0].message.content });
  } catch { push({ role: 'error', content: L('Не получилось получить ответ. Попробуй ещё раз.', 'Couldn’t get a reply. Try again.') }); }
  delete form.dataset.busy;
}

// ── Каркас ─────────────────────────────────────────────────
const navLink = id => h`<a href="#/${id}" ${id === ui.page ? raw('aria-current="page"') : ''}>${icon(PAGES[id][0])}<span>${L(PAGES[id][1], PAGES[id][2])}</span></a>`;
const settings = () => h`<div class="settings">
  ${segmented('cur', money.CURRENCIES.map(c => [c, SYMBOL[c]]), store.data.cur)}
  <button data-act="lang">${icon('translate')}${L('English', 'Русский')}</button>
  <button data-act="theme">${icon(store.prefs.theme === 'dark' ? 'sun' : 'moon')}${store.prefs.theme === 'dark' ? L('Светлая тема', 'Light theme') : L('Тёмная тема', 'Dark theme')}</button>
  <button data-act="reset">${icon('trash')}${L('Удалить все данные', 'Delete all data')}</button>
</div>`;
const navBlock = () => h`<nav aria-label="${L('Разделы', 'Sections')}"><div>${['dashboard', 'income', 'expenses', 'history'].map(navLink)}</div><div>${['budget', 'goals', 'reports', 'tips', 'convert', 'ai'].map(navLink)}</div></nav>`;

function render() {
  document.documentElement.lang = store.prefs.lang;
  document.documentElement.dataset.theme = store.prefs.theme;
  $('meta[name=theme-color]').content = store.prefs.theme === 'dark' ? '#080c14' : '#eef2fa';
  $('#side').innerHTML = h`<a class="logo" href="#/dashboard"><img src="favicon.svg" width="34" height="34" alt=""><b>FinCompass</b></a>${navBlock()}${settings()}`;
  $('#tabs').innerHTML = h`${navLink('dashboard')}${navLink('history')}<button class="tab-add" data-act="new" aria-label="${L('Добавить операцию', 'Add entry')}">${icon('plus')}</button>${navLink('budget')}<button data-act="menu">${icon('dots-three-outline')}<span>${L('Ещё', 'More')}</span></button>`;
  $('#demo').innerHTML = store.data.demo ? h`<div class="demo"><p>${L('Это примерные данные', 'This is sample data')}<span>${L('. Всё можно нажимать и менять.', '. Feel free to change anything.')}</span></p><button data-act="own">${L('Вести свои финансы', 'Use my own data')}</button></div>` : '';
  view.innerHTML = pages[ui.page]();
  drawPlots();
}

function drawPlots() {
  for (const el of view.querySelectorAll('[data-plot]')) {
    const width = Math.floor(el.clientWidth);
    if (!width) continue;
    const { ops } = store.data;
    if (el.dataset.plot === 'months') {
      const rows = Array.from({ length: ui.range }, (_, i) => { const key = money.shiftMonth(thisMonth(), i - ui.range + 1); return { key, ...money.totals(money.inMonth(ops, key), target()) }; });
      el.innerHTML = rows.some(r => r.inc || r.exp) ? monthBars(rows, width, ui.month) : empty(L('График появится после первой записи', 'The chart appears after your first entry'));
    } else {
      const current = ui.month === thisMonth();
      const days = money.daysInMonth(ui.month);
      el.innerHTML = paceLine({ key: ui.month, days, line: money.cumulative(ops, ui.month, current ? money.dayOf(today()) : days, target()), total: current ? money.forecast(ops, today(), target()).total : null }, width);
    }
  }
}

function countUp() {
  const el = $('.big');
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const end = Number(el.dataset.count), t0 = performance.now();
  const tick = t => {
    if (!el.isConnected) return;
    const p = Math.min(1, Math.max(0, (t - t0) / 900));
    el.textContent = fmt0(Math.round(end * (1 - (1 - p) ** 4)));
    if (p < 1) requestAnimationFrame(tick);
  };
  tick(t0);
}

function route(first) {
  const id = location.hash.slice(2);
  ui.page = PAGES[id] ? id : 'dashboard';
  ui.limit = 60;
  if (ui.page === 'dashboard') ui.angle = -120;
  if (dlg.open) dlg.close();
  render();
  document.title = `${L(PAGES[ui.page][1], PAGES[ui.page][2])} · FinCompass`;
  scrollTo(0, 0);
  if (first !== true) view.focus({ preventScroll: true });
  if (ui.page === 'dashboard') countUp();
}

// ── Окна ───────────────────────────────────────────────────
function openDialog(title, body, cls = '') {
  dlg.className = cls;
  dlg.innerHTML = h`<div class="dlg-head"><h2 id="dlg-title">${title}</h2><button class="ghost" data-act="close" aria-label="${L('Закрыть', 'Close')}">${icon('x')}</button></div>${body}`;
  dlg.setAttribute('aria-labelledby', 'dlg-title');
  if (!dlg.open) dlg.showModal();
  if (matchMedia('(hover: hover)').matches) $('input[name=amt]', dlg)?.focus();
}
function openEntry(type = 'exp') {
  openDialog(L('Новая операция', 'New entry'), h`${segmented('entry-type', [['exp', L('Расход', 'Expense')], ['inc', L('Доход', 'Income')]], type)}${opForm(type)}`);
}
function openCurrency() {
  openDialog(L('В какой валюте считаем?', 'Which currency?'), h`<p class="note">${L('Валюту можно поменять в любой момент, суммы пересчитаются.', 'You can switch any time, amounts are converted.')}</p><div class="pick">${money.CURRENCIES.map(c => h`<button data-act="start" data-v="${c}"><b>${SYMBOL[c]}</b><span>${L(...CURRENCY_NAMES[c])}</span></button>`)}</div>`);
}
function openFund(id) {
  const g = store.data.goals.find(x => x.id === id);
  if (!g) return;
  openDialog(g.name, h`<p class="note">${L('Накоплено', 'Saved')} ${fmt(money.goalSaved(g, store.data.ops, store.rates), g.cur)} ${L('из', 'of')} ${fmt(g.amt, g.cur)}</p>
    <form class="form" data-form="fund" data-id="${id}">${amountField(L('Сумма', 'Amount'), '', g.cur)}
    <button class="btn" name="dir" value="-1">${L('Забрать', 'Withdraw')}</button><button class="btn primary" name="dir" value="1">${L('Пополнить', 'Add money')}</button></form>`);
}

// ── Действия по кнопкам ────────────────────────────────────
const actions = {
  new: () => openEntry(ui.page === 'income' ? 'inc' : 'exp'),
  'entry-type': b => openEntry(b.dataset.v),
  close: () => dlg.close(),
  menu: () => openDialog('FinCompass', h`${navBlock()}${settings()}`, 'sheet'),
  own: openCurrency,
  start(b) { store.data = emptyState(b.dataset.v); ui.month = thisMonth(); dlg.close(); save(); render(); openEntry('inc'); },
  sample() { showDemo(); ui.month = demoMonth(today()); dlg.close(); render(); },
  cur(b) { commit(d => { d.cur = b.dataset.v; }); if (dlg.open) actions.menu(); },
  lang() { store.prefs.lang = L('en', 'ru'); savePrefs(); dlg.close(); route(true); },
  theme() { store.prefs.theme = store.prefs.theme === 'dark' ? 'light' : 'dark'; savePrefs(); render(); if (dlg.open) actions.menu(); },
  reset: () => openDialog(L('Удалить все данные?', 'Delete all data?'), h`<p class="note">${L('Операции, лимиты, цели и свои категории сотрутся из этого браузера. Вернуть их не получится.', 'Entries, limits, goals and custom categories will be erased from this browser. This can’t be undone.')}</p>
    <div class="row"><button class="btn" data-act="sample">${L('Показать пример', 'Load sample data')}</button><button class="btn danger" data-act="wipe">${L('Удалить всё', 'Delete everything')}</button></div>`),
  wipe() { store.data = emptyState(store.data.cur); ui.month = thisMonth(); dlg.close(); save(); render(); toast(L('Данные удалены', 'Data deleted')); },
  month(b) { ui.month = money.shiftMonth(ui.month, Number(b.dataset.v)); render(); $(`[data-act=month][data-v="${b.dataset.v}"]`)?.focus(); },
  range(b) { ui.range = Number(b.dataset.v); render(); },
  report(b) { ui.report = b.dataset.v; render(); },
  more() { ui.limit += 60; $('#found').innerHTML = historyList(); },
  'clear-filters'() { ui.filters = { sort: 'date-d' }; render(); },
  edit(b) { const op = store.data.ops.find(o => o.id === b.dataset.id); if (op) openDialog(op.type === 'inc' ? L('Изменить доход', 'Edit income') : L('Изменить расход', 'Edit expense'), opForm(op.type, op)); },
  'del-op': b => remove(L('Операция удалена', 'Entry deleted'), d => { d.ops = d.ops.filter(o => o.id !== b.dataset.id); }),
  'del-budget': b => remove(L('Лимит удалён', 'Limit deleted'), d => { delete d.budgets[b.dataset.id]; }),
  'del-cat': b => remove(L('Категория удалена, старые записи остались', 'Category deleted, past entries kept'), d => { d.cats = d.cats.filter(c => c.name !== b.dataset.id); delete d.budgets[b.dataset.id]; }),
  'del-goal': b => remove(L('Цель удалена, взносы вернулись в свободные деньги', 'Goal deleted, contributions are free money again'), d => { d.goals = d.goals.filter(g => g.id !== b.dataset.id); d.ops = d.ops.filter(o => o.goalId !== b.dataset.id); }),
  fund: b => openFund(b.dataset.id),
  swap() { const c = ui.conv; [c.from, c.to] = [c.to, c.from]; render(); },
};

// ── Формы ──────────────────────────────────────────────────
function amountOf(form) {
  const input = form.elements.amt;
  const amt = money.parseAmount(input.value);
  input.setCustomValidity(amt ? '' : L('Введи сумму больше нуля, например 25,50', 'Enter an amount above zero, e.g. 25.50'));
  if (!amt) input.reportValidity();
  return amt;
}
const forms = {
  op(form) {
    const amt = amountOf(form);
    if (!amt) return;
    const e = form.elements;
    const value = { type: form.dataset.type, amt, cur: e.cur.value, cat: e.cat.value, date: e.date.value, note: e.note.value.trim() };
    const id = form.dataset.id;
    commit(d => { if (id) Object.assign(d.ops.find(o => o.id === id), value); else d.ops.push({ id: newId(), ...value }); });
    if (dlg.open) dlg.close();
    toast(id ? L('Сохранено', 'Saved') : `${value.type === 'inc' ? L('Доход записан', 'Income added') : L('Расход записан', 'Expense added')}: ${fmt(amt, value.cur)}`);
  },
  budget(form) {
    const amt = amountOf(form);
    if (amt) { const cat = form.elements.cat.value, cur = form.elements.cur.value; commit(d => { d.budgets[cat] = { amt, cur }; }); toast(L('Лимит сохранён', 'Limit saved')); }
  },
  cat(form) {
    const name = form.elements.name.value.trim();
    if (!name) return;
    if ([...expCats(), 'Цели'].some(c => c.toLowerCase() === name.toLowerCase())) return toast(L('Такая категория уже есть', 'This category already exists'));
    const ic = form.elements.icon.value;
    commit(d => { d.cats.push({ name, icon: ic }); });
    toast(L('Категория добавлена', 'Category added'));
  },
  goal(form) {
    const amt = amountOf(form);
    const e = form.elements, name = e.name.value.trim();
    if (!amt || !name) return;
    const goal = { id: newId(), name, amt, cur: e.cur.value, base: money.parseAmount(e.base.value) || 0, due: e.due.value };
    commit(d => { d.goals.push(goal); });
    toast(L('Цель создана', 'Goal created'));
  },
  fund(form, submitter) {
    const amt = amountOf(form);
    const g = store.data.goals.find(x => x.id === form.dataset.id);
    if (!amt || !g) return;
    const cur = form.elements.cur.value, dir = Number(submitter?.value || 1);
    if (dir < 0 && money.convert(amt, cur, g.cur, store.rates) > money.goalSaved(g, store.data.ops, store.rates) + 0.005) return toast(L('В цели столько нет', 'The goal doesn’t have that much'));
    commit(d => { d.ops.push({ id: newId(), type: 'goal', amt: amt * dir, cur, cat: 'Цели', date: today(), note: g.name, goalId: g.id }); });
    dlg.close();
    toast(dir > 0 ? L('Цель пополнена', 'Money added') : L('Деньги вернулись в свободные', 'Money is free again'));
  },
  chat: form => sendChat(form),
  filters() {},
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) return actions[b.dataset.act]?.(b);
  if (e.target === dlg) return dlg.close();
  const col = e.target.closest('[data-month]');
  if (col && matchMedia('(hover: hover)').matches) { ui.month = col.dataset.month; tip.hidden = true; render(); }
});
document.addEventListener('submit', e => {
  const name = e.target.dataset.form;
  if (!forms[name]) return;
  e.preventDefault();
  forms[name](e.target, e.submitter);
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.name === 'amt') el.setCustomValidity('');
  if (el.form?.dataset.form === 'filters') { ui.filters[el.name] = el.value; ui.limit = 60; $('#found').innerHTML = historyList(); }
  if (el.dataset.conv) {
    const c = ui.conv, from = el.dataset.conv === 'from', amt = money.parseAmount(el.value);
    const other = amt ? convNumber(from ? money.convert(amt, c.from, c.to, store.rates) : money.convert(amt, c.to, c.from, store.rates)) : '';
    $(`[data-conv=${from ? 'to' : 'from'}]`).value = other;
    c.amt = from ? el.value : other;
  }
  if (el.dataset.convCur) { ui.conv[el.dataset.convCur] = el.value; render(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('.chat-form textarea')) { e.preventDefault(); e.target.form.requestSubmit(); }
});

// Подсказка у графиков
const tip = $('#tip');
document.addEventListener('pointermove', e => {
  const el = e.target.closest?.('[data-tip]');
  tip.hidden = !el;
  if (!el) return;
  tip.textContent = el.dataset.tip;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.transform = `translate(${Math.min(innerWidth - width - 8, Math.max(8, e.clientX - width / 2))}px, ${Math.max(8, e.clientY - height - 14)}px)`;
});

let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawPlots, 100); });
addEventListener('hashchange', route);
route(true);
// Курсы приходят позже первой отрисовки. Не перерисовываем, если человек уже заполняет форму.
loadRates().then(() => { if (!view.contains(document.activeElement) || document.activeElement === view) render(); });
