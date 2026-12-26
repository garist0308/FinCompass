import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const MAX_BODY = 64 * 1024;
const MAX_MESSAGES = 40;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://open.er-api.com https://ttwvhkrkoenedrozyigs.supabase.co; frame-ancestors 'none'; base-uri 'none'",
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function sendJson(res, status, body) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

function checkMessages(messages) {
  const ok = Array.isArray(messages) && messages.length > 0 && messages.length <= MAX_MESSAGES &&
    messages.every(m => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string');
  if (!ok) throw new HttpError(400, 'Invalid messages');
  return messages.map(({ role, content }) => ({ role, content }));
}

/** Не больше limit запросов за windowMs с одного адреса. */
function rateLimiter(limit, windowMs) {
  const hits = new Map();
  return ip => {
    const now = Date.now();
    for (const [key, list] of hits) if (now - list.at(-1) > windowMs) hits.delete(key);
    const recent = (hits.get(ip) || []).filter(t => now - t < windowMs);
    if (recent.length >= limit) return false;
    hits.set(ip, [...recent, now]);
    return true;
  };
}

export function createApp({ apiKey, publicDir, fetchImpl = fetch, chatLimit = 20 }) {
  const root = path.resolve(publicDir);
  const allow = rateLimiter(chatLimit, 10 * 60 * 1000);

  async function chat(req, res) {
    if (!apiKey) throw new HttpError(503, 'OPENAI_API_KEY is not set');
    if (!allow(req.socket.remoteAddress)) throw new HttpError(429, 'Too many requests, try again later');
    const messages = checkMessages((await readJson(req))?.messages);
    let upstream;
    try {
      upstream = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        // Модель и длину ответа задаёт сервер: клиент не может выбрать дороже.
        body: JSON.stringify({ model: 'gpt-4o-mini', max_tokens: 600, messages }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch { throw new HttpError(502, 'AI service is unavailable'); }
    if (!upstream.ok) {
      console.error('OpenAI status', upstream.status);
      throw new HttpError(502, 'AI service rejected the request');
    }
    sendJson(res, 200, await upstream.json());
  }

  // Наружу отдаётся только public/. Раньше сервер раздавал всю папку проекта вместе с .env.
  async function serveStatic(req, res) {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { throw new HttpError(400, 'Bad URL'); }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    const type = MIME[path.extname(file)];
    if (!file.startsWith(root + path.sep) || !type || pathname.includes('\0')) throw new HttpError(404, 'Not found');
    let data;
    try { data = await readFile(file); } catch { throw new HttpError(404, 'Not found'); }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  return http.createServer(async (req, res) => {
    try {
      if (req.url === '/api/chat') {
        if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
        return await chat(req, res);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      await serveStatic(req, res);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      if (res.headersSent) return res.destroy();
      sendJson(res, err.status || 500, { error: { message: err.status ? err.message : 'Internal error' } });
    }
  });
}
