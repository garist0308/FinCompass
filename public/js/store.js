import { FALLBACK_RATES, CURRENCIES, isoDate, migrate } from './money.js';
import { demoState } from './demo.js';

const KEY = 'fincompass.data';
const OLD_KEY = 'fb3'; // данные первой версии; только читаем, не удаляем
const PREFS = 'fincompass.prefs';
const RATES = 'fincompass.rates';

const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

export const newId = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
export const today = () => isoDate(new Date());
export const emptyState = cur => ({ demo: false, cur, ops: [], goals: [], budgets: {}, cats: [] });

function load() {
  const saved = read(KEY);
  if (saved && Array.isArray(saved.ops)) return { ...emptyState('BYN'), ...saved };
  const old = read(OLD_KEY);
  if (old && ((old.inc || []).length || (old.exp || []).length || (old.goal || []).length)) return { demo: false, ...migrate(old, newId) };
  return demoState(today());
}

export const store = {
  data: load(),
  prefs: { theme: 'dark', lang: 'ru', ...read(PREFS) },
  rates: FALLBACK_RATES,
  liveRates: false,
};
export const save = () => write(KEY, store.data);
export const savePrefs = () => write(PREFS, store.prefs);
export const showDemo = () => { localStorage.removeItem(KEY); store.data = demoState(today()); };

const valid = r => r && CURRENCIES.every(c => Number.isFinite(r[c]) && r[c] > 0);

export async function loadRates() {
  const cached = read(RATES);
  if (valid(cached)) { store.rates = cached; store.liveRates = true; }
  if (cached?.fetched === today() && store.liveRates) return;
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/BYN', { signal: AbortSignal.timeout(8000) });
    const body = await res.json();
    const next = { date: isoDate(new Date(body.time_last_update_unix * 1000)), fetched: today() };
    for (const c of CURRENCIES) next[c] = 1 / body.rates[c];
    if (!valid(next)) return;
    store.rates = next;
    store.liveRates = true;
    write(RATES, next);
  } catch { /* нет сети: остаются сохранённые или резервные курсы, дата курса видна на экране */ }
}
