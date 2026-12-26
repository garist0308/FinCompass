import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from '../app.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

async function start(t, options) {
  const server = createApp({ publicDir, ...options });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const { port } = server.address();
  // http.request вместо fetch: fetch сам убирает «..» из адреса.
  return (path, { method = 'GET', body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port, host: '127.0.0.1', path, method, agent: false }, res => {
      let text = '';
      res.on('data', c => (text += c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const ask = messages => ({ method: 'POST', body: JSON.stringify({ model: 'gpt-4o', max_tokens: 9999, messages }) });
const hello = [{ role: 'user', content: 'Привет' }];

test('отдаёт приложение, но не файлы проекта', async t => {
  const get = await start(t);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/js/money.js')).status, 200);
  for (const p of ['/.env', '/server.js', '/../.env', '/..%2f.env', '/%2e%2e/package.json', '/js', '/%00', '/%']) {
    assert.ok([400, 404].includes((await get(p)).status), p);
  }
});

test('чат: модель и лимит токенов задаёт сервер, ключ не уходит клиенту', async t => {
  let sent;
  const fetchImpl = async (url, init) => { sent = JSON.parse(init.body); return Response.json({ choices: [] }); };
  const get = await start(t, { apiKey: 'sk-test', fetchImpl });
  const res = await get('/api/chat', ask(hello));
  assert.equal(res.status, 200);
  assert.deepEqual([sent.model, sent.max_tokens], ['gpt-4o-mini', 600]);
  assert.ok(!res.text.includes('sk-test'));
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('чат: понятные ошибки', async t => {
  assert.equal((await (await start(t))('/api/chat', ask(hello))).status, 503);
  const get = await start(t, { apiKey: 'k', chatLimit: 4, fetchImpl: async () => new Response('{"secret":1}', { status: 401 }) });
  assert.equal((await get('/api/chat', { method: 'POST', body: '{' })).status, 400);
  assert.equal((await get('/api/chat', ask([{ role: 'tool', content: 'x' }]))).status, 400);
  assert.equal((await get('/api/chat', { method: 'POST', body: 'x'.repeat(70_000) })).status, 413);
  const denied = await get('/api/chat', ask(hello));
  assert.equal(denied.status, 502);
  assert.ok(!denied.text.includes('secret'));
  assert.equal((await get('/api/chat', ask(hello))).status, 429);
});
