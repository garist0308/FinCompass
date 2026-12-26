import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const code = ['money', 'state', 'cloud'].map(f => readFileSync(new URL(`../public/js/${f}.js`, import.meta.url), 'utf8')).join('\n');
const plain = x => JSON.parse(JSON.stringify(x));
const ids = d => plain(d.ops).map(o => o.note).sort();

/** Поддельный Supabase: те же адреса и правила, что в supabase/. */
function fakeServer() {
  const users = new Map(), access = new Map(), refresh = new Map(), log = [];
  const srv = { users, access, refresh, log, offline: false, before: null, after: null, reject: null };
  const reply = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  const open = u => {
    const a = 'a-' + randomUUID(), r = 'r-' + randomUUID();
    access.set(a, u.id); refresh.set(r, u.id);
    return reply(200, { access_token: a, refresh_token: r, expires_in: 3600, user: { id: u.id, email: u.email } });
  };
  const byMail = e => [...users.values()].find(u => u.email === e);
  srv.fetch = async (url, { method, headers, body, signal }) => {
    assert.ok(signal, 'запрос без таймаута');
    const path = url.replace(/^https:\/\/[^/]+/, ''), b = body ? JSON.parse(body) : {};
    const token = headers.Authorization?.slice(7), me = users.get(access.get(token));
    log.push({ path, b, uid: me?.id });
    if (srv.offline) throw new TypeError('нет сети');
    await srv.before?.(path, b);
    const res = handle(path, b, me, method);
    await srv.after?.(path, b);
    if (srv.offline) throw new TypeError('ответ не дошёл');
    return res;
  };
  function handle(path, b, me) {
    if (path.includes('grant_type=password')) { const u = byMail(b.email); return u && u.password === b.password ? open(u) : reply(400, { error_code: 'invalid_credentials' }); }
    if (path.includes('grant_type=refresh_token')) {
      const u = users.get(refresh.get(b.refresh_token));
      if (!u) return reply(400, { error_code: 'refresh_token_not_found' });
      refresh.delete(b.refresh_token);
      return open(u);
    }
    if (path === '/functions/v1/account') {
      if (b.action === 'signup') {
        if (byMail(b.email)) return reply(409, { error: 'email_taken' });
        const u = { id: randomUUID(), email: b.email, password: b.password, code: 'CODE-1', cur: 'BYN', categories: new Map(), goals: new Map(), operations: new Map(), budgets: new Map() };
        users.set(u.id, u);
        return reply(200, { ok: true, code: u.code });
      }
      if (b.action === 'recover') { const u = byMail(b.email); if (!u || u.code !== b.code) return reply(401, { error: 'bad_code' }); u.password = b.password; u.code = 'CODE-2'; return reply(200, { ok: true, code: u.code }); }
      if (!me || me.password !== b.password) return reply(401, { error: 'bad_credentials' });
      if (b.action === 'new-code') { me.code = 'CODE-3'; return reply(200, { ok: true, code: me.code }); }
      if (b.action === 'change-password') { me.password = b.next; return reply(200, { ok: true }); }
      users.delete(me.id);
      return reply(200, { ok: true });
    }
    if (!me) return reply(401, { code: 'PT401' });
    if (path.startsWith('/auth/v1/logout')) return reply(204);
    if (path.endsWith('sync_pull')) return reply(200, { cur: me.cur, ...Object.fromEntries(['categories', 'goals', 'operations', 'budgets'].map(t => [t, [...me[t].values()]])) });
    if (path.endsWith('sync_push')) {
      const { cur, upsert: up, remove: del } = b.changes;
      if (up.operations.some(o => !/^[0-9a-f-]{36}$/.test(o.id) || !(o.type === 'goal' ? o.amt : o.amt > 0) || srv.reject?.(o))) return reply(400, { code: '23514' });
      if (cur) me.cur = cur;
      for (const c of up.categories) me.categories.set(c.name, c);
      for (const g of up.goals) me.goals.set(g.id, g);
      for (const o of up.operations) me.operations.set(o.id, { ...o, goal_id: me.goals.has(o.goal_id) ? o.goal_id : null });
      for (const l of up.budgets) me.budgets.set(l.cat, l);
      del.categories.forEach(k => me.categories.delete(k));
      del.operations.forEach(k => me.operations.delete(k));
      for (const k of del.goals) { me.goals.delete(k); for (const [i, o] of me.operations) if (o.goal_id === k) me.operations.delete(i); }
      del.budgets.forEach(k => me.budgets.delete(k));
      return reply(204);
    }
    throw new Error('неизвестный адрес ' + path);
  }
  return srv;
}

/** Устройство: своё хранилище, общие для вкладок замки и события. */
function device(srv, saved = {}) {
  const box = { ...saved }, tabs = [], locks = new Map();
  const dev = { box, tabs, full: false };
  const locksApi = { request: (name, fn) => { const p = (locks.get(name) || Promise.resolve()).then(fn); locks.set(name, p.catch(() => {})); return p; } };
  dev.tab = ({ search = '', events = true, withLocks = true } = {}) => {
    const on = {}, tab = { timers: [], closed: false, events };
    const listen = (n, f) => { (on[n] ||= []).push(f); };
    const emit = (key, newValue) => { for (const t of tabs) if (t !== tab && t.events && !t.closed) t.fire('storage', { key, newValue }); };
    tab.fire = (n, e = {}) => (on[n] || []).forEach(f => f(e));
    const doc = { hidden: false, documentElement: { dataset: {} }, addEventListener: listen };
    const ctx = {
      Date, URLSearchParams, AbortSignal, TypeError, crypto: { randomUUID }, console, location: { search }, document: doc,
      navigator: withLocks ? { locks: locksApi, onLine: true } : {}, matchMedia: () => ({ matches: true }), addEventListener: listen,
      setInterval: (f, ms) => { tab.every = { f, ms }; },
      setTimeout: (f, ms) => { const t = { f, ms }; tab.timers.push(t); return t; },
      clearTimeout: t => { tab.timers = tab.timers.filter(x => x !== t); },
      fetch: async (...a) => { const r = await srv.fetch(...a); if (tab.closed) await new Promise(() => {}); return r; },
      localStorage: {
        getItem: k => box[k] ?? null,
        setItem: (k, v) => { if (dev.full) throw new Error('quota'); if (box[k] === String(v)) return; box[k] = String(v); emit(k, box[k]); },
        removeItem: k => { if (k in box) { delete box[k]; emit(k, null); } },
      },
    };
    ctx.window = ctx;
    Object.assign(tab, vm.runInNewContext(code + ';({ S, Store, Cloud, Money, newId, emptyData })', ctx), { doc, nav: ctx.navigator });
    tab.heard = [];
    tab.Cloud.onChange = what => tab.heard.push(what);
    tab.add = (note, more = {}) => { const o = { id: randomUUID(), type: 'exp', amt: 10, cur: 'BYN', cat: 'Продукты', date: '2026-12-01', note, ...more }; tab.S.data.ops.unshift(o); tab.Store.save(); return o; };
    tab.goal = (name, more = {}) => { const g = { id: randomUUID(), name, amt: 500, cur: 'BYN', base: 0, due: '', ...more }; tab.S.data.goals.push(g); tab.Store.save(); return g; };
    tab.del = note => { tab.S.data.ops = tab.S.data.ops.filter(o => o.note !== note); tab.Store.save(); };
    tab.edit = (note, more) => { Object.assign(tab.S.data.ops.find(o => o.note === note), more); tab.Store.save(); };
    tabs.push(tab);
    return tab;
  };
  return dev;
}
const PASS = 'password-1';
async function pair() {
  const srv = fakeServer(), d1 = device(srv), d2 = device(srv), a = d1.tab(), b = d2.tab();
  await a.Cloud.signup('a@example.com', PASS);
  await a.Cloud.sync();
  await b.Cloud.login('a@example.com', PASS);
  const uid = a.Cloud.user.id;
  return { srv, d1, d2, a, b, uid, me: srv.users.get(uid) };
}
const notes = me => [...me.operations.values()].map(o => o.note).sort();

test('слияние: правки, удаления и новые записи с двух сторон', () => {
  const { Cloud } = device(fakeServer()).tab();
  const op = (id, amt = 1) => ({ id, type: 'exp', amt, cur: 'BYN', cat: 'x', date: '2026-01-01', note: '' });
  const d = (...ops) => ({ cur: 'BYN', ops, goals: [], budgets: {}, cats: [] });
  const go = (b, l, r) => Object.fromEntries(plain(Cloud.merge(b, l, r)).ops.map(o => [o.id, o.amt]));
  assert.deepEqual(go(d(op('1')), d(op('1', 2)), d(op('1'))), { 1: 2 });
  assert.deepEqual(go(d(op('1')), d(op('1')), d(op('1', 3))), { 1: 3 });
  assert.deepEqual(go(d(op('1')), d(op('1', 2)), d(op('1', 3))), { 1: 2 });
  assert.deepEqual(go(d(op('1')), d(op('1')), d()), {});
  assert.deepEqual(go(d(op('1')), d(), d(op('1'))), {});
  assert.deepEqual(go(d(op('1')), d(op('1', 2)), d()), { 1: 2 });
  assert.deepEqual(go(d(op('1')), d(), d(op('1', 3))), { 1: 3 });
  assert.deepEqual(go(null, d(op('1')), d(op('2'))), { 1: 1, 2: 1 });
});

test('цель удалили, а на другом устройстве в неё внесли деньги: остаются и цель, и взнос', () => {
  const { Cloud } = device(fakeServer()).tab();
  const g = { id: 'g', name: 'Отпуск', amt: 5, cur: 'BYN', base: 0, due: '' };
  const o = (id, goalId) => ({ id, type: 'goal', amt: 1, cur: 'BYN', cat: 'Цели', date: '2026-01-01', note: '', goalId });
  const d = (ops, goals) => ({ cur: 'BYN', ops, goals, budgets: {}, cats: [] });
  for (const flip of [false, true]) {
    const gone = d([], []), more = d([o('1', 'g'), o('2', 'g')], [g]);
    const r = plain(Cloud.merge(d([o('1', 'g')], [g]), flip ? more : gone, flip ? gone : more));
    assert.deepEqual([r.goals.length, r.ops.map(x => [x.id, x.goalId]).sort()], [1, [['1', 'g'], ['2', 'g']]]);
  }
  const lost = plain(Cloud.merge(null, d([o('1', 'nowhere')], []), d([], [])));
  assert.deepEqual([lost.ops.length, 'goalId' in lost.ops[0]], [1, false]);
});

test('два устройства: записи, правки, удаления, цели, лимиты и категории сходятся', async () => {
  const { a, b, me } = await pair();
  const g = a.goal('Отпуск');
  a.add('взнос', { type: 'goal', goalId: g.id });
  a.add('кофе'); a.add('хлеб');
  a.S.data.budgets['Продукты'] = { amt: 300, cur: 'BYN' };
  a.S.data.cats.push({ name: 'Кот', icon: 'cat-duotone' });
  a.S.data.cur = 'USD';
  a.Store.save();
  await a.Cloud.sync(); await b.Cloud.sync();
  assert.deepEqual(ids(b.S.data), ['взнос', 'кофе', 'хлеб']);
  assert.equal(b.S.data.ops.find(o => o.note === 'взнос').goalId, g.id);
  assert.deepEqual([b.S.data.cur, plain(b.S.data.budgets), plain(b.S.data.cats)], ['USD', { 'Продукты': { amt: 300, cur: 'BYN' } }, [{ name: 'Кот', icon: 'cat-duotone' }]]);
  b.edit('кофе', { amt: 77 }); b.del('хлеб'); delete b.S.data.budgets['Продукты']; b.Store.save();
  a.add('чай');
  await b.Cloud.sync(); await a.Cloud.sync(); await b.Cloud.sync();
  assert.deepEqual([ids(a.S.data), ids(b.S.data), notes(me)], Array(3).fill(['взнос', 'кофе', 'чай']));
  assert.equal(a.S.data.ops.find(o => o.note === 'кофе').amt, 77);
  assert.deepEqual([plain(a.S.data.budgets), a.Cloud.status], [{}, 'saved']);
});

test('повторная сверка без правок ничего не отправляет', async () => {
  const { srv, a } = await pair();
  a.add('раз'); await a.Cloud.sync();
  srv.log.length = 0;
  await a.Cloud.sync();
  assert.deepEqual(srv.log.map(x => x.path), ['/rest/v1/rpc/sync_pull']);
});

test('запись, правка и удаление во время отправки не теряются', async () => {
  const { srv, a, me } = await pair();
  a.add('старая'); a.add('лишняя'); await a.Cloud.sync();
  a.add('первая');
  srv.after = path => {
    if (!path.endsWith('sync_push')) return;
    srv.after = null;
    a.add('вторая'); a.edit('первая', { amt: 99 }); a.del('лишняя');
  };
  await a.Cloud.sync();
  assert.deepEqual(ids(a.S.data), ['вторая', 'первая', 'старая']);
  assert.ok(a.timers.length, 'досылка назначена');
  await a.Cloud.sync();
  assert.deepEqual(notes(me), ['вторая', 'первая', 'старая']);
  assert.equal([...me.operations.values()].find(o => o.note === 'первая').amt, 99);
});

test('вкладку закрыли посреди отправки: новая досылает без копий', async () => {
  const { srv, d1, a, me } = await pair();
  a.add('до'); 
  await new Promise(done => { srv.after = path => { if (path.endsWith('sync_push')) { srv.after = null; a.add('в последний миг'); a.closed = true; done(); } }; a.Cloud.sync(); });
  d1.tabs.length = 0;
  const again = device(srv, d1.box).tab();
  assert.deepEqual(ids(again.S.data), ['в последний миг', 'до']);
  assert.ok(again.timers.length, 'сверка назначена при старте');
  await again.Cloud.sync();
  assert.deepEqual(notes(me), ['в последний миг', 'до']);
});

test('без сети записи ждут, пауза растёт, потом уходят; потерянный ответ не создаёт копий', async () => {
  const { srv, a, me } = await pair();
  srv.offline = true;
  a.add('в метро');
  await a.Cloud.sync();
  const first = a.timers[0].ms;
  await a.Cloud.sync();
  assert.deepEqual([a.Cloud.status, a.timers.length, a.timers[0].ms > first], ['offline', 1, true]);
  srv.offline = false;
  srv.after = path => { if (path.endsWith('sync_push')) { srv.offline = true; srv.after = null; } };
  await a.Cloud.sync();
  assert.equal(a.Cloud.status, 'offline');
  srv.offline = false;
  a.fire('online');
  assert.equal(a.timers[0].ms, 0);
  await a.Cloud.sync();
  assert.deepEqual([notes(me), ids(a.S.data), a.Cloud.status], [['в метро'], ['в метро'], 'saved']);
});

test('отправка дошла, ответ потерялся: удалённое потом не воскресает', async () => {
  const { srv, a, b, me } = await pair();
  a.add('старая'); await a.Cloud.sync();
  a.add('новая'); a.edit('старая', { amt: 55 });
  srv.after = path => { if (path.endsWith('sync_push')) { srv.offline = true; srv.after = null; } };
  await a.Cloud.sync();
  assert.deepEqual([a.Cloud.status, notes(me)], ['offline', ['новая', 'старая']]);
  a.del('новая'); a.del('старая');
  srv.offline = false;
  await a.Cloud.sync(); await b.Cloud.sync();
  assert.deepEqual([ids(a.S.data), ids(b.S.data), notes(me)], [[], [], []]);
});

test('ключ доступа обновляется сам, две вкладки не выбивают друг друга', async () => {
  const { srv, d1, a, me } = await pair();
  const a2 = d1.tab();
  srv.access.clear();
  a.add('первая'); a2.add('вторая');
  srv.log.length = 0;
  await Promise.all([a.Cloud.sync(), a2.Cloud.sync()]);
  assert.equal(srv.log.filter(x => x.path.includes('refresh_token')).length, 1);
  assert.deepEqual([a.Cloud.status, a2.Cloud.status, notes(me)], ['saved', 'saved', ['вторая', 'первая']]);
});

test('вход истёк: записи целы и досылаются после нового входа', async () => {
  const { srv, a, me } = await pair();
  srv.access.clear(); srv.refresh.clear();
  a.add('без входа');
  await a.Cloud.sync();
  assert.deepEqual([a.Cloud.status, ids(a.S.data)], ['expired', ['без входа']]);
  await a.Cloud.login('a@example.com', PASS);
  assert.deepEqual([a.Cloud.status, notes(me)], ['saved', ['без входа']]);
});

test('вход истёк и вошёл другой человек: данные не смешались, неотправленное дождалось хозяина', async () => {
  const { srv, a, me } = await pair();
  srv.access.clear(); srv.refresh.clear();
  a.add('секрет А');
  await a.Cloud.sync();
  await a.Cloud.signup('b@example.com', PASS);
  await a.Cloud.sync();
  assert.deepEqual([a.Cloud.user.email, ids(a.S.data)], ['b@example.com', []]);
  a.add('запись Б'); await a.Cloud.sync();
  await a.Cloud.logout();
  await a.Cloud.login('a@example.com', PASS);
  assert.deepEqual([ids(a.S.data), notes(me)], [['секрет А'], ['секрет А']]);
});

test('аккаунт сменили посреди запроса: ответ прошлого никуда не попал', async () => {
  for (const step of ['sync_pull', 'sync_push']) {
    const { srv, d1, a, me } = await pair();
    const a2 = d1.tab();
    a.add('секрет А'); await a.Cloud.sync();
    a.add('ещё А');
    let swapped;
    srv.after = path => {
      if (!path.endsWith(step)) return;
      srv.after = null;
      return (swapped = a2.Cloud.logout({ force: true }).then(() => a2.Cloud.signup('b@example.com', PASS)));
    };
    await a.Cloud.sync(); await swapped;
    await a.Cloud.sync(); await a2.Cloud.sync();
    const bob = [...srv.users.values()].find(u => u.email === 'b@example.com');
    assert.deepEqual([ids(a.S.data), ids(a2.S.data), notes(bob), a.Cloud.user.id === bob.id], [[], [], [], true], step);
    assert.ok(notes(me).includes('секрет А'));
    assert.ok(!Object.keys(d1.box).some(k => k.includes(me.id)), 'копия А стёрта');
  }
});

test('вкладка не узнала о смене аккаунта: её запись не уходит чужому и не теряется', async () => {
  const { srv, d1, a, me } = await pair();
  const deaf = d1.tab({ events: false });
  await a.Cloud.logout();
  await a.Cloud.signup('b@example.com', PASS);
  deaf.add('запись А');
  await deaf.Cloud.sync(); await a.Cloud.sync();
  const bob = [...srv.users.values()].find(u => u.email === 'b@example.com');
  assert.deepEqual([notes(bob), ids(a.S.data), ids(deaf.S.data)], [[], [], []]);
  await a.Cloud.logout();
  await a.Cloud.login('a@example.com', PASS);
  assert.deepEqual(notes(me), ['запись А']);
});

test('две вкладки, даже без событий, не затирают записи друг друга', async () => {
  for (const events of [true, false]) {
    const { d1, a, me } = await pair();
    const a2 = d1.tab({ events });
    a.add('раз'); a2.add('два'); a.add('три'); a2.del('два');
    await a.Cloud.sync(); await a2.Cloud.sync();
    assert.deepEqual([notes(me), ids(JSON.parse(d1.box[a.Store.DATA]))], [['раз', 'три'], ['раз', 'три']]);
  }
  const g = device(fakeServer()), t1 = g.tab(), t2 = g.tab({ events: false });
  t1.add('гость 1'); t2.add('гость 2');
  assert.deepEqual(ids(JSON.parse(g.box['fincompass.data'])), ['гость 1', 'гость 2']);
});

test('выход: сначала досылает, без сети отказывается, force выходит', async () => {
  const { srv, d1, a, uid, me } = await pair();
  a.add('успела'); await a.Cloud.logout();
  assert.deepEqual([notes(me), a.Cloud.user, a.Cloud.status, ids(a.S.data)], [['успела'], null, 'guest', []]);
  assert.ok(!Object.keys(d1.box).some(k => k.includes(uid) || k === 'fincompass.session'));
  await a.Cloud.login('a@example.com', PASS);
  srv.offline = true;
  a.add('не ушла');
  await assert.rejects(a.Cloud.logout(), { code: 'unsynced' });
  assert.deepEqual([ids(a.S.data), a.Cloud.user.id], [['не ушла', 'успела'], uid]);
  await a.Cloud.logout({ force: true });
  assert.equal(a.Cloud.user, null);
});

test('перенос гостевых записей: номера, связи, без копий при повторе и обрыве', async () => {
  const srv = fakeServer();
  const guest = { cur: 'EUR', goals: [{ id: 'g1', name: 'Дом', amt: 100, cur: 'EUR', base: 0, due: '' }], budgets: {}, cats: [], ops: [
    { id: 'old1', type: 'goal', amt: 5, cur: 'EUR', cat: 'Цели', date: '2026-05-05', note: 'взнос', goalId: 'g1' },
    { id: 'old2', type: 'exp', amt: 7, cur: 'EUR', cat: 'Еда', date: '2026-05-05', note: 'обед' }] };
  const d = device(srv, { 'fincompass.data': JSON.stringify(guest) }), a = d.tab();
  await a.Cloud.signup('a@example.com', PASS);
  assert.deepEqual([ids(a.S.data), a.Cloud.guestData().ops.length], [[], 2]);
  const midway = () => d.box['fincompass.data'];
  a.Cloud.adoptGuest();
  assert.equal(a.Cloud.guestData(), null);
  assert.equal(a.Cloud.adoptGuest(), false);
  await a.Cloud.sync();
  const me = srv.users.get(a.Cloud.user.id), [goal] = me.goals.values();
  assert.deepEqual([notes(me), me.cur, [...me.operations.values()].find(o => o.note === 'взнос').goal_id], [['взнос', 'обед'], 'EUR', goal.id]);
  assert.equal(JSON.parse(midway()).ops.length, 0);
  // Обрыв между записью в аккаунт и очисткой гостя: гостевые остались с теми же номерами.
  d.box['fincompass.data'] = JSON.stringify(a.S.data);
  a.Cloud.adoptGuest(); await a.Cloud.sync();
  assert.deepEqual(notes(me), ['взнос', 'обед']);
});

test('отказ от переноса: гостевые записи остаются на месте', async () => {
  const srv = fakeServer(), d = device(srv), a = d.tab();
  a.add('гостевая');
  await a.Cloud.signup('a@example.com', PASS);
  a.Cloud.skipGuest();
  assert.equal(a.Cloud.guestData(), null);
  await a.Cloud.logout();
  assert.deepEqual(ids(a.S.data), ['гостевая']);
});

test('одна негодная строка не держит остальные, при массовом отказе нет шквала запросов', async () => {
  const { srv, a, me } = await pair();
  srv.reject = o => o.note === 'плохая';
  for (let i = 0; i < 9; i++) a.add('n' + i);
  a.add('плохая');
  await a.Cloud.sync();
  assert.deepEqual([me.operations.size, a.S.data.ops.length, a.Cloud.status], [9, 10, 'error']);
  srv.reject = () => true;
  for (let i = 0; i < 1500; i++) a.S.data.ops.push({ ...a.S.data.ops[0], id: randomUUID(), note: 'm' + i });
  a.Store.save();
  srv.log.length = 0;
  await a.Cloud.sync();
  assert.ok(srv.log.length < 80, String(srv.log.length));
  srv.reject = null;
  await a.Cloud.sync();
  assert.deepEqual([me.operations.size, a.S.data.ops.length, a.Cloud.status], [1510, 1510, 'saved']);
});

test('приведение к правилам базы ничего не теряет и устойчиво', () => {
  const { Cloud } = device(fakeServer()).tab();
  const d = { cur: 'XXX', cats: [{ name: ' Кот ', icon: '' }], budgets: { ['я'.repeat(80)]: { amt: 1.005, cur: 'BYN' } }, goals: [], ops: [
    { id: 1, type: 'exp', amt: 0, cur: 'BYN', cat: '', date: '0202-01-01', note: '😀'.repeat(600) },
    { id: 2, type: 'goal', amt: -5, cur: 'BYN', cat: 'Цели', date: '2026-02-31', note: '\ud800', goalId: 'нет' }] };
  const once = plain(Cloud.clean(d));
  assert.deepEqual(plain(Cloud.clean(once)), once);
  assert.deepEqual([once.ops.length, once.ops[0].amt, once.ops[0].date, [...once.ops[0].note].length, once.ops[1].amt, 'goalId' in once.ops[1]], [2, 0.01, '1900-01-01', 500, -5, false]);
});

test('хранилище переполнено: свежая запись живёт в памяти и уходит в облако', async () => {
  const { d1, a, me } = await pair();
  a.add('раньше'); await a.Cloud.sync();
  d1.full = true;
  a.add('не влезла');
  await a.Cloud.sync();
  assert.deepEqual([ids(a.S.data), notes(me)], [['не влезла', 'раньше'], ['не влезла', 'раньше']]);
  d1.full = false;
  await a.Cloud.sync();
  assert.deepEqual([ids(JSON.parse(d1.box[a.Store.DATA])), notes(me)], [['не влезла', 'раньше'], ['не влезла', 'раньше']]);
});

test('пароль, коды, удаление и понятные ошибки', async () => {
  const { srv, d1, a, uid } = await pair();
  await assert.rejects(a.Cloud.signup('a@example.com', 'чужой пароль'), { code: 'email_taken' });
  await assert.rejects(a.Cloud.login('a@example.com', 'мимо'), { code: 'bad_credentials' });
  await assert.rejects(a.Cloud.changePassword('мимо', 'password-2'), { code: 'bad_credentials' });
  await a.Cloud.changePassword(PASS, 'password-2');
  assert.equal(await a.Cloud.newCode('password-2'), 'CODE-3');
  await assert.rejects(a.Cloud.recover('a@example.com', 'нет', 'password-3'), { code: 'bad_code' });
  assert.deepEqual(plain(await a.Cloud.recover('a@example.com', 'CODE-3', 'password-3')), { code: 'CODE-2' });
  await assert.rejects(a.Cloud.remove('мимо'), { code: 'bad_credentials' });
  await a.Cloud.remove('password-3');
  assert.deepEqual([a.Cloud.user, srv.users.size, Object.keys(d1.box).some(k => k.includes(uid))], [null, 0, false]);
});

test('гость и пример в сеть не ходят, пример не показывает вошедшего', async () => {
  const srv = fakeServer(), g = device(srv).tab();
  g.add('гость'); await g.Cloud.sync();
  assert.deepEqual([g.Cloud.user, g.Cloud.status, g.timers.length], [null, 'guest', 0]);
  const { srv: s2, d1 } = await pair(), before = JSON.stringify(d1.box);
  s2.log.length = 0;
  const demo = d1.tab({ search: '?demo' });
  demo.add('пример'); await demo.Cloud.sync();
  demo.fire('online'); demo.fire('visibilitychange');
  assert.deepEqual([demo.Cloud.user, demo.S.demo, s2.log.length, demo.timers.length, JSON.stringify(d1.box) === before], [null, true, 0, 0, true]);
  assert.equal(srv.log.length, 0);
});

test('без navigator.locks всё работает', async () => {
  const { srv, d2, me } = await pair();
  const t = device(srv, d2.box).tab({ withLocks: false });
  srv.access.clear();
  t.add('старый браузер');
  await t.Cloud.sync();
  assert.deepEqual([t.Cloud.status, notes(me)], ['saved', ['старый браузер']]);
});

test('случайные действия на двух устройствах и трёх вкладках со сбоями: ничего не пропало и не воскресло', async () => {
  for (let seed = 1; seed <= 25; seed++) {
    let x = seed * 7919;
    const rnd = n => (x = (x * 48271) % 2147483647) % n;
    const { srv, d1, a, b, me } = await pair();
    const tabs = [a, b, d1.tab()], added = new Set(), deleted = new Set();
    let n = 0;
    const act = () => {
      const t = tabs[rnd(3)], list = t.S.data.ops;
      if (rnd(3) || !list.length) { const note = `s${seed}-${n++}`; t.add(note); added.add(note); }
      else { const { note } = list[rnd(list.length)]; t.del(note); deleted.add(note); }
    };
    // Сбой до запроса, после него (ответ потерян) или действие человека посреди ожидания.
    srv.before = () => { if (!rnd(6)) throw new TypeError('обрыв'); if (!rnd(3)) act(); };
    srv.after = () => { if (!rnd(6)) throw new TypeError('обрыв'); if (!rnd(3)) act(); };
    for (let i = 0; i < 25; i++) { act(); if (!rnd(2)) await Promise.all(tabs.filter(() => rnd(2)).map(t => t.Cloud.sync())); }
    srv.before = srv.after = null;
    for (let i = 0; i < 2; i++) for (const t of tabs) await t.Cloud.sync();
    const want = [...added].filter(k => !deleted.has(k)).sort();
    assert.deepEqual([notes(me), ...tabs.map(t => ids(t.S.data))], Array(4).fill(want), 'seed ' + seed);
  }
});

/** Сервер всё сделал, но ответ на этот путь не дошёл. */
const loseReply = (srv, end) => { srv.after = path => { if (path.endsWith(end)) { srv.after = null; throw new TypeError('обрыв'); } }; };
const count = (srv, part) => srv.log.filter(x => x.path.includes(part)).length;

test('смена владельца приходит отдельным событием, правки: обычным', async () => {
  const { d1, a, b } = await pair(), a2 = d1.tab();
  a.heard.length = b.heard.length = 0;
  a.add('раз');
  assert.deepEqual([a2.heard, a2.Store.owner === a.Store.owner], [['data'], true]);
  await a.Cloud.sync(); await b.Cloud.sync();
  assert.ok(b.heard.includes('data') && !b.heard.includes('owner'));
  a2.heard.length = 0;
  await a.Cloud.logout();
  assert.ok(a.heard.includes('owner'));
  assert.deepEqual([a2.heard.filter(Boolean), a2.Store.owner, ids(a2.S.data)], [['owner'], null, []]);
  await a.Cloud.signup('b@example.com', PASS);
  assert.deepEqual(a2.heard.filter(x => x === 'owner').length, 2);
  a2.heard.length = 0;
  await a.Cloud.remove(PASS);
  assert.ok(a2.heard.includes('owner'));
});

test('начатое при А не сохраняется под Б, даже по старой ссылке на данные', async () => {
  const { srv, d1, a } = await pair(), a2 = d1.tab(), old = a2.S.data;
  await a.Cloud.logout();
  await a.Cloud.signup('b@example.com', PASS);
  old.ops.push({ id: randomUUID(), type: 'exp', amt: 1, cur: 'BYN', cat: 'x', date: '2026-12-01', note: 'от А' });
  a2.Store.save();
  await a2.Cloud.sync(); await a.Cloud.sync();
  const bob = [...srv.users.values()].find(u => u.email === 'b@example.com');
  assert.deepEqual([notes(bob), ids(a.S.data), ids(a2.S.data)], [[], [], []]);
});

test('очистка стирает и то, чего вкладка ещё не видела, валюта остаётся', async () => {
  const { a, b, me } = await pair();
  a.S.data.cur = 'EUR'; a.goal('Цель'); a.add('своя'); await a.Cloud.sync();
  await b.Cloud.sync(); b.add('с телефона'); b.S.data.cats.push({ name: 'Кот', icon: 'x' }); b.S.data.budgets['Кот'] = { amt: 5, cur: 'EUR' }; b.Store.save();
  await b.Cloud.sync();
  assert.deepEqual(plain(await a.Cloud.wipe()), { ok: true });
  assert.deepEqual([me.operations.size, me.goals.size, me.categories.size, me.budgets.size, me.cur], [0, 0, 0, 0, 'EUR']);
  await b.Cloud.sync(); await a.Cloud.sync();
  for (const t of [a, b]) assert.deepEqual(plain(t.S.data), { cur: 'EUR', ops: [], goals: [], budgets: {}, cats: [] });
});

test('очистка без связи, с истёкшим входом и с потерянным ответом ничего не стирает', async () => {
  const { srv, a, b, me } = await pair();
  a.add('раз'); a.add('два'); await a.Cloud.sync();
  srv.offline = true;
  assert.deepEqual(plain(await a.Cloud.wipe()), { ok: false, error: 'offline' });
  srv.offline = false;
  await a.Cloud.sync();
  assert.deepEqual([ids(a.S.data), notes(me)], [['два', 'раз'], ['два', 'раз']]);
  loseReply(srv, 'sync_push');
  assert.deepEqual(plain(await a.Cloud.wipe()), { ok: false, error: 'offline' });
  assert.deepEqual(ids(a.S.data), ['два', 'раз']);
  await a.Cloud.sync(); await b.Cloud.sync();
  assert.deepEqual([ids(a.S.data), ids(b.S.data), notes(me)], Array(3).fill(['два', 'раз']));
  srv.access.clear(); srv.refresh.clear();
  assert.deepEqual(plain(await a.Cloud.wipe()), { ok: false, error: 'expired' });
  assert.deepEqual(ids(a.S.data), ['два', 'раз']);
});

test('очистка: запись и правка, сделанные между чтением и стиранием, целы', async () => {
  for (const step of ['sync_pull', 'sync_push']) {
    const { srv, d1, a, me } = await pair(), a2 = d1.tab();
    a.add('старая'); a.add('правка'); await a.Cloud.sync();
    srv.after = path => { if (path.endsWith(step)) { srv.after = null; a.add('новая'); a2.edit('правка', { amt: 77 }); } };
    assert.deepEqual(plain(await a.Cloud.wipe()), { ok: true });
    await a.Cloud.sync();
    assert.deepEqual([ids(a.S.data), ids(a2.S.data), notes(me)], Array(3).fill(['новая', 'правка']), step);
  }
});

test('очистка не трогает другого человека, если аккаунт сменили в ожидании', async () => {
  const { srv, d1, a, me } = await pair(), a2 = d1.tab();
  a.add('запись А'); await a.Cloud.sync();
  let swap;
  srv.after = path => { if (path.endsWith('sync_pull')) { srv.after = null; return (swap = a2.Cloud.logout({ force: true }).then(() => a2.Cloud.signup('b@example.com', PASS)).then(() => a2.add('запись Б'))); } };
  assert.deepEqual(plain(await a.Cloud.wipe()), { ok: false, error: 'switched' });
  await swap; await a2.Cloud.sync();
  assert.deepEqual([notes(me), ids(a2.S.data)], [['запись А'], ['запись Б']]);
});

test('очистка у гостя сразу и без сети', async () => {
  const srv = fakeServer(), g = device(srv).tab();
  g.add('раз');
  assert.deepEqual([plain(await g.Cloud.wipe()), ids(g.S.data), srv.log.length], [{ ok: true }, [], 0]);
});

test('ответ регистрации потерян: человек вошёл, кода нет, валюта его', async () => {
  const srv = fakeServer(), a = device(srv).tab();
  a.S.data.cur = 'EUR'; a.Store.save();
  loseReply(srv, 'account');
  assert.deepEqual(plain(await a.Cloud.signup('a@example.com', PASS)), { codeLost: true });
  assert.deepEqual([a.Cloud.user.email, a.S.data.cur, count(srv, 'grant_type=password')], ['a@example.com', 'EUR', 1]);
  // Повторная регистрация с тем же паролем: тот же случай. С чужим паролем: прежняя ошибка.
  const b = device(srv).tab();
  assert.deepEqual(plain(await b.Cloud.signup('a@example.com', PASS)), { codeLost: true });
  const c = device(srv).tab();
  srv.log.length = 0;
  await assert.rejects(c.Cloud.signup('a@example.com', 'не тот пароль'), { code: 'email_taken' });
  assert.deepEqual([c.Cloud.user, count(srv, 'grant_type=password')], [null, 1]);
});

test('без сети и при отказе лишних попыток входа нет', async () => {
  const srv = fakeServer(), a = device(srv).tab();
  srv.offline = true;
  await assert.rejects(a.Cloud.signup('a@example.com', PASS), { code: 'offline' });
  a.nav.onLine = false; srv.log.length = 0;
  await assert.rejects(a.Cloud.signup('a@example.com', PASS), { code: 'offline' });
  assert.equal(srv.log.length, 1);
  a.nav.onLine = true; srv.offline = false; srv.log.length = 0;
  await assert.rejects(a.Cloud.recover('a@example.com', 'нет', PASS), { code: 'bad_code' });
  assert.equal(count(srv, 'grant_type=password'), 0);
});

test('потерянный ответ восстановления, нового кода и смены пароля', async () => {
  const { srv, a, me } = await pair();
  await a.Cloud.logout();
  loseReply(srv, 'account');
  assert.deepEqual(plain(await a.Cloud.recover('a@example.com', 'CODE-1', 'password-2')), { codeLost: true });
  loseReply(srv, 'account');
  await assert.rejects(a.Cloud.newCode('password-2'), { code: 'code_unknown' });
  loseReply(srv, 'account');
  await a.Cloud.changePassword('password-2', 'password-3');
  assert.equal(me.password, 'password-3');
  srv.before = path => { if (path.endsWith('account')) { srv.before = null; throw new TypeError('обрыв'); } };
  await assert.rejects(a.Cloud.changePassword('password-3', 'password-4'), { code: 'offline' });
});

test('порядок внутри дня одинаков на всех устройствах и не меняется от правки', async () => {
  const { srv, d2, a, b, me } = await pair();
  const push = (t, note) => { t.S.data.ops.push({ id: randomUUID(), type: 'exp', amt: 1, cur: 'BYN', cat: 'x', date: '2026-12-01', note }); t.Store.save(); };
  const seq = t => plain(t.S.data.ops).map(o => o.note);
  for (const n of ['1', '2', '3']) push(a, n);
  await a.Cloud.sync(); await b.Cloud.sync();
  push(b, '4'); await b.Cloud.sync(); await a.Cloud.sync();
  push(a, '5');
  const { at } = a.S.data.ops.find(o => o.note === '2');
  assert.ok(Number.isSafeInteger(at) && Math.abs(Date.now() - at) < 60000);
  a.edit('2', { amt: 9 });
  await a.Cloud.sync(); await b.Cloud.sync();
  me.operations = new Map([...me.operations].reverse()); // база порядок не обещает
  const c = device(srv).tab(); await c.Cloud.login('a@example.com', PASS);
  const again = device(srv, d2.box).tab();
  for (const t of [a, b, c, again]) assert.deepEqual(seq(t), ['1', '2', '3', '4', '5']);
  assert.equal(c.S.data.ops.find(o => o.note === '2').at, at);
  const day = t => plain(t.Money.filterOps(t.S.data.ops, { sort: 'date-d', rates: t.S.rates })).map(o => o.note);
  assert.deepEqual(day(a), day(c));
  // Отмена удаления возвращает запись на место.
  const gone = plain(a.S.data.ops[1]); a.del('2'); a.S.data.ops.push(gone); a.Store.save();
  assert.deepEqual(seq(a), ['1', '2', '3', '4', '5']);
});

test('старым и гостевым записям время назначается по их порядку, а устройства сходятся', async () => {
  const srv = fakeServer(), old = n => ({ id: randomUUID(), type: 'exp', amt: 1, cur: 'BYN', cat: 'x', date: '2026-05-05', note: n });
  const ops = ['б', 'а', 'в'].map(old), seq = t => plain(t.S.data.ops).map(o => o.note);
  const d = device(srv, { 'fincompass.data': JSON.stringify({ cur: 'BYN', ops, goals: [], budgets: {}, cats: [] }) }), a = d.tab();
  a.S.data.ops.push(old('новая')); a.Store.save();
  assert.deepEqual(seq(a), ['б', 'а', 'в', 'новая']);
  await a.Cloud.signup('a@example.com', PASS); a.Cloud.adoptGuest(); await a.Cloud.sync();
  const b = device(srv).tab(), me = srv.users.get(a.Cloud.user.id);
  await b.Cloud.login('a@example.com', PASS);
  assert.deepEqual(seq(b), ['б', 'а', 'в', 'новая']);
  // В базе записи ещё без времени, и два устройства назначают его одновременно.
  for (const o of me.operations.values()) delete o.at;
  for (const k of [a, b]) for (const o of k.S.data.ops) delete o.at;
  a.Store.save(); await new Promise(r => setTimeout(r, 5)); b.Store.save();
  await Promise.all([a.Cloud.sync(), b.Cloud.sync()]);
  await a.Cloud.sync(); await b.Cloud.sync();
  assert.deepEqual([seq(b), plain(b.S.data.ops)], [seq(a), plain(a.S.data.ops)]);
  srv.log.length = 0; await a.Cloud.sync(); await b.Cloud.sync();
  assert.equal(count(srv, 'sync_push'), 0);
});

test('сверка по focus и раз в минуту: только видимая вкладка, вход и сеть, без наложения', async () => {
  const RealNow = Date.now; let shift = 0; Date.now = () => RealNow() + shift;
  try {
    const { a } = await pair(); await a.Cloud.sync();
    const planned = act => { shift += 61000; const n = a.timers.length; act(); return a.timers.length - n; };
    assert.equal(a.every.ms, 60000);
    a.heard.length = 0;
    assert.equal(planned(() => a.every.f()), 1);
    await a.Cloud.sync();
    assert.deepEqual([a.heard, a.timers.length], [[], 0], 'статус не мигает');
    assert.equal(planned(() => { a.fire('focus'); a.fire('focus'); a.fire('visibilitychange'); }), 1);
    await a.Cloud.sync();
    a.doc.hidden = true; assert.equal(planned(() => a.every.f()), 0); a.doc.hidden = false;
    a.nav.onLine = false; assert.equal(planned(() => { a.every.f(); a.fire('focus'); }), 0); a.nav.onLine = true;
    const going = a.Cloud.sync(); await Promise.resolve();
    assert.equal(planned(() => { a.every.f(); a.fire('focus'); }), 0); await going;
    await a.Cloud.logout(); assert.equal(planned(() => { a.every.f(); a.fire('focus'); }), 0);
  } finally { Date.now = RealNow; }
});

test('пример: ни времени создания, ни событий, ни сети', async () => {
  const srv = fakeServer(), d = device(srv), t = d.tab({ search: '?demo' });
  t.Store.save(); t.fire('focus');
  assert.deepEqual([t.S.data.ops.some(o => 'at' in o), t.every, srv.log.length, Object.keys(d.box).length], [false, undefined, 0, 0]);
});

test('назначенное соседним устройством время не мешает правке и удалению', async () => {
  const { a, b, me } = await pair();
  a.add('правка'); a.add('лишняя'); await a.Cloud.sync(); await b.Cloud.sync();
  for (const o of me.operations.values()) o.at += 5000; // другое устройство назначило своё время
  b.edit('правка', { amt: 42 }); b.del('лишняя');
  await b.Cloud.sync(); await a.Cloud.sync();
  const [row] = me.operations.values();
  assert.deepEqual([notes(me), row.amt, a.S.data.ops[0].at, b.S.data.ops[0].at], [['правка'], 42, row.at, row.at]);
  assert.ok(row.at > Date.now(), 'время сервера главнее');
});
