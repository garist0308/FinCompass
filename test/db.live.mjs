// Живая проверка базы и функции account: node test/db.live.mjs
// Создаёт временных пользователей qa-…@example.com и удаляет их. При npm test сразу выходит.
// ONLY='часть названия' запускает выбранные проверки: полный прогон тратит 6 регистраций и 6 восстановлений из 20 в час.
// Ключ --limits вместо этого проверяет ограничение частоты (после него восстановление с этого адреса закрыто на час).
import assert from 'node:assert/strict';
import { randomUUID as uuid, randomBytes } from 'node:crypto';

// npm test подхватывает всё из папки test: там живую базу не трогаем.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const URL_ = process.env.SUPABASE_URL || 'https://ttwvhkrkoenedrozyigs.supabase.co';
const KEY = process.env.SUPABASE_KEY || 'sb_publishable_kXjZNpZg-BlJgKqJ71eD8g_FFRD56kH';
const http = async (path, body, { token, method = 'POST', headers = {} } = {}) => {
  const r = await fetch(URL_ + path, { method, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data = text; try { data = JSON.parse(text); } catch { /* пусто */ }
  return { status: r.status, data };
};
const account = (action, body = {}, token, headers) => http('/functions/v1/account', { action, ...body }, { token, headers });
const login = (email, password) => http('/auth/v1/token?grant_type=password', { email, password });
const rpc = (name, args, token) => http(`/rest/v1/rpc/${name}`, args ?? {}, { token });
const mail = () => `qa-${randomBytes(5).toString('hex')}@example.com`;
const PASS = 'Проверка-2026';
const users = [];
let failed = 0;
const only = process.env.ONLY && new RegExp(process.env.ONLY);
const check = async (name, fn) => { if (only && !only.test(name) && !/двух человек|удаление аккаунтов/.test(name)) return; try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message.split('\n').slice(0, 12).join('\n      ')); } };
async function person() {
  const u = { email: mail(), password: PASS };
  const s = await account('signup', u); assert.equal(s.status, 200, JSON.stringify(s)); u.code = s.data.code;
  users.push(u);
  const l = await login(u.email, u.password); assert.equal(l.status, 200, JSON.stringify(l.data)); u.token = l.data.access_token; u.id = l.data.user.id; u.refresh = l.data.refresh_token;
  return u;
}
const op = x => ({ id: uuid(), type: 'exp', amt: 12.5, cur: 'BYN', cat: 'Продукты', date: '2026-12-01', note: '', ...x });

let A, B; const goal = { id: uuid(), name: 'Ноутбук', amt: 3400, cur: 'BYN', base: 0, due: '' };
await check('регистрация и вход двух человек', async () => { [A, B] = await Promise.all([person(), person()]); assert.match(A.code, /^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/); });
if (!A || !B) process.exit(1);
try {
  if (process.argv.includes('--limits')) await limits();
  else await main();
} finally {
  await check('удаление аккаунтов', async () => { for (const u of users) { const r = await account('delete', { password: u.password }, u.token); assert.equal(r.status, 200, u.email + JSON.stringify(r)); assert.notEqual((await login(u.email, u.password)).status, 200); } });
  console.log(failed ? `провалено: ${failed}` : 'всё прошло'); process.exit(failed ? 1 : 0);
}
async function main() {
  await check('ошибки регистрации', async () => {
    for (const [b, code] of [[{ email: A.email.toUpperCase(), password: PASS }, 'email_taken'], [{ email: 'мимо', password: PASS }, 'bad_email'], [{ email: mail(), password: '1234567' }, 'weak_password'], [{ email: mail(), password: 'я'.repeat(40) }, 'weak_password']]) assert.equal((await account('signup', b)).data.error, code);
    assert.equal((await account('constructor')).status, 400);
  });
  const mine = op({ cat: 'Кафе', note: "'; drop table operations; --" }), fund = op({ type: 'goal', amt: 100, cat: 'Цели', goal_id: goal.id });
  await check('sync_push и sync_pull', async () => {
    const r = await rpc('sync_push', { changes: { cur: 'USD', upsert: { categories: [{ name: 'Кафе', icon: 'coffee-duotone' }], goals: [goal], operations: [mine, fund, op({ type: 'goal', amt: -10, cat: 'Цели', goal_id: goal.id })], budgets: [{ cat: 'Кафе', amt: 130.55, cur: 'BYN' }] }, remove: {} } }, A.token);
    assert.equal(r.status, 204, JSON.stringify(r.data));
    const d = (await rpc('sync_pull', {}, A.token)).data;
    assert.equal(d.cur, 'USD'); assert.equal(d.operations.length, 3); assert.equal(d.budgets[0].amt, 130.55); assert.equal(d.goals[0].due, null);
    assert.deepEqual(d.operations.find(o => o.id === mine.id), { ...mine, goal_id: null, at: null });
  });
  await check('повтор отправки ничего не дублирует, правка и удаление работают', async () => {
    await rpc('sync_push', { changes: { upsert: { operations: [{ ...mine, amt: 77 }] } } }, A.token);
    let d = (await rpc('sync_pull', {}, A.token)).data; assert.equal(d.operations.length, 3); assert.equal(d.operations.find(o => o.id === mine.id).amt, 77);
    await rpc('sync_push', { changes: { remove: { operations: [mine.id], budgets: ['Кафе'] } } }, A.token);
    d = (await rpc('sync_pull', {}, A.token)).data; assert.deepEqual([d.operations.length, d.budgets.length, d.cur], [2, 0, 'USD']);
  });
  await check('порядок внутри дня: date, at (пустые первыми), id', async () => {
    const day = '2026-11-11', list = [null, 1, 2, 3, 4, 5, 6, 7].map(n => op({ date: day, note: String(n), ...(n && { at: 1765000000000 + n }) }));
    const push = operations => rpc('sync_push', { changes: { upsert: { operations } } }, A.token);
    const order = async () => (await rpc('sync_pull', {}, A.token)).data.operations.filter(o => o.date === day);
    assert.equal((await push([...list].reverse())).status, 204); assert.deepEqual((await order()).map(o => o.note), list.map(o => o.note));
    const { at, ...old } = list[3]; assert.equal((await push([{ ...old, amt: 99 }, { ...list[4], at: null }])).status, 204);
    let now = await order(); assert.equal(now[3].amt, 99); assert.equal(now[3].at, at); assert.equal(now[4].at, list[4].at); assert.equal(now[0].at, null);
    await push([{ ...list[7], at: 5 }]); now = await order(); assert.equal(now[1].note, '7');
    for (const bad of [-1, 1.5, 7258118400001, 'NaN', 'x']) assert.equal((await push([op({ at: bad })])).status, 400, String(bad));
    const row = `/rest/v1/operations?id=eq.${list[1].id}`; await http(row, { at: 9 }, { token: B.token, method: 'PATCH' }); assert.deepEqual((await http(row + '&select=at', undefined, { token: B.token, method: 'GET' })).data, []);
    assert.equal((await http(row, { at: 9 }, { method: 'PATCH' })).status, 401); assert.equal((await order()).find(o => o.id === list[1].id).at, list[1].at);
    await rpc('sync_push', { changes: { remove: { operations: list.map(o => o.id) } } }, A.token); assert.equal((await order()).length, 0);
  });
  await check('ошибка в одной строке отменяет всю отправку', async () => {
    const r = await rpc('sync_push', { changes: { upsert: { operations: [op(), op({ amt: -5 })] } } }, A.token);
    assert.equal(r.status, 400); assert.equal((await rpc('sync_pull', {}, A.token)).data.operations.length, 2);
  });
  await check('NaN и бесконечность не принимаются', async () => {
    for (const bad of ['NaN', 'Infinity', '-Infinity', 1e14]) {
      for (const up of [{ operations: [op({ amt: bad })] }, { operations: [op({ type: 'goal', amt: bad })] }, { goals: [{ ...goal, id: uuid(), amt: bad }] }, { goals: [{ ...goal, id: uuid(), base: bad }] }, { budgets: [{ cat: 'Кафе', amt: bad, cur: 'BYN' }] }])
        assert.equal((await rpc('sync_push', { changes: { upsert: up } }, A.token)).status, 400, JSON.stringify(up));
      assert.equal((await http('/rest/v1/budgets', { cat: 'Прямо', amt: bad, cur: 'BYN' }, { token: A.token })).status, 400);
    }
    assert.equal((await rpc('sync_push', { changes: { upsert: { goals: [{ ...goal, id: uuid(), due: 'infinity' }] } } }, A.token)).status, 400);
  });
  await check('чужие строки не видны и не меняются через таблицы', async () => {
    for (const t of ['profiles', 'categories', 'goals', 'operations', 'budgets']) {
      const r = await http(`/rest/v1/${t}?user_id=eq.${A.id}`, undefined, { token: B.token, method: 'GET' }); assert.deepEqual(r.data, [], t);
    }
    const g = `/rest/v1/goals?id=eq.${goal.id}`;
    await http(g, { name: 'взлом' }, { token: B.token, method: 'PATCH' }); await http(g, undefined, { token: B.token, method: 'DELETE' });
    assert.equal((await http('/rest/v1/operations', { ...op(), user_id: A.id }, { token: B.token })).status, 403);
    assert.equal((await rpc('sync_pull', {}, A.token)).data.goals[0].name, 'Ноутбук');
  });
  await check('чужие строки не меняются через RPC, взнос в чужую цель невозможен', async () => {
    assert.equal((await rpc('sync_push', { changes: { upsert: { goals: [{ ...goal, name: 'взлом', user_id: A.id }], operations: [{ ...fund, amt: 1, user_id: A.id }] }, remove: {} } }, B.token)).status, 204);
    const other = { ...goal, id: uuid() };
    await rpc('sync_push', { changes: { upsert: { goals: [other] } } }, A.token);
    const x = op({ type: 'goal', cat: 'Цели', goal_id: other.id });
    await rpc('sync_push', { changes: { upsert: { operations: [x] }, remove: { goals: [other.id], operations: [fund.id] } } }, B.token);
    const b = (await rpc('sync_pull', {}, B.token)).data; assert.equal(b.operations.find(o => o.id === x.id).goal_id, null);
    assert.equal((await http('/rest/v1/operations', { ...op({ type: 'goal', cat: 'Цели', goal_id: other.id }) }, { token: B.token })).status, 409);
    const a = (await rpc('sync_pull', {}, A.token)).data; assert.equal(a.goals.length, 2); assert.equal(a.goals.find(q => q.id === goal.id).name, 'Ноутбук'); assert.equal(a.operations.find(o => o.id === fund.id).amt, 100);
  });
  await check('удаление цели убирает её взносы', async () => {
    await rpc('sync_push', { changes: { remove: { goals: [goal.id] } } }, A.token);
    assert.equal((await rpc('sync_pull', {}, A.token)).data.operations.length, 0);
  });
  await check('аноним ничего не видит и служебные функции закрыты', async () => {
    for (const t of ['profiles', 'categories', 'goals', 'operations', 'budgets']) assert.equal((await http(`/rest/v1/${t}`, undefined, { method: 'GET' })).status, 401, t);
    assert.equal((await rpc('sync_pull')).status, 401); assert.equal((await rpc('sync_push', { changes: {} })).status, 401);
    for (const token of [undefined, B.token]) for (const [f, a] of [['account_set_code', { p_user: A.id, p_hash: 'x' }], ['account_recover', { p_email: A.email, p_old: 'x', p_new: 'y', p_password: PASS }], ['account_change_password', { p_user: A.id, p_password: PASS, p_keep: null }], ['account_drop_unconfirmed', { p_email: A.email }], ['account_hit', { p_key: 'x', p_max: 1, p_minutes: 1 }]]) assert.ok([401, 403, 404].includes((await rpc(f, a, token)).status), f);
    assert.ok([404, 406].includes((await http('/rest/v1/recovery', undefined, { token: B.token, method: 'GET', headers: { 'Accept-Profile': 'private' } })).status));
  });
  await check('больше 1000 операций приходят целиком', async () => {
    const t0 = Date.now(); const r = await rpc('sync_push', { changes: { upsert: { operations: Array.from({ length: 5000 }, () => op()) } } }, B.token); assert.equal(r.status, 204, JSON.stringify(r.data));
    const t1 = Date.now(); assert.equal((await rpc('sync_pull', {}, B.token)).data.operations.length, 5001); console.log(`      5000 строк: запись ${t1 - t0} мс, чтение ${Date.now() - t1} мс`);
  });
  await check('потолок строк', async () => { const r = await rpc('sync_push', { changes: { upsert: { categories: Array.from({ length: 501 }, (_, i) => ({ name: 'к' + i, icon: 'x' })) } } }, B.token); assert.equal(r.status, 413, JSON.stringify(r)); });
  await check('новый код и удаление требуют пароль', async () => {
    assert.equal((await account('new-code', { password: 'не тот пароль' }, A.token)).data.error, 'bad_credentials'); assert.equal((await account('delete', { password: PASS })).data.error, 'bad_credentials');
    const r = await account('new-code', { password: PASS }, A.token); assert.equal(r.status, 200);
    assert.equal((await account('recover', { email: A.email, code: A.code, password: PASS })).data.error, 'bad_code'); A.code = r.data.code;
  });
  await check('восстановление: старые сессии и старый код не работают', async () => {
    assert.deepEqual((await account('recover', { email: mail(), code: A.code, password: PASS })).data, { error: 'bad_code' });
    const next = 'новый-пароль-1'; const r = await account('recover', { email: A.email, code: ' ' + A.code.toLowerCase().replaceAll('-', ' '), password: next }); assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal((await rpc('sync_pull', {}, A.token)).status, 401); assert.equal((await rpc('sync_push', { changes: { upsert: { operations: [op()] } } }, A.token)).status, 401);
    assert.deepEqual((await http('/rest/v1/profiles', undefined, { token: A.token, method: 'GET' })).data, []);
    assert.equal((await http('/auth/v1/token?grant_type=refresh_token', { refresh_token: A.refresh })).status, 400);
    assert.equal((await account('recover', { email: A.email, code: A.code, password: PASS })).data.error, 'bad_code');
    assert.equal((await login(A.email, PASS)).status, 400); A.code = r.data.code; A.password = next; A.token = (await login(A.email, next)).data.access_token; assert.equal((await rpc('sync_pull', {}, A.token)).status, 200);
  });
  await check('два восстановления сразу: проходит одно', async () => {
    const pass = ['гонка-пароль-1', 'гонка-пароль-2'];
    const rs = await Promise.all(pass.map(password => account('recover', { email: B.email, code: B.code, password })));
    assert.deepEqual(rs.map(x => x.status).sort(), [200, 401], JSON.stringify(rs)); const w = rs.findIndex(x => x.status === 200);
    assert.equal((await login(B.email, pass[1 - w])).status, 400); B.password = pass[w]; B.code = rs[w].data.code; B.token = (await login(B.email, B.password)).data.access_token; assert.ok(B.token);
  });
  await check('две регистрации сразу: одна проходит, вторая email_taken', async () => {
    const u = { email: mail(), password: PASS }; const rs = await Promise.all([account('signup', u), account('signup', u)]);
    const l = await login(u.email, PASS); if (l.status === 200) users.push({ ...u, token: l.data.access_token });
    assert.deepEqual(rs.map(x => x.data.error || 'ok').sort(), ['email_taken', 'ok'], JSON.stringify(rs)); assert.equal(l.status, 200);
  });
  await check('смена пароля: нужен старый, остальные сессии закрываются', async () => {
    const other = (await login(B.email, B.password)).data.access_token, next = 'смена-пароля-1';
    assert.equal((await account('change-password', { password: 'не тот пароль', next }, B.token)).data.error, 'bad_credentials');
    assert.equal((await account('change-password', { password: B.password, next: '1234567' }, B.token)).data.error, 'weak_password');
    assert.equal((await account('change-password', { password: B.password, next })).data.error, 'bad_credentials');
    const r = await account('change-password', { password: B.password, next }, B.token); assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal((await rpc('sync_pull', {}, other)).status, 401); assert.equal((await rpc('sync_pull', {}, B.token)).status, 200);
    assert.equal((await login(B.email, B.password)).status, 400); B.password = next; assert.equal((await login(B.email, next)).status, 200);
  });
  await check('прямая смена пароля и почты по одному токену запрещена', async () => {
    const put = body => http('/auth/v1/user', body, { token: B.token, method: 'PUT' });
    for (const password of ['1234567', 'прямая-смена-1']) { const r = await put({ password }); assert.ok(r.status >= 400, JSON.stringify(r)); assert.equal((await login(B.email, password)).status, 400); }
    const e = await put({ email: mail() }); console.log('      смена почты:', e.status, e.data.error_code); assert.ok(e.status >= 400);
    assert.equal((await login(B.email, B.password)).status, 200); assert.equal((await rpc('sync_pull', {}, B.token)).status, 200);
  });
  await check('удаление с чужим id трогает только свой аккаунт', async () => {
    const r = await account('delete', { password: B.password, id: A.id, user_id: A.id, email: A.email }, B.token); assert.equal(r.status, 200);
    users.splice(users.indexOf(B), 1); assert.notEqual((await login(B.email, B.password)).status, 200); assert.equal((await rpc('sync_pull', {}, A.token)).status, 200);
  });
  await check('слишком большое тело обрывается', async () => {
    const big = JSON.stringify({ action: 'signup', pad: 'x'.repeat(5000) }); assert.equal((await http('/functions/v1/account', JSON.parse(big))).status, 400);
    let sent = 0; const body = new ReadableStream({ async pull(c) { if (sent++ > 200) return c.close(); c.enqueue(new Uint8Array(16384).fill(32)); await new Promise(r => setTimeout(r, 20)); } });
    const status = await fetch(URL_ + '/functions/v1/account', { method: 'POST', headers: { apikey: KEY }, body, duplex: 'half' }).then(r => r.status, () => 'обрыв'); console.log('      поток без длины:', status, 'частей отправлено:', sent); assert.notEqual(status, 200);
  });
  await check('прямая регистрация мимо функции не даёт войти и не занимает почту', async () => {
    const email = mail(); const d = await http('/auth/v1/signup', { email, password: PASS }); console.log('      ответ:', d.status, d.data.error_code || (d.data.access_token ? 'ДАЛА СЕССИЮ' : 'создала заготовку'));
    assert.ok(!d.data.access_token); assert.notEqual((await login(email, PASS)).status, 200); await new Promise(r => setTimeout(r, 6000));
    const r = await account('signup', { email, password: 'другой-пароль' }); assert.equal(r.status, 200, JSON.stringify(r)); const l = await login(email, 'другой-пароль'); users.push({ email, password: 'другой-пароль', token: l.data.access_token }); assert.equal(l.status, 200);
    assert.notEqual((await http('/auth/v1/signup', {})).status, 200);
  });
}
async function limits() {
  await check('частота: чужие неверные коды не мешают владельцу, подделка адреса не помогает', async () => {
    const spoof = i => ({ 'X-Forwarded-For': `10.0.0.${i}`, 'X-Real-IP': `10.0.1.${i}`, Forwarded: `for=10.0.2.${i}` });
    for (let i = 0; i < (Number(process.env.TRIES) || 12); i++) assert.equal((await account('recover', { email: A.email, code: 'x', password: PASS }, undefined, spoof(i))).data.error, 'bad_code');
    const own = await account('recover', { email: A.email, code: A.code, password: PASS }); assert.equal(own.status, 200, JSON.stringify(own)); A.password = PASS; A.token = (await login(A.email, PASS)).data.access_token;
    const seen = []; for (let i = 0; i < 20 && seen.at(-1) !== 'rate_limited'; i++) seen.push((await account('recover', { email: mail(), code: 'x', password: PASS }, undefined, spoof(i))).data.error);
    assert.equal(seen.at(-1), 'rate_limited', seen.join());
    const cf = await account('recover', { email: mail(), code: 'x', password: PASS }, undefined, { 'CF-Connecting-IP': '10.9.9.9' }); assert.ok(cf.data?.error === 'rate_limited' || cf.status >= 400 && cf.data?.error !== 'bad_code', JSON.stringify(cf));
  });
}
