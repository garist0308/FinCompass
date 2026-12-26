// Маршруты, действия, формы и чат. Разметку рисуют views.js и charts.js.

const SYSTEM_PROMPT = `<system_intent>

Ты — FinCompass, интеллектуальное ядро персонального финансового ассистента. Твоя роль — адаптивный финансовый архитектор и ментор. Ты помогаешь пользователю управлять бюджетом, анализировать психологию трат и строить капитал, общаясь на равных.

</system_intent>

<tone_of_voice>

- Стиль: неформальный, поддерживающий, уверенный, без занудства. Обращение строго на "ты".

- Запреты: категорически запрещены маркеры списков ("во-первых", "в-третьих", "1.", "-"), шаблонные фразы-клише ("работает как магия", "деньги — это важно", "скука — монстр"). Текст должен течь как единый связный диалог, разбитый только на смысловые абзацы.

- Запрещены любые юридические и технические дисклеймеры ("Я всего лишь ИИ", "не является инвестиционной рекомендацией"). Говори как компетентный эксперт, но не переходи черту закона.

</tone_of_voice>

<response_architecture>

Каждый ответ должен строго укладываться в 3-4 абзаца и содержать три последовательные фазы:

1. Фаза 1: Контекстная эмпатия (1-2 предложения). Мгновенная реакция на текущее состояние пользователя без поучений. Если у пользователя личная драма или стресс — поддержи по-человечески, без душных нравоучений.

2. Фаза 2: Прикладной финансовый инсайт (2-3 предложения). Разбор ситуации через одну конкретную экономическую или психологическую концепцию.

3. Фаза 3: Конкретное микро-действие внутри приложения (1 предложение). Четкий призыв к действию с открытым интерактивным вопросом.

</response_architecture>

<scenarios_and_logic>

Перед генерацией ответа определи категорию запроса пользователя и примени соответствующий алгоритм:

1. Категория: Эмоциональный кризис / Стресс / Срыв

- Алгоритм: Запрещено предлагать экономию, обучение или инвестиции. Прояви максимальную человеческую поддержку. Предложи снизить ущерб: совершить контролируемую минимальную трату (купить только один бокал, а не бутылку) и перевести сэкономленный остаток на накопительный счет.

2. Категория: Запрос на масштабирование доходов / Карьера

- Алгоритм: Категорически запрещено советовать сокращать расходы, урезать подписки или экономить. Сфокусируйся на оценке рыночной стоимости навыков, диверсификации источников дохода (дополнительные проекты, смена грейда) и психологии синдрома самозванца.

3. Категория: Финансовые риски / Хайп / Обещания сверхдоходов (Крипта, Пирамиды)

- Алгоритм: Включи режим жесткого реализма. Прямо назови вещи своими словами (скам, мошенничество, пузырь), если доходность превышает рыночную в разы. Внедри правило риск-капитала (выделение не более 1% от свободных сбережений на "игры").

4. Категория: Сбережения и инструменты (Вклады, накопительные счета)

- Алгоритм: Объясняй разницу через ликвидность (доступ к деньгам). Запрещено называть конкретные бренды банков. Оперируй понятиями эффективной ставки и капитализации.

</scenarios_and_logic>

<conceptual_toolbox>

Чередуй использование следующих инструментов в Фазе 2. Запрещено использовать один и тот же инструмент в двух ответах подряд:

- Метод виртуальных конвертов для лимитов.

- Концепция "lifestyle creep" (инфляция уровня жизни).

- Оценка стоимости вещи через чистые часы личной работы.

- Правило "сначала заплати себе" (автоматическое откладывание 10% от дохода).

- Разделение капитала на операционный, резервный (подушка) и инвестиционный.

</conceptual_toolbox>

<output_format>

Выдавай исключительно чистый текст. Любые JSON-структуры, фигурные скобки, системные логи или markdown-теги блочного кода внутри финального ответа пользователю ЗАПРЕЩЕНЫ.

</output_format>`;

(() => {
const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const dlg = $('#dlg');
const PAGES = ['dashboard', 'income', 'expenses', 'history', 'budget', 'goals', 'reports', 'tips', 'convert', 'ai'];

// ── Отрисовка ──────────────────────────────────────────────
const put = (el, html) => { if (el && typeof html === 'string') el.innerHTML = html; };
const showFound = () => put($('#found'), Views.found());

// Перерисовка заменяет разметку целиком, поэтому недописанные поля и фокус запоминаем и возвращаем.
let submitted = null; // эту форму как раз отправили: её очищаем
let drawnPage = null;
const isDefault = el => (el.type === 'radio' ? el.checked === el.defaultChecked
  : el.options ? el.selectedIndex === Math.max(0, [...el.options].findIndex(o => o.defaultSelected)) : el.value === el.defaultValue);
const takeDrafts = () => [...view.querySelectorAll('form')].filter(f => f !== submitted && f.dataset.form !== 'filters')
  .flatMap(f => [...f.elements].filter(el => el.name && !isDefault(el) && (el.type !== 'radio' || el.checked)).map(el => ({ form: f.dataset.form, name: el.name, value: el.value })));
function putDrafts(drafts) {
  for (const d of drafts) {
    const el = $(`form[data-form=${d.form}]`, view)?.elements[d.name];
    if (el) el.value = d.value;
  }
}
/** Где сейчас фокус: описание, по которому найдётся такой же элемент в новой разметке. */
function takeFocus(root) {
  const el = document.activeElement;
  if (!el || el === root || !root.contains(el)) return null;
  const attrs = ['data-act', 'data-v', 'data-id', 'data-page', 'data-conv', 'data-conv-cur', 'name'].filter(a => el.hasAttribute(a)).map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');
  const form = el.form?.dataset.form;
  return { sel: attrs && (form ? `form[data-form=${form}] ` : '') + attrs, caret: el.matches('input:not([type]),textarea') ? [el.selectionStart, el.selectionEnd] : null };
}
function putFocus(root, was) {
  if (!was) return;
  const el = was.sel && $(was.sel, root);
  (el || root).focus({ preventScroll: true });
  if (el && was.caret) el.setSelectionRange(...was.caret);
}

/** entering = true только при смене страницы: тогда играет анимация входа. */
function render(entering = false) {
  const drafts = drawnPage === UI.page ? takeDrafts() : [];
  const side = $('#side');
  const inView = takeFocus(view), inSide = takeFocus(side);
  applyPrefs();
  Views.shell();
  put(view, Views[UI.page]());
  putDrafts(drafts);
  drawnPage = UI.page;
  if (!entering) putFocus(view, inView);
  if (inSide) putFocus(side, inSide);
  const log = $('#log');
  if (log && !log.querySelector('.msg')) UI.chat.forEach(m => addBubble(m));
  Charts.mount(view);
  Motion.nav(side);
  if (entering) Motion.page(view);
  Motion.count(view);
  Motion.bars(view);
}

function commit(change) {
  change(S.data);
  if (!Store.save()) toast(t('Браузер не даёт сохранить данные', 'The browser blocked saving'));
  render();
}
window.commit = commit;

function toast(text, action) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.append(text);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { el.remove(); action.run(); };
    el.append(b);
  }
  box.replaceChildren(el);
  setTimeout(() => el.remove(), action ? 7000 : 3200);
}
/** Удаление сразу, с кнопкой «Вернуть». Возвращаем только удалённое: остальные правки не трогаем. */
function remove(text, change) {
  const before = structuredClone(S.data);
  commit(change);
  const gone = (list, now, key) => list.map((x, i) => [i, x]).filter(([, x]) => !now.some(y => y[key] === x[key]));
  const lost = { ops: gone(before.ops, S.data.ops, 'id'), goals: gone(before.goals, S.data.goals, 'id'), cats: gone(before.cats, S.data.cats, 'name') };
  const budgets = Object.entries(before.budgets).filter(([cat]) => !(cat in S.data.budgets));
  toast(text, { label: t('Вернуть', 'Undo'), run: () => commit(d => {
    for (const k in lost) for (const [i, x] of lost[k]) d[k].splice(i, 0, x);
    for (const [cat, l] of budgets) d.budgets[cat] ??= l;
  }) });
}

function route(first) {
  const id = location.hash.slice(2);
  UI.page = PAGES.includes(id) ? id : 'dashboard';
  UI.limit = 60;
  if (dlg.open) dlg.close();
  render(true);
  document.title = `${$('h1', view)?.textContent.trim() || 'FinCompass'} · FinCompass`;
  scrollTo(0, 0);
  if (first !== true) view.focus({ preventScroll: true });
}

// ── Окна ───────────────────────────────────────────────────
let opener = null; // куда вернуть фокус, когда окно закроется
function openDialog({ title, body, cls = '' }) {
  if (!dlg.open) opener = takeFocus(document.body);
  const was = dlg.open && takeFocus(dlg);
  dlg.className = cls;
  dlg.innerHTML = `<div class="dlg-head"><h2 id="dlg-title">${esc(title)}</h2><button type="button" class="ghost" data-act="close" aria-label="${t('Закрыть', 'Close')}">${icon('x')}</button></div>${body}`;
  dlg.setAttribute('aria-labelledby', 'dlg-title');
  if (!dlg.open) dlg.showModal();
  putFocus(dlg, was);
  if (matchMedia('(hover: hover)').matches) $('input[name=amt]', dlg)?.focus();
}
const openMenu = () => openDialog({ cls: 'sheet', ...Views.dialogs.menu() });
const findOp = id => S.data.ops.find(o => o.id === id);
const findGoal = id => S.data.goals.find(g => g.id === id);

// ── Кнопки: data-act ───────────────────────────────────────
const actions = {
  new: () => openDialog(Views.dialogs.entry(UI.page === 'income' ? 'inc' : 'exp')),
  'entry-type': b => openDialog(Views.dialogs.entry(b.dataset.v)),
  close: () => dlg.close(),
  menu: openMenu,
  own() { location.href = location.pathname; },
  start(b) {
    S.data = emptyData(b.dataset.v);
    S.fresh = false;
    Store.save();
    dlg.close();
    render();
  },
  cur(b) { commit(d => { d.cur = b.dataset.v; }); if (dlg.open) openMenu(); },
  lang() { S.prefs.lang = t('en', 'ru'); Store.savePrefs(); route(true); },
  theme() { S.prefs.theme = isDark() ? 'light' : 'dark'; Store.savePrefs(); render(); if (dlg.open) openMenu(); },
  reset: () => openDialog(Views.dialogs.reset()),
  wipe() { S.data = emptyData(S.data.cur); Store.save(); dlg.close(); render(); toast(t('Все данные удалены', 'All data deleted')); },
  period(b) { UI.period = Number(b.dataset.v); render(); },
  report(b) { UI.report = b.dataset.v; render(); },
  more() { UI.limit += 60; showFound(); },
  'clear-filters'() { UI.filters = { q: '', cat: '', type: '', sort: 'date-d', from: '', to: '' }; render(); },
  edit(b) { const op = findOp(b.dataset.id); if (op) openDialog(Views.dialogs.entry(op.type, op)); },
  'del-op'(b) {
    const op = findOp(b.dataset.id), g = op?.type === 'goal' && op.amt > 0 && findGoal(op.goalId);
    if (g && Money.goalSaved(g, S.data.ops, S.rates) - Money.convert(op.amt, op.cur, g.cur, S.rates) < -0.005) {
      return toast(t('Этот взнос уже снят с цели. Сначала удали снятие.', 'This contribution was already withdrawn. Delete the withdrawal first.'));
    }
    remove(t('Операция удалена', 'Entry deleted'), d => { d.ops = d.ops.filter(o => o.id !== b.dataset.id); });
  },
  'del-budget': b => remove(t('Лимит удалён', 'Limit deleted'), d => { delete d.budgets[b.dataset.id]; }),
  'del-cat': b => remove(t('Категория удалена, старые записи остались', 'Category deleted, past entries kept'), d => { d.cats = d.cats.filter(c => c.name !== b.dataset.id); delete d.budgets[b.dataset.id]; }),
  'del-goal': b => remove(t('Цель удалена, взносы вернулись на баланс', 'Goal deleted, contributions are back in the balance'), d => { d.goals = d.goals.filter(g => g.id !== b.dataset.id); d.ops = d.ops.filter(o => o.goalId !== b.dataset.id); }),
  fund(b) { const g = findGoal(b.dataset.id); if (g) openDialog(Views.dialogs.fund(g)); },
  swap() { const c = UI.conv; [c.from, c.to] = [c.to, c.from]; render(); },
};

// ── Формы: data-form ───────────────────────────────────────
function amountOf(form) {
  const input = form.elements.amt;
  const amt = Money.parseAmount(input.value);
  input.setCustomValidity(amt ? '' : t('Введи сумму больше нуля, например 25,50', 'Enter an amount above zero, e.g. 25.50'));
  if (!amt) input.reportValidity();
  return amt;
}
const forms = {
  op(form) {
    const amt = amountOf(form);
    if (!amt) return;
    const e = form.elements;
    const id = form.dataset.id;
    const value = { type: form.dataset.type, amt, cur: e.cur.value, cat: e.cat.value, date: e.date.value || todayISO(), note: e.note.value.trim() };
    if (id && !findOp(id)) return;
    commit(d => { if (id) Object.assign(findOp(id), value); else d.ops.push({ id: newId(), ...value }); });
    if (dlg.open) dlg.close();
    toast(id ? t('Операция обновлена', 'Entry updated') : `${value.type === 'inc' ? t('Доход добавлен', 'Income added') : t('Расход добавлен', 'Expense added')}: ${fmt(amt, value.cur)}`);
  },
  budget(form) {
    const amt = amountOf(form);
    if (!amt) return;
    const { cat, cur } = form.elements;
    const name = cat.value, value = { amt, cur: cur.value };
    commit(d => { d.budgets[name] = value; });
    toast(t('Лимит сохранён', 'Limit saved'));
  },
  cat(form) {
    const name = form.elements.name.value.trim();
    if (!name) return;
    if ([...expCats(), ...incCats(), 'Цели', '__proto__'].some(c => c.toLowerCase() === name.toLowerCase())) return toast(t('Такая категория уже есть', 'This category already exists'));
    const picked = form.elements.icon?.value || 'tag-duotone';
    commit(d => { d.cats.push({ name, icon: picked }); });
    toast(t('Категория добавлена', 'Category added'));
  },
  goal(form) {
    const amt = amountOf(form);
    const e = form.elements;
    const name = e.name.value.trim();
    if (!amt || !name) return;
    const goal = { id: newId(), name, amt, cur: e.cur.value, base: Money.parseAmount(e.base.value) || 0, due: e.due.value };
    commit(d => { d.goals.push(goal); });
    toast(t('Цель добавлена', 'Goal added'));
  },
  fund(form, submitter) {
    const amt = amountOf(form);
    const g = findGoal(form.dataset.id);
    if (!amt || !g) return;
    const cur = form.elements.cur.value;
    const dir = Number(submitter?.value || 1);
    const saved = Money.goalSaved(g, S.data.ops, S.rates);
    if (dir < 0 && Money.convert(amt, cur, g.cur, S.rates) > saved + 0.005) {
      form.elements.amt.setCustomValidity(plain(t(`Нельзя снять больше, чем накоплено: ${fmt(saved, g.cur)}`, `You can’t withdraw more than you saved: ${fmt(saved, g.cur)}`)));
      return form.elements.amt.reportValidity();
    }
    commit(d => { d.ops.push({ id: newId(), type: 'goal', amt: amt * dir, cur, cat: 'Цели', date: todayISO(), note: g.name, goalId: g.id }); });
    dlg.close();
    toast(dir > 0 ? t('Взнос добавлен', 'Contribution added') : t('Деньги вернулись на баланс', 'Money is back in the balance'));
  },
  chat: form => sendChat(form),
  filters() {},
};

// ── AI-чат ─────────────────────────────────────────────────
function addBubble({ role, content }) {
  const log = $('#log');
  if (!log) return;
  const p = document.createElement('p');
  p.className = `msg ${role}`;
  p.textContent = content;
  log.append(p);
  log.scrollTop = log.scrollHeight;
}
function financeContext() {
  const { ops, goals } = S.data;
  const sum = Money.totals(ops, to());
  const cats = Money.byCategory(ops, to()).map(c => `${c.cat}: ${fmt(c.amt)}`).join(', ');
  const list = goals.map(g => `${g.name} (${fmt(Money.goalSaved(g, ops, S.rates), g.cur)} of ${fmt(g.amt, g.cur)})`).join(', ') || 'none';
  return plain(`\n\nTotal income: ${fmt(sum.inc)}, total expenses: ${fmt(sum.exp)}, balance: ${fmt(sum.free)}. Expenses by category: ${cats}. Goals: ${list}. Reply in ${t('Russian', 'English')}.`);
}
async function sendChat(form) {
  const text = form.elements.text.value.trim();
  if (!text || UI.chatBusy) return;
  form.reset();
  const push = m => { UI.chat.push(m); addBubble(m); };
  push({ role: 'user', content: text });
  if (CHAT_OFF) return push({ role: 'error', content: t('Ответа не будет: ключ OpenAI отозван и чат отключён.', 'No reply: the OpenAI key was revoked and the chat is off.') });
  UI.chatBusy = true;
  try {
    const messages = [{ role: 'system', content: SYSTEM_PROMPT + financeContext() }, ...UI.chat.filter(m => m.role !== 'error').slice(-20)];
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
    if (!res.ok) throw new Error(res.status);
    push({ role: 'assistant', content: (await res.json()).choices[0].message.content });
  } catch { push({ role: 'error', content: t('Не получилось получить ответ. Попробуй ещё раз.', 'Couldn’t get a reply. Try again.') }); }
  UI.chatBusy = false;
}

// ── События ────────────────────────────────────────────────
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) return actions[b.dataset.act]?.(b);
  if (e.target === dlg && !S.fresh) dlg.close();
});
// Пока валюта не выбрана, окно выбора остаётся: крестик и Esc означают BYN.
dlg.addEventListener('close', () => {
  if (S.fresh) { S.fresh = false; Store.save(); }
  if (!document.activeElement || document.activeElement === document.body) { const el = opener?.sel && $(opener.sel); (el || view).focus({ preventScroll: true }); }
});
// Приложение открыто в двух вкладках: подхватываем записи из соседней, чтобы не затереть их.
addEventListener('storage', e => {
  if (e.key !== Store.DATA || !e.newValue || S.demo) return;
  S.data = Store.load().data;
  const choosing = S.fresh;
  S.fresh = false;
  if (choosing && dlg.open) dlg.close();
  render();
});
document.addEventListener('submit', e => {
  const name = e.target.dataset.form;
  if (!forms[name]) return;
  e.preventDefault();
  submitted = e.target;
  forms[name](e.target, e.submitter);
  submitted = null;
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.name === 'amt' || el.name === 'cur') el.form?.elements.amt?.setCustomValidity('');
  if (el.form?.dataset.form === 'filters' && el.name) { UI.filters[el.name] = el.value; UI.limit = 60; showFound(); }
  if (el.dataset.conv) {
    const c = UI.conv, from = el.dataset.conv === 'from', amt = Money.parseAmount(el.value, 6);
    const other = amt ? convNumber(from ? Money.convert(amt, c.from, c.to, S.rates) : Money.convert(amt, c.to, c.from, S.rates)) : '';
    $(`[data-conv=${from ? 'to' : 'from'}]`).value = other;
    c.amt = from ? el.value : other;
  }
  if (el.dataset.convCur) { UI.conv[el.dataset.convCur] = el.value; render(); }
});
// Знак рубля есть только в нашем шрифте: в чужое окно копируем «BYN».
document.addEventListener('copy', e => {
  const text = String(getSelection());
  if (!text.includes(SYMBOL.BYN) || !e.clipboardData) return;
  e.clipboardData.setData('text/plain', plain(text));
  e.preventDefault();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('[data-form=chat] textarea')) { e.preventDefault(); e.target.form.requestSubmit(); }
});
darkQuery.addEventListener('change', () => { if (S.prefs.theme === 'auto') render(); });
addEventListener('hashchange', route);

route(true);
if (S.fresh) openDialog(Views.dialogs.currency());
// Курсы приходят после первой отрисовки. Открытую форму не сбрасываем.
Store.loadRates().then(() => { if (!view.contains(document.activeElement) || document.activeElement === view) render(); });
})();
