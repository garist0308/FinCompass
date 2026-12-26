import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const port = process.env.PORT || 3000;
const apiKey = process.env.OPENAI_API_KEY;

createApp({ apiKey, publicDir: fileURLToPath(new URL('./public', import.meta.url)) }).listen(port, () => {
  console.log(`FinCompass: http://localhost:${port}`);
  if (!apiKey) console.log('OPENAI_API_KEY не задан: всё работает, кроме AI-чата');
});
