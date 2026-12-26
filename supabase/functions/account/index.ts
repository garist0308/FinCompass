// Регистрация, восстановление по коду, смена пароля и удаление аккаунта. Писем нет: у проекта нет почтового сервера.
// Проверку входа делает сама функция, поэтому verify_jwt выключен.

const URL_ = Deno.env.get('SUPABASE_URL')!;
const named = (name: string) => { try { return JSON.parse(Deno.env.get(name) || '{}').default as string | undefined; } catch { return undefined; } };
const SECRET = named('SUPABASE_SECRET_KEYS') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PUBLIC = named('SUPABASE_PUBLISHABLE_KEYS') || Deno.env.get('SUPABASE_ANON_KEY')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const STATUS: Record<string, number> = { email_taken: 409, bad_email: 400, weak_password: 400, bad_request: 400, bad_credentials: 401, bad_code: 401, rate_limited: 429, server_error: 500 };
class Fail extends Error {}
const fail = (code: string): never => { throw new Fail(code); };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function call(path: string, body: unknown, { key = SECRET, token = '', method = 'POST' } = {}) {
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(URL_ + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* не JSON */ }
  return { ok: res.ok, status: res.status, data };
}
async function rpc(name: string, args: unknown) {
  const r = await call(`/rest/v1/rpc/${name}`, args);
  if (!r.ok) { console.error('rpc', name, r.status, r.data?.code); fail('server_error'); }
  return r.data;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const bytes = (s: string) => new TextEncoder().encode(s);
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', bytes(s)));
/** Хеш с секретом: по нему нельзя перебором восстановить IP. */
async function mask(s: string) {
  const key = await crypto.subtle.importKey('raw', bytes(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, bytes(s))).slice(0, 32);
}

// 32 знака без I, L, O, U. 24 знака = 120 бит случайности.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => ABC[b & 31]).join('').replace(/.{4}(?=.)/g, '$&-');
const cleanCode = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

function cleanEmail(v: unknown) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s.length <= 254 && /^[^\s@<>()"',;:\\]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s) ? s : fail('bad_email');
}
function goodPassword(v: unknown, email = '') {
  // 72 байта: больше алгоритм хранения паролей не учитывает. Нулевой символ база не принимает.
  return typeof v === 'string' && [...v].length >= 8 && bytes(v).length <= 72 && !v.includes('\0') && v.toLowerCase() !== email ? v : fail('weak_password');
}
async function limit(kind: string, who: string, max: number, minutes: number) {
  if (!await rpc('account_hit', { p_key: `${kind}:${await mask(who)}`, p_max: max, p_minutes: minutes })) fail('rate_limited');
}
/**
 * Адрес для счётчика. cf-connecting-ip ставит входной узел Supabase, клиент подделать его не может, в отличие от X-Forwarded-For.
 * У IPv6 берём только сеть /64: внутри неё один человек может менять адреса сколько угодно.
 */
function ipOf(req: Request) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (!ip.includes(':') || ip.includes('.')) return ip.split(':').pop()!;
  const [head, tail = []] = ip.split('::').map(part => part.split(':').filter(Boolean));
  const gap = ip.includes('::') ? Math.max(0, 8 - head.length - tail.length) : 0;
  return [...head, ...Array(gap).fill('0'), ...tail].slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':');
}

/** Тело читаем по частям и бросаем, как только оно больше разрешённого: длине из заголовка верить нельзя. */
const MAX_BODY = 4096;
async function readBody(req: Request) {
  if (Number(req.headers.get('content-length')) > MAX_BODY) fail('bad_request');
  const decoder = new TextDecoder();
  let size = 0, text = '';
  if (req.body) for await (const part of req.body) { // выход из цикла по ошибке закрывает поток
    size += part.length;
    if (size > MAX_BODY) fail('bad_request');
    text += decoder.decode(part, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (body && typeof body === 'object') return body as Record<string, unknown>;
  } catch { /* не JSON */ }
  return fail('bad_request');
}

/** Номер сессии из токена. Сам токен к этому моменту уже проверен сервером входа. */
function sessionOf(token: string): string | null {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id ?? null; } catch { return null; }
}
/** Кто прислал запрос: живая сессия и верный пароль. */
async function owner(req: Request, password: unknown) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.startsWith('sb_')) fail('bad_credentials');
  const me = await call('/auth/v1/user', undefined, { key: PUBLIC, token, method: 'GET' });
  if (!me.ok || !me.data?.id || !me.data.email) fail('bad_credentials');
  await limit('password', me.data.id, 10, 15);
  const login = await call('/auth/v1/token?grant_type=password', { email: me.data.email, password: String(password ?? '') }, { key: PUBLIC });
  if (login.status === 429) fail('rate_limited');
  if (!login.ok || login.data?.user?.id !== me.data.id) fail('bad_credentials');
  await call('/auth/v1/logout?scope=local', undefined, { key: PUBLIC, token: login.data.access_token });
  return { id: me.data.id as string, email: me.data.email as string, session: sessionOf(token) };
}

const actions: Record<string, (b: Record<string, unknown>, req: Request) => Promise<unknown>> = {
  async signup(b, req) {
    const email = cleanEmail(b.email), password = goodPassword(b.password, email);
    await limit('signup', ipOf(req), 20, 60);
    const create = () => call('/auth/v1/admin/users', { email, password, email_confirm: true });
    const known = ['email_exists', 'weak_password', 'validation_failed', 'email_address_invalid'];
    let r = await create();
    // Две регистрации сразу: проигравшая получает сбой базы. Повтор даёт точный ответ, занята ли почта.
    if (!r.ok && !known.includes(r.data?.error_code)) r = await create();
    if (!r.ok && r.data?.error_code === 'email_exists' && await rpc('account_drop_unconfirmed', { p_email: email })) r = await create();
    if (!r.ok) {
      const code = r.data?.error_code;
      if (code === 'email_exists') fail('email_taken');
      if (code === 'weak_password') fail('weak_password');
      if (code === 'validation_failed' || code === 'email_address_invalid') fail('bad_email');
      console.error('create user', r.status, code);
      fail('server_error');
    }
    const code = newCode();
    try { await rpc('account_set_code', { p_user: r.data.id, p_hash: await sha(cleanCode(code)) }); }
    catch (e) { await call(`/auth/v1/admin/users/${r.data.id}`, undefined, { method: 'DELETE' }); throw e; } // без кода аккаунт не оставляем
    return { code };
  },
  async recover(b, req) {
    const email = cleanEmail(b.email), password = goodPassword(b.password, email);
    // По почте не ограничиваем: иначе посторонний неверными кодами закрыл бы восстановление владельцу. 120 бит не перебрать.
    await limit('recover-ip', ipOf(req), 20, 60);
    const code = newCode();
    const id = await rpc('account_recover', { p_email: email, p_old: await sha(cleanCode(b.code)), p_new: await sha(cleanCode(code)), p_password: password });
    if (!id) fail('bad_code');
    return { code };
  },
  async 'new-code'(b, req) {
    const { id } = await owner(req, b.password), code = newCode();
    await rpc('account_set_code', { p_user: id, p_hash: await sha(cleanCode(code)) });
    return { code };
  },
  async 'change-password'(b, req) {
    goodPassword(b.next);
    const { id, email, session } = await owner(req, b.password);
    await rpc('account_change_password', { p_user: id, p_password: goodPassword(b.next, email), p_keep: session });
    return {};
  },
  async delete(b, req) {
    const { id } = await owner(req, b.password);
    const r = await call(`/auth/v1/admin/users/${id}`, undefined, { method: 'DELETE' });
    if (!r.ok) fail('server_error');
    return {};
  },
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method !== 'POST') return reply(405, { error: 'bad_request' });
    const body = await readBody(req);
    const name = String(body.action);
    if (!Object.hasOwn(actions, name)) fail('bad_request');
    return reply(200, { ok: true, ...(await actions[name](body, req) as object) });
  } catch (e) {
    const code = e instanceof Fail ? e.message : 'server_error';
    if (!(e instanceof Fail)) console.error(e instanceof Error ? e.message : 'unknown');
    return reply(STATUS[code] || 500, { error: code });
  }
});
