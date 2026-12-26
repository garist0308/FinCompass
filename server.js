require('dotenv').config();
const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

const PORT    = process.env.PORT || 3000;
const API_KEY = process.env.OPENAI_API_KEY;

if (!API_KEY) {
  console.error('❌  OPENAI_API_KEY не задан в .env');
  process.exit(1);
}

// ── Кэш курсов (обновляется раз в сутки) ─────────────────
let ratesCache = { date: null, rates: null };

async function getNbrbRates() {
  const today = new Date().toISOString().split('T')[0];
  if (ratesCache.date === today && ratesCache.rates) {
    return ratesCache.rates;
  }
  // Используем exchangerate-api (бесплатный, без ключа, база — USD)
  return new Promise((resolve, reject) => {
    https.get('https://open.er-api.com/v6/latest/BYN', res => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => {
        try {
          const obj = JSON.parse(data);
          if (!obj.rates) throw new Error('No rates in response');
          // rates уже относительно BYN
          const rates = { BYN: 1 };
          rates.USD = 1 / obj.rates.USD;
          rates.EUR = 1 / obj.rates.EUR;
          rates.RUB = 1 / obj.rates.RUB;
          ratesCache = { date: today, rates };
          console.log(`💱  Курсы обновлены: USD=${rates.USD?.toFixed(4)} EUR=${rates.EUR?.toFixed(4)} RUB=${rates.RUB?.toFixed(6)}`);
          resolve(rates);
        } catch(e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// Прогрев кэша при старте
getNbrbRates().catch(e => console.warn('⚠️  Не удалось загрузить курсы:', e.message));

// ── MIME-типы ──────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
};

// ── Вспомогательные функции ────────────────────────────────
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => (data += chunk));
    req.on('end',  () => resolve(data));
    req.on('error', reject);
  });
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type':  'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

// ── Основной обработчик ────────────────────────────────────
const server = http.createServer(async (req, res) => {

  // CORS для локальной разработки
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // ── /api/rates — курсы Нацбанка ──────────────────────────
  if (req.method === 'GET' && req.url === '/api/rates') {
    try {
      const rates = await getNbrbRates();
      json(res, 200, rates);
    } catch(e) {
      json(res, 502, { error: 'Не удалось получить курсы' });
    }
    return;
  }

  // ── /api/chat  — проксируем к OpenAI ──────────────────
  if (req.method === 'POST' && req.url === '/api/chat') {
    try {
      const raw  = await readBody(req);
      const body = JSON.parse(raw);

      // Разрешаем только нужные поля — модель фиксируем на сервере
      const payload = JSON.stringify({
        model:      'gpt-4o-mini',
        max_tokens: body.max_tokens || 600,
        messages:   body.messages,
      });

      // fetch доступен в Node 18+; для Node 16 используем https.request
      const options = {
        hostname: 'api.openai.com',
        path:     '/v1/chat/completions',
        method:   'POST',
        headers: {
          'Content-Type':   'application/json',
          'Authorization':  `Bearer ${API_KEY}`,
          'Content-Length': Buffer.byteLength(payload),
        },
      };

      const proxyReq = https.request(options, proxyRes => {
        let data = '';
        proxyRes.on('data', c => (data += c));
        proxyRes.on('end', () => {
          res.writeHead(proxyRes.statusCode, { 'Content-Type': 'application/json' });
          res.end(data);
        });
      });

      proxyReq.on('error', err => {
        console.error('OpenAI request error:', err.message);
        json(res, 502, { error: { message: 'Upstream error' } });
      });

      proxyReq.write(payload);
      proxyReq.end();

    } catch (err) {
      console.error('Parse error:', err.message);
      json(res, 400, { error: { message: 'Bad request' } });
    }
    return;
  }

  // ── Статика — раздаём fincompass.html и прочие файлы ──
  let filePath = req.url === '/' ? '/fincompass.html' : req.url;
  filePath = path.join(__dirname, filePath.split('?')[0]);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext  = path.extname(filePath);
    const mime = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`✅  FinCompass запущен → http://localhost:${PORT}`);
  console.log(`🔑  API ключ: ${API_KEY.slice(0, 8)}...`);
});
