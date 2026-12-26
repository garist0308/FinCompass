// Состояние, хранение, форматы и общие помощники. Глобальные имена использует остальной код.

// \ue901: официальный знак белорусского рубля из шрифта BYN (css/fonts.css). В Юникоде его пока нет,
// поэтому там, где шрифта нет (буфер обмена, чтение вслух, запрос к ИИ), plain() ставит «BYN».
const SYMBOL = { BYN: '\ue901', USD: '$', EUR: '€', RUB: '₽' };
const plain = s => String(s).replaceAll(SYMBOL.BYN, 'BYN');
const CURRENCY_NAMES = { BYN: ['Белорусский рубль', 'Belarusian ruble'], USD: ['Доллар США', 'US dollar'], EUR: ['Евро', 'Euro'], RUB: ['Российский рубль', 'Russian ruble'] };
const EXP_CATS = {
  Продукты: ['Groceries', 'shopping-cart-duotone', 1], Транспорт: ['Transport', 'car-duotone', 2], Жильё: ['Housing', 'house-line-duotone', 3],
  Развлечения: ['Fun', 'game-controller-duotone', 4], Здоровье: ['Health', 'first-aid-kit-duotone', 5], Образование: ['Education', 'graduation-cap-duotone', 6], Другое: ['Other', 'package-duotone', 7],
};
const INC_CATS = {
  Зарплата: ['Salary', 'briefcase-duotone', 1], Подработка: ['Freelance', 'wrench-duotone', 2], Инвестиции: ['Investments', 'trend-up-duotone', 3], Подарок: ['Gift', 'gift-duotone', 4], Другое: ['Other', 'package-duotone', 7],
};

const todayISO = () => Money.isoDate(new Date());
/** Всегда uuid: с таким же номером запись хранится в облаке. */
function newId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = c?.getRandomValues ? c.getRandomValues(new Uint8Array(16)) : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}
const emptyData = cur => ({ cur, ops: [], goals: [], budgets: {}, cats: [] });

// ── Пример для ссылки ?demo ───────────────────────────────
// Восемь месяцев до сегодняшнего дня. Зерно случайности постоянное: картинка у всех одна.
// Зарплата, жильё и первые покупки стоят на 1-е число, поэтому обзор не пустой и в начале месяца.
function demoData(today) {
  let seed = 20261;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const regular = [
    ['Жильё', 1, 610, 'Квартира и коммуналка'],
    ['Транспорт', 1, 74, 'Проездной'],
    ['Образование', 8, 120, 'Курс английского'],
  ];
  const daily = [
    ['Продукты', [1, 5, 9, 13, 17, 21, 25, 29], 34, 82, ['Рынок', 'Магазин у дома', 'Закупка на неделю']],
    ['Кафе', [4, 11, 18, 24, 27], 12, 38, ['Кофе с собой', 'Обед', 'Пицца с друзьями']],
    ['Развлечения', [7, 20], 25, 80, ['Кино', 'Концерт']],
    ['Транспорт', [12, 23], 9, 26, ['Такси']],
    ['Здоровье', [15], 28, 90, ['Аптека']],
    ['Другое', [19], 30, 140, ['Подарок', 'Для дома']],
  ];
  const ops = [];
  const add = (type, cat, key, day, amt, note, extra) => {
    const d = String(Math.min(day, Money.daysInMonth(key))).padStart(2, '0');
    ops.push({ id: 'demo' + ops.length, type, amt, cur: 'BYN', cat, date: `${key}-${d}`, note, ...extra });
  };
  const month = Money.monthOf(today);
  for (let back = 7; back >= 0; back--) {
    const key = Money.shiftMonth(month, -back);
    add('inc', 'Зарплата', key, 1, back < 4 ? 2200 : 1980, '');
    if (back % 2 === 0) add('inc', 'Подработка', key, 14, 120 + 20 * (back % 3), 'Сайт для кофейни', { cur: 'USD' });
    for (const [cat, day, amt, note] of regular) add('exp', cat, key, day, amt, note);
    for (const [cat, days, min, max, notes] of daily) {
      for (const day of days) add('exp', cat, key, day, Math.round((min + rnd() * (max - min)) * 10) / 10, notes[Math.floor(rnd() * notes.length)]);
    }
    add('goal', 'Цели', key, 2, 260, 'Ноутбук', { goalId: 'demo-laptop' });
    if (back < 5) add('goal', 'Цели', key, 16, 50, 'Поездка в Грузию', { goalId: 'demo-trip', cur: 'USD' });
  }
  return {
    cur: 'BYN',
    ops: ops.filter(o => o.date <= today),
    goals: [
      { id: 'demo-laptop', name: 'Ноутбук', amt: 3400, cur: 'BYN', base: 300, due: Money.shiftMonth(month, 4) + '-01' },
      { id: 'demo-trip', name: 'Поездка в Грузию', amt: 900, cur: 'USD', base: 0, due: Money.shiftMonth(month, 8) + '-01' },
    ],
    budgets: { Продукты: { amt: 520, cur: 'BYN' }, Кафе: { amt: 130, cur: 'BYN' }, Развлечения: { amt: 150, cur: 'BYN' }, Транспорт: { amt: 140, cur: 'BYN' } },
    cats: [{ name: 'Кафе', icon: 'coffee-duotone' }],
  };
}

// ── Порядок ────────────────────────────────────────────────
/**
 * Операции стоят по времени создания (at, миллисекунды), поэтому порядок внутри дня одинаков на всех устройствах.
 * Операция без at новая: ставим её в конец. Если at нет ни у одной, это старые записи: сохраняем их порядок.
 */
function arrange(data) {
  const { ops } = data, bare = ops.filter(o => !Number.isSafeInteger(o.at));
  let last = Date.now() - bare.length;
  if (bare.length) for (const o of ops) if (o.at > last) last = o.at;
  for (const o of bare) o.at = ++last;
  ops.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return data;
}

// ── Слияние ────────────────────────────────────────────────
/** Одинаковы ли строки. Время создания не правка: его могли назначить старой записи два устройства сразу. */
const sameRow = (a, b) => {
  if (!a || !b) return a === b;
  const flat = x => JSON.stringify(Object.keys(x).filter(k => k !== 'at' && x[k] !== undefined).sort().map(k => [k, x[k]]));
  return flat(a) === flat(b);
};
/**
 * Трёхстороннее слияние: base общий предок (или null), local наше, remote чужое.
 * Изменила одна сторона: берём её. Изменили обе: наше. Удалила одна, а другая не трогала: удаляем, а если правила, запись остаётся.
 */
function mergeData(base, local, remote) {
  const b = base || emptyData('BYN');
  const by = (list, key) => new Map(list.map(x => [x[key], x]));
  const goals = [b, local, remote].map(d => by(d.goals, 'id'));
  const ops = [b, local, remote].map(d => by(d.ops, 'id'));
  // Цель удалили на одной стороне, а на другой в неё успели внести деньги: цель и её взносы остаются.
  const alive = new Set();
  for (const [side, other] of [[1, 2], [2, 1]]) {
    for (const o of ops[side].values()) {
      if (o.goalId && goals[side].has(o.goalId) && !goals[other].has(o.goalId) && !sameRow(o, ops[0].get(o.id))) alive.add(o.goalId);
    }
  }
  const join = ([was, our, their], keep = () => false) => {
    const out = [];
    for (const [id, x] of our) {
      const old = was.get(id), y = their.get(id);
      if (!old || !sameRow(x, old)) out.push(x);
      else if (y) out.push(y);
      else if (keep(x)) out.push(x);
    }
    for (const [id, y] of their) if (!our.has(id) && (!was.has(id) || !sameRow(y, was.get(id)) || keep(y))) out.push(y);
    return out;
  };
  const list = d => new Map(Object.entries(d.budgets));
  const budgets = [b, local, remote].map(d => new Map([...list(d)].map(([cat, l]) => [cat, { cat, ...l }])));
  // Время создания общее для всех: главнее то, что уже есть на другой стороне.
  const timed = o => { const at = ops[2].get(o.id)?.at ?? o.at; return at === o.at ? o : { ...o, at }; };
  const allGoals = join(goals, g => alive.has(g.id)), known = new Set(allGoals.map(g => g.id));
  const hasRows = d => d.ops.length + d.goals.length + d.cats.length + Object.keys(d.budgets).length > 0;
  return {
    ...local,
    cur: base ? (local.cur !== base.cur ? local.cur : remote.cur) : hasRows(local) && !hasRows(remote) ? local.cur : remote.cur,
    // Взнос в цель, которой нигде нет, остаётся переводом без цели: деньги не теряются.
    ops: join(ops, o => alive.has(o.goalId)).map(o => (o.goalId && !known.has(o.goalId) ? (({ goalId, ...rest }) => rest)(o) : o)).map(timed),
    goals: allGoals,
    budgets: Object.fromEntries(join(budgets).map(({ cat, ...l }) => [cat, l])),
    cats: join([b, local, remote].map(d => by(d.cats, 'name'))),
  };
}

// ── Хранилище ──────────────────────────────────────────────
// У гостя и у каждого аккаунта своё место. Владелец вкладки меняется только через setOwner,
// поэтому данные одного человека не запишутся другому, даже если в соседней вкладке сменили аккаунт.
const Store = (() => {
  const GUEST = 'fincompass.data', PREFS = 'fincompass.prefs', RATES = 'fincompass.rates', SESSION = 'fincompass.session';
  const OLD = 'fb3'; // первая версия: читаем, но не удаляем
  const raw = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const parse = text => { try { return JSON.parse(text); } catch { return null; } };
  const read = key => parse(raw(key));
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const drop = key => { try { localStorage.removeItem(key); } catch { /* хранилище закрыто */ } };
  const validRates = r => !!r && Money.CURRENCIES.every(c => Number.isFinite(r[c]) && r[c] > 0);
  const asData = d => (d && Array.isArray(d.ops) ? { ...emptyData('BYN'), ...d } : null);

  const dataKey = uid => (uid ? `${GUEST}.${uid}` : GUEST);
  const syncKey = uid => `fincompass.sync.${uid}`;
  const isDemo = new URLSearchParams(location.search).has('demo');
  const sessionUser = () => (isDemo ? null : read(SESSION)?.user?.id || null);
  let owner = sessionUser();
  let seen = null; // что лежало в хранилище, когда вкладка читала или писала его последний раз
  let unsaved = false; // браузер не дал записать: свежие данные только в памяти

  function load() {
    if (isDemo) return { data: demoData(todayISO()), demo: true, fresh: false };
    seen = raw(dataKey(owner));
    unsaved = false;
    const saved = asData(parse(seen));
    if (saved) return { data: arrange(saved), demo: false, fresh: false };
    seen = null;
    if (owner) return { data: emptyData('BYN'), demo: false, fresh: false };
    const old = read(OLD);
    if (old?.cur || old?.inc?.length || old?.exp?.length || old?.goal?.length) {
      const data = arrange(Money.migrate(old, newId));
      if (write(GUEST, data)) seen = raw(GUEST); // сразу сохраняем, чтобы номера записей больше не менялись
      return { data, demo: false, fresh: false };
    }
    return { data: emptyData('BYN'), demo: false, fresh: true };
  }
  /** Перечитать данные вкладки, при желании сменив владельца. */
  function setOwner(uid) {
    if (isDemo) return;
    owner = uid || null;
    Object.assign(S, load());
  }
  function save() {
    if (S.demo) return true; // пример живёт только в памяти
    const key = dataKey(owner), now = raw(key);
    if (now !== seen) {
      const other = asData(parse(now));
      if (other) S.data = mergeData(asData(parse(seen)), S.data, other); // успела записать другая вкладка
      else if (owner && seen && !raw(syncKey(owner))) try { localStorage.setItem(syncKey(owner), seen); } catch { /* нет места */ }
    }
    arrange(S.data);
    unsaved = !write(key, S.data);
    if (!unsaved) seen = raw(key);
    window.Cloud?.schedule();
    return !unsaved;
  }

  async function loadRates() {
    const cached = read(RATES);
    if (validRates(cached)) { S.rates = cached; S.liveRates = true; if (cached.fetched === todayISO()) return; }
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/BYN', { signal: AbortSignal.timeout(8000) });
      const body = await res.json();
      const next = { date: Money.isoDate(new Date(body.time_last_update_unix * 1000)), fetched: todayISO() };
      for (const c of Money.CURRENCIES) next[c] = 1 / body.rates[c];
      if (!validRates(next)) return;
      S.rates = next;
      S.liveRates = true;
      write(RATES, next);
    } catch { /* нет сети: остаются сохранённые или запасные курсы, их дата видна на экране */ }
  }

  return {
    get DATA() { return dataKey(owner); },
    get owner() { return owner; },
    get unsaved() { return unsaved; },
    get stale() { return !isDemo && raw(dataKey(owner)) !== seen; },
    SESSION, dataKey, syncKey, sessionUser, read, write, drop, asData, setOwner,
    load, loadRates,
    // Тема и язык: сохранённые, иначе из первой версии (fb3), иначе тёмная и русский.
    prefs: () => {
      const old = read('fb3') || {};
      return {
        theme: ['dark', 'light'].includes(old.theme) ? old.theme : 'dark',
        lang: old.lang === 'en' ? 'en' : 'ru',
        ...read(PREFS),
      };
    },
    save,
    savePrefs: () => write(PREFS, S.prefs),
  };
})();

const S = { ...Store.load(), prefs: Store.prefs(), rates: Money.FALLBACK_RATES, liveRates: false };
const UI = {
  page: 'dashboard', period: 6, report: 'month', filters: { q: '', cat: '', type: '', sort: 'date-d', from: '', to: '' },
  limit: 60, conv: { from: 'USD', to: 'BYN', amt: '100' }, chat: [],
};
// Ключ OpenAI отозван. Появится новый: поставь false, и чат снова пойдёт через сервер.
const CHAT_OFF = true;

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (S.prefs.theme === 'auto' ? darkQuery.matches : S.prefs.theme === 'dark');
function applyPrefs() {
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
  document.documentElement.lang = S.prefs.lang;
}
applyPrefs();

// ── Помощники ──────────────────────────────────────────────
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const t = (ru, en) => (S.prefs.lang === 'en' ? en : ru);
const to = () => ({ cur: S.data.cur, rates: S.rates });
const icon = name => `<svg class="i" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${window.ICONS?.[name] || window.ICONS?.['tag-duotone'] || ''}</svg>`;

function fmt(n, cur = S.data.cur, { digits = cur === 'RUB' ? 0 : 2, sign = false } = {}) {
  const v = Math.abs(n) < 0.5 / 10 ** digits ? 0 : n;
  const s = Math.abs(v).toLocaleString(t('ru-RU', 'en-US'), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const mark = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  return t(`${mark}${s}\u00a0${SYMBOL[cur]}`, `${mark}${SYMBOL[cur]}${s}`);
}
const fmt0 = (n, cur) => fmt(n, cur, { digits: 0 });
const convNumber = n => n.toLocaleString(t('ru-RU', 'en-US'), { ...(n < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 }), useGrouping: false });

const parseISO = iso => { const [y, m, d = 1] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const dateLabel = iso => parseISO(iso).toLocaleDateString(t('ru-RU', 'en-US'), { day: 'numeric', month: 'long', ...(iso.slice(0, 4) !== todayISO().slice(0, 4) && { year: 'numeric' }) }).replace(' г.', '');
function monthLabel(key, opts = { month: 'long', year: 'numeric' }) {
  const s = parseISO(key).toLocaleDateString(t('ru-RU', 'en-US'), opts).replace(' г.', '').replace('.', '');
  return s[0].toUpperCase() + s.slice(1);
}

const expCats = () => [...Object.keys(EXP_CATS), ...S.data.cats.map(c => c.name)];
const incCats = () => Object.keys(INC_CATS);
function catMeta(name) {
  if (name === 'Цели') return { label: t('Цели', 'Goals'), icon: 'target-duotone', color: 'var(--c8)' };
  const base = EXP_CATS[name] || INC_CATS[name];
  if (base) return { label: t(name, base[0]), icon: base[1], color: `var(--c${base[2]})` };
  const i = S.data.cats.findIndex(c => c.name === name);
  return { label: name, icon: S.data.cats[i]?.icon || 'tag-duotone', color: i < 0 ? 'var(--c7)' : `var(--c${((7 + i) % 8) + 1})` };
}

/** Полоска прогноза: { value: число или null, spent: потрачено на сегодня, note }. */
function forecastInfo() {
  const f = Money.forecast(S.data.ops, todayISO(), to());
  if (f.total === null) return { value: null, note: t('Недостаточно данных: нужна хотя бы неделя расходов', 'Not enough data: needs at least a week of expenses') };
  if (f.basis === 'pace') return { value: f.total, spent: f.spent, note: t('По темпу трат этого месяца', 'Based on this month’s pace') };
  // Сравниваем ожидаемый итог с последним полным месяцем, где были расходы.
  const prev = Money.totals(Money.inMonth(S.data.ops, Money.shiftMonth(Money.monthOf(todayISO()), -1)), to()).exp;
  if (!prev) return { value: f.total, spent: f.spent, note: t('По тратам прошлых месяцев', 'Based on past months') };
  const pct = (f.total / prev - 1) * 100;
  const num = Math.abs(pct).toLocaleString(t('ru-RU', 'en-US'), { maximumFractionDigits: 1 });
  return { value: f.total, spent: f.spent, trend: Math.sign(Math.round(pct * 10)), note: `${pct < 0 ? '−' : '+'}${num}% ${t('к прошлому месяцу', 'vs last month')}` };
}
