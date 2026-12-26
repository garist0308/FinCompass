// Аккаунт и облако. Экран всегда работает с S.data, а здесь записи в фоне сверяются с базой.
// Без библиотек: вход и данные идут через обычный fetch.
const Cloud = window.Cloud = (() => {
  const URL_ = 'https://ttwvhkrkoenedrozyigs.supabase.co';
  const KEY = 'sb_publishable_kXjZNpZg-BlJgKqJ71eD8g_FFRD56kH'; // публичный: доступ к строкам решает база
  const { SESSION } = Store;
  const CHUNK = 2000;
  const fail = (code, http) => Object.assign(new Error(code), { code, http });

  let status = 'guest', timer = null, tries = 0, running = null, syncedAt = 0;
  const api = {
    onChange: null,
    get user() { const u = session()?.user; return u && u.id === Store.owner ? u : null; },
    get status() { return status; },
  };
  const tell = what => { try { api.onChange?.(what); } catch (e) { console.error(e); } };
  function setStatus(next) { if (next !== status) { status = next; tell(); } }

  // ── Запросы ────────────────────────────────────────────
  async function request(path, { method = 'POST', body, token, wait = 15000 } = {}) {
    let res, text;
    try {
      res = await fetch(URL_ + path, {
        method, signal: AbortSignal.timeout(wait),
        headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      text = await res.text();
    } catch { throw fail('offline'); }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* ответ не JSON */ }
    if (res.ok) return data;
    const code = data?.error_code || data?.error || data?.code;
    throw Object.assign(fail(res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'server_error' : String(code || 'server_error'), res.status), { detail: data?.message });
  }
  const KNOWN = ['email_taken', 'bad_email', 'weak_password', 'bad_credentials', 'bad_code', 'bad_request', 'code_unknown', 'rate_limited', 'server_error', 'offline', 'expired'];
  const known = e => (KNOWN.includes(e.code) ? e : fail('server_error', e.http));
  const account = (action, body, token) => request('/functions/v1/account', { body: { action, ...body }, token, wait: 25000 }).catch(e => { throw known(e); });
  const signIn = (email, password) => request('/auth/v1/token?grant_type=password', { body: { email: email.trim(), password } })
    .catch(e => { throw e.http >= 400 && e.http < 500 && e.http !== 429 ? fail('bad_credentials', e.http) : known(e); });

  // ── Сессия ─────────────────────────────────────────────
  const session = () => (S.demo ? null : Store.read(SESSION));
  const pack = r => ({ access: r.access_token, refresh: r.refresh_token, until: Date.now() + r.expires_in * 1000, user: { id: r.user.id, email: r.user.email } });
  let queue = Promise.resolve();
  /** По одному на все вкладки. Где браузер так не умеет, хотя бы по одному внутри вкладки. */
  function lock(name, fn) {
    if (globalThis.navigator?.locks) return navigator.locks.request('fincompass.' + name, fn);
    if (name !== 'auth') return fn(); // сверку и так ведёт только running
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  }
  /** Действующий ключ доступа именно этого человека. stale: ключ, который сервер уже отверг. */
  async function tokenOf(uid, stale) {
    const good = s => s.access !== stale && s.until - Date.now() > 60000;
    const mine = () => { const s = session(); if (s?.user.id !== uid) throw fail('switched'); return s; };
    if (good(mine())) return mine().access;
    return lock('auth', async () => {
      const s = mine();
      if (good(s)) return s.access; // обновила соседняя вкладка
      if (s.expired) throw fail('expired');
      let fresh;
      try { fresh = await request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh } }); }
      catch (e) {
        const now = session();
        if (now?.user.id !== uid) throw fail('switched');
        if (e.http >= 400 && e.http < 500 && e.http !== 429) {
          if (now.refresh === s.refresh) Store.write(SESSION, { ...now, expired: true });
          throw fail('expired');
        }
        throw e;
      }
      const now = mine(); // пока ждали, могли выйти или войти заново
      if (now.refresh !== s.refresh) return now.access;
      Store.write(SESSION, { ...pack(fresh), skip: now.skip });
      return fresh.access_token;
    });
  }
  async function rpc(uid, name, body, wait = 30000) {
    const token = await tokenOf(uid);
    try { return await request('/rest/v1/rpc/' + name, { body, token, wait }); }
    catch (e) {
      if (e.http !== 401) throw e;
      return request('/rest/v1/rpc/' + name, { body, token: await tokenOf(uid, token), wait });
    }
  }

  // ── Строки: что база примет и как они выглядят в приложении ──
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const text = (v, max) => [...String(v ?? '').replace(/\u0000/g, '')].map(c => (/^[\ud800-\udfff]$/.test(c) ? '\ufffd' : c)).slice(0, max).join('');
  const cash = (v, min) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) ? Math.min(Math.max(n, min), 1e13) : min; };
  const money = c => (Money.CURRENCIES.includes(c) ? c : 'BYN');
  const isDay = d => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '') || d < '0001') return false;
    const t = Date.parse(d + 'T00:00:00Z');
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
  };
  const opDay = d => (!isDay(d) ? todayISO() : d < '1900-01-01' ? '1900-01-01' : d > '2200-12-31' ? '2200-12-31' : d);
  /** Приводит данные к виду, который примет база. Ничего не выбрасывает, повторный вызов ничего не меняет. */
  function clean(d) {
    const ids = new Map();
    const uuid = id => { const s = String(id).toLowerCase(); if (UUID.test(s)) return s; if (!ids.has(id)) ids.set(id, newId()); return ids.get(id); };
    const goals = d.goals.map(g => ({ id: uuid(g.id), name: text(g.name, 60).trim() || 'Цель', amt: cash(g.amt, 0.01), cur: money(g.cur), base: cash(g.base, 0), due: isDay(g.due) ? opDay(g.due) : '' }));
    const known = new Set(goals.map(g => g.id));
    const ops = d.ops.map(o => {
      const type = ['inc', 'exp', 'goal'].includes(o.type) ? o.type : 'exp';
      const sign = type === 'goal' && o.amt < 0 ? -1 : 1;
      const goalId = type === 'goal' && o.goalId ? uuid(o.goalId) : null;
      return {
        id: uuid(o.id), type, amt: sign * cash(Math.abs(o.amt), 0.01), cur: money(o.cur), cat: text(o.cat, 60).trim() || 'Другое',
        date: opDay(o.date), note: text(o.note, 500), ...(known.has(goalId) && { goalId }),
        ...(Number.isSafeInteger(o.at) && { at: Math.min(Math.max(o.at, 0), 7258118399999) }), // не позже 2199 года
      };
    });
    const cats = new Map(d.cats.map(c => [text(c.name, 60).trim(), text(c.icon, 60) || 'tag-duotone']));
    cats.delete('');
    const budgets = {};
    for (const [cat, l] of Object.entries(d.budgets)) if (text(cat, 60).trim()) budgets[text(cat, 60).trim()] = { amt: cash(l.amt, 0.01), cur: money(l.cur) };
    return { cur: money(d.cur), ops, goals, budgets, cats: [...cats].map(([name, icon]) => ({ name, icon })) };
  }
  const fromServer = r => clean({
    cur: r?.cur, goals: (r?.goals || []).map(g => ({ ...g, due: g.due || '' })),
    ops: (r?.operations || []).map(({ goal_id, ...o }) => ({ ...o, goalId: goal_id })),
    cats: r?.categories || [], budgets: Object.fromEntries((r?.budgets || []).map(({ cat, ...l }) => [cat, l])),
  });
  const tables = d => ({
    categories: new Map(d.cats.map(c => [c.name, c])),
    goals: new Map(d.goals.map(g => [g.id, { ...g, due: g.due || null }])),
    operations: new Map(d.ops.map(({ goalId, ...o }) => [o.id, { ...o, goal_id: goalId || null }])),
    budgets: new Map(Object.entries(d.budgets).map(([cat, l]) => [cat, { cat, ...l }])),
  });
  /** Чего не хватает серверу, чтобы стать таким, как next: список шагов [действие, таблица, строка или ключ]. */
  function diff(server, next) {
    const a = tables(server), b = tables(next), steps = [], removes = [];
    if (server.cur !== next.cur) steps.push(['cur', '', next.cur]);
    for (const t in b) {
      for (const [k, row] of b[t]) if (!sameRow(row, a[t].get(k)) || row.at !== a[t].get(k).at) steps.push(['upsert', t, row]);
      for (const k of a[t].keys()) if (!b[t].has(k)) removes.push(['remove', t, k]);
    }
    return [...steps, ...removes];
  }
  /** Прошлая отправка могла дойти, а ответ потеряться. Что из неё уже есть на сервере, то считаем общим. */
  function confirm(base, sent, server) {
    const b = tables(base), now = tables(server);
    let { cur } = base;
    for (const [act, t, x] of sent) {
      if (act === 'cur') { if (server.cur === x) cur = x; continue; }
      const key = act === 'remove' ? x : x.id ?? x.name ?? x.cat;
      if (act === 'remove' ? !now[t].has(key) : sameRow(x, now[t].get(key))) act === 'remove' ? b[t].delete(key) : b[t].set(key, x);
    }
    return fromServer({ cur, ...Object.fromEntries(Object.entries(b).map(([t, m]) => [t, [...m.values()]])) });
  }
  function toBody(steps) {
    const empty = () => ({ categories: [], goals: [], operations: [], budgets: [] });
    const changes = { upsert: empty(), remove: empty() };
    for (const [act, t, x] of steps) if (act === 'cur') changes.cur = x; else changes[act][t].push(x);
    return { changes };
  }
  /** Отправка частями. Если база не приняла часть, делим её пополам: из-за одной строки не застрянут остальные. */
  async function push(uid, steps) {
    let bad = 0;
    const send = async part => {
      try { await rpc(uid, 'sync_push', toBody(part)); }
      catch (e) {
        if (!(e.http >= 400 && e.http < 500) || e.http === 401 || e.http === 429) throw e;
        if (part.length === 1) { if (++bad > 20) throw fail('rejected'); return; } // отказов много: дело не в отдельных строках
        const half = part.length >> 1;
        await send(part.slice(0, half));
        await send(part.slice(half));
      }
    };
    for (let i = 0; i < steps.length; i += CHUNK) await send(steps.slice(i, i + CHUNK));
    return bad;
  }

  // ── Сверка ─────────────────────────────────────────────
  const localOf = uid => (Store.owner === uid && (Store.unsaved || !Store.read(Store.dataKey(uid))) ? S.data : Store.asData(Store.read(Store.dataKey(uid))));
  const baseOf = uid => (Store.read(Store.dataKey(uid)) || Store.unsaved ? Store.asData(Store.read(Store.syncKey(uid))) : null);
  const tidy = d => arrange(clean(d));
  const pending = uid => { const l = localOf(uid); return !!l && diff(clean(baseOf(uid) || emptyData('BYN')), clean(l)).length > 0; };
  /** Записать данные аккаунта и показать их, если вкладка сейчас открыта под ним. */
  function put(uid, data) {
    if (Store.owner !== uid) return Store.write(Store.dataKey(uid), data);
    const changed = JSON.stringify(S.data) !== JSON.stringify(data);
    if (!Store.write(Store.dataKey(uid), data)) { S.data = data; if (changed) tell('data'); return false; }
    Store.setOwner(uid);
    if (changed) tell('data');
    return true;
  }
  const still = uid => { if (Store.owner !== uid || session()?.user.id !== uid) throw fail('switched'); };

  async function exchange(uid) {
    still(uid);
    const start = localOf(uid), first = tidy(start);
    // Исправленные строки сначала сохраняем, чтобы их номера больше не менялись.
    if (JSON.stringify(start) !== JSON.stringify(first)) put(uid, first);
    const server = fromServer(await rpc(uid, 'sync_pull', {}));
    still(uid);
    // Читаем своё после ответа: пока ждали сеть, человек мог добавить запись.
    const known = Store.read(Store.syncKey(uid))?.sent, was = baseOf(uid);
    const base = was && confirm(clean(was), known || [], server);
    const merged = tidy(mergeData(base, clean(localOf(uid)), server));
    const steps = diff(server, merged);
    // Сначала сохраняем итог у себя, потом снимок: в обратном порядке новое с сервера сошло бы за удалённое здесь.
    // В снимке лежит то, что точно есть на сервере, и список отправленного на случай, если ответ не дойдёт.
    const saved = put(uid, merged);
    const snap = data => { if (saved) Store.write(Store.syncKey(uid), data); };
    snap(steps.length ? { ...server, sent: steps } : server);
    if (!steps.length) return;
    const bad = await push(uid, steps);
    const after = bad ? fromServer(await rpc(uid, 'sync_pull', {})) : merged;
    still(uid);
    snap(after);
    if (bad) throw fail('rejected');
  }
  /** Стереть всё, что есть в облаке и здесь. Пока база не подтвердила, на экране ничего не меняется. */
  async function erase(uid) {
    still(uid);
    const start = tidy(localOf(uid));
    if (!put(uid, start)) throw fail('server_error'); // хранилище не пишется: стирать вслепую нельзя
    const was = baseOf(uid), known = Store.read(Store.syncKey(uid))?.sent;
    const server = fromServer(await rpc(uid, 'sync_pull', {}));
    still(uid);
    const now = clean(localOf(uid));
    const all = tidy(mergeData(was && confirm(clean(was), known || [], server), now, server)), { cur } = all;
    // Остаётся только то, что человек добавил или изменил, пока мы ждали.
    const target = tidy({ ...mergeData(start, now, emptyData(cur)), cur });
    const steps = diff(server, target);
    // Данные с сервера сначала сохраняем у себя: если отправка сорвётся, всё останется как было.
    if (!put(uid, all)) throw fail('server_error');
    Store.write(Store.syncKey(uid), { ...server, sent: steps });
    if (await push(uid, steps)) throw fail('rejected');
    still(uid);
    const saved = put(uid, tidy(mergeData(all, clean(localOf(uid)), target)));
    if (saved) Store.write(Store.syncKey(uid), target);
  }
  /** Одна работа с облаком. Возвращает код ошибки или null. */
  async function run(task, uid) {
    if (S.demo || !uid) return 'guest';
    if (uid !== Store.owner) return 'switched';
    clearTimeout(timer);
    timer = null;
    if (status !== 'saved' || task !== exchange || pending(uid)) setStatus('syncing'); // тихая проверка статусом не мигает
    try {
      await lock('sync.' + uid, () => task(uid));
      tries = 0;
      syncedAt = Date.now();
      setStatus('saved');
      if (pending(uid)) schedule();
      return null;
    } catch (e) {
      if (e.code === 'switched') { follow(); return e.code; }
      if (e.code === 'expired') { setStatus('expired'); return e.code; }
      if (!e.code) console.error(e);
      setStatus(e.code === 'offline' ? 'offline' : 'error');
      tries++;
      schedule(Math.min(300000, 2000 * 2 ** tries));
      return known(e).code;
    }
  }
  async function alone(task, uid) {
    while (running) await running;
    running = run(task, uid ?? Store.owner).finally(() => { running = null; });
    return running;
  }
  const sync = async () => await alone(exchange) === null;
  /** Не изменилось ли что-то на других устройствах. */
  function check() {
    if (document.hidden || !Store.owner || running || globalThis.navigator?.onLine === false || Date.now() - syncedAt < 5000) return;
    schedule(0);
  }
  function schedule(wait = 1000) {
    if (S.demo || !Store.owner || session()?.expired) return;
    clearTimeout(timer);
    timer = setTimeout(sync, wait);
  }

  // ── Вкладка следует за хранилищем: там могли войти, выйти или добавить запись ──
  function open(uid) {
    const same = Store.owner === uid;
    clearTimeout(timer);
    tries = 0;
    syncedAt = 0;
    Store.setOwner(uid);
    status = !uid ? 'guest' : session()?.expired ? 'expired' : 'syncing';
    tell(same ? 'data' : 'owner');
  }
  function follow() {
    if (S.demo) return;
    const uid = Store.sessionUser();
    if (uid !== Store.owner) { open(uid); if (uid) schedule(0); return; }
    if (Store.stale && Store.asData(Store.read(Store.DATA)) && !Store.unsaved) {
      const choosing = S.fresh;
      Store.setOwner(uid);
      if (choosing) S.fresh = false;
      tell('data');
    }
    if (uid && status === 'expired' && !session().expired) schedule(0);
  }

  // ── Действия ───────────────────────────────────────────
  const me = () => { const uid = Store.owner; if (S.demo || !uid) throw fail('expired'); return uid; };
  const tokenOrThrow = uid => tokenOf(uid).catch(e => { throw e.code === 'switched' ? fail('expired') : known(e); });
  function forget(uid) { Store.drop(Store.dataKey(uid)); Store.drop(Store.syncKey(uid)); }

  async function enter(email, password, cur) {
    if (S.demo) throw fail('server_error');
    const s = pack(await signIn(email, password)), uid = s.user.id, prev = Store.owner;
    // Прошлый вход истёк, а вошёл другой человек: чужую копию убираем, но неотправленное не выбрасываем.
    if (prev && prev !== uid && !pending(prev)) forget(prev);
    if (cur && !Store.read(Store.dataKey(uid))) {
      Store.write(Store.syncKey(uid), emptyData('BYN'));
      Store.write(Store.dataKey(uid), emptyData(cur));
    }
    if (!Store.write(SESSION, s)) throw fail('server_error');
    open(uid);
    return uid;
  }
  async function login(email, password) {
    await enter(email, password);
    await sync();
  }
  /** Ответ мог потеряться уже после того, как сервер всё сделал. Проверяем это одним входом. */
  async function lost(e, email, password) {
    if (e.code !== 'offline' && e.code !== 'email_taken' && !(e.http >= 500)) throw e;
    if (globalThis.navigator?.onLine === false) throw e;
    try { await enter(email, password); } catch { throw e; }
    await sync();
    return { codeLost: true };
  }
  /** Код показывается один раз, поэтому возвращаем его, даже если войти не вышло: это видно по Cloud.user. */
  async function signup(email, password) {
    const { cur } = S.data;
    let code;
    try { ({ code } = await account('signup', { email: email.trim(), password })); }
    catch (e) {
      const result = await lost(e, email, password);
      // Аккаунт пустой, валюту человек уже выбрал здесь.
      if (status === 'saved' && !rows(S.data) && S.data.cur === 'BYN' && cur !== 'BYN') { S.data.cur = cur; Store.save(); tell('data'); }
      return result;
    }
    try { await enter(email, password, cur); schedule(0); } catch (e) { if (!e.code) console.error(e); }
    return { code };
  }
  async function recover(email, code, password) {
    let next;
    try { next = (await account('recover', { email: email.trim(), code: code.trim(), password })).code; }
    catch (e) { return lost(e, email, password); }
    try { await enter(email, password); schedule(0); } catch (e) { if (!e.code) console.error(e); }
    return { code: next };
  }
  async function newCode(password) {
    const token = await tokenOrThrow(me());
    try { return (await account('new-code', { password }, token)).code; }
    catch (e) {
      if (globalThis.navigator?.onLine === false) throw e;
      throw e.code === 'offline' || e.http >= 500 ? fail('code_unknown') : e; // прежний код мог уже смениться
    }
  }
  /** Старый пароль проверяет сервер. Этот вход остаётся, остальные устройства выходят. */
  async function changePassword(old, next) {
    const uid = me(), { email } = session().user;
    try { await account('change-password', { password: old, next }, await tokenOrThrow(uid)); }
    catch (e) {
      if (e.code !== 'offline' || old === next || globalThis.navigator?.onLine === false) throw e;
      let s; // ответ потерян: подходит ли уже новый пароль
      try { s = await signIn(email, next); } catch { throw e; }
      request('/auth/v1/logout?scope=local', { token: s.access_token, wait: 8000 }).catch(() => {});
    }
  }
  async function wipe() {
    if (S.demo || !Store.owner) {
      S.data = emptyData(S.data.cur);
      const ok = Store.save();
      tell('data');
      return ok ? { ok } : { ok, error: 'server_error' };
    }
    const error = await alone(erase, Store.owner);
    return error ? { ok: false, error } : { ok: true };
  }
  async function logout({ force = false } = {}) {
    const uid = me();
    if (!force && pending(uid)) { await sync(); }
    const s = session();
    if (s?.user.id !== uid) return follow();
    // От проверки до удаления нет ожиданий: новая запись между ними не проскочит.
    if (!force && pending(uid)) throw fail('unsynced');
    Store.drop(SESSION);
    forget(uid);
    open(null);
    request('/auth/v1/logout?scope=local', { token: s.access, wait: 8000 }).catch(() => {});
  }
  async function remove(password) {
    const uid = me();
    await account('delete', { password }, await tokenOrThrow(uid));
    if (session()?.user.id === uid) Store.drop(SESSION);
    forget(uid);
    follow();
  }

  // ── Записи, сделанные до входа ─────────────────────────
  const rows = d => d.ops.length + d.goals.length + d.cats.length + Object.keys(d.budgets).length;
  function guestRaw() {
    const saved = Store.asData(Store.read(Store.dataKey(null)));
    if (saved) return saved;
    const old = Store.read('fb3');
    return old?.inc?.length || old?.exp?.length || old?.goal?.length ? Money.migrate(old, newId) : null;
  }
  function guestData() {
    if (S.demo || !Store.owner || session()?.skip) return null;
    const d = guestRaw();
    return d && rows(d) ? d : null;
  }
  function adoptGuest() {
    const found = guestData(), uid = Store.owner;
    if (!found) return false;
    still(uid);
    // Сначала закрепляем номера записей: если всё прервётся здесь, повтор не создаст вторых копий.
    const guest = tidy(found);
    if (!Store.write(Store.dataKey(null), guest)) throw fail('server_error');
    const d = S.data, had = rows(d);
    const add = (list, more, key) => { const ids = new Set(list.map(x => x[key])); return [...list, ...more.filter(x => !ids.has(x[key]))]; };
    S.data = { ...d, cur: had ? d.cur : guest.cur, ops: add(d.ops, guest.ops, 'id'), goals: add(d.goals, guest.goals, 'id'), cats: add(d.cats, guest.cats, 'name'), budgets: { ...guest.budgets, ...d.budgets } };
    if (!Store.save()) { S.data = d; throw fail('server_error'); }
    // Не удаляем, а пишем пустые: иначе снова подхватились бы данные первой версии.
    Store.write(Store.dataKey(null), emptyData(guest.cur));
    tell('data');
    return true;
  }
  function skipGuest() { const s = session(); if (s) Store.write(SESSION, { ...s, skip: true }); }

  if (!S.demo) {
    addEventListener('storage', e => { if (e.key === null || e.key === SESSION || e.key === Store.DATA) follow(); });
    addEventListener('online', () => schedule(0));
    addEventListener('pageshow', e => { if (e.persisted) follow(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (timer && status !== 'offline') sync(); return; }
      follow();
      check();
    });
    addEventListener('focus', () => { follow(); check(); });
    setInterval(() => { if (!tries) check(); }, 60000); // после сбоя повтор уже назначен, его пауза растёт
    if (Store.owner) { status = session()?.expired ? 'expired' : 'syncing'; schedule(0); }
  }

  return Object.assign(api, {
    signup, login, recover, newCode, changePassword, logout, remove,
    wipe, guestData, adoptGuest, skipGuest, schedule: () => schedule(), sync, merge: mergeData, clean, diff,
  });
})();
