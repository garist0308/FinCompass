import { ICONS } from './icons.js';
import { store } from './store.js';

// ── Шаблоны. Всё подставленное экранируется, готовая разметка передаётся только через raw() ──
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = v =>
  v instanceof Raw ? v.s
  : Array.isArray(v) ? v.map(put).join('')
  : v === null || v === undefined || v === false ? ''
  : String(v).replace(/[&<>"']/g, c => ESC[c]);
export const h = (parts, ...values) => raw(parts.reduce((out, p, i) => out + put(values[i - 1]) + p));

export const icon = name => raw(`<svg class="i" viewBox="0 0 256 256" aria-hidden="true">${ICONS[name] || ICONS.tag}</svg>`);

// ── Язык ──
export const L = (ru, en) => (store.prefs.lang === 'en' ? en : ru);
const locale = () => L('ru-RU', 'en-US');
export function plural(n, one, few, many) {
  const r = new Intl.PluralRules('ru').select(n);
  return r === 'one' ? one : r === 'few' ? few : many;
}

// ── Деньги и даты ──
export const SYMBOL = { BYN: 'Br', USD: '$', EUR: '€', RUB: '₽' };
const nbsp = '\u00a0';
export function fmt(n, cur = store.data.cur, { digits = cur === 'RUB' ? 0 : 2, sign = false } = {}) {
  const v = Math.abs(n) < 0.5 / 10 ** digits ? 0 : n;
  const s = Math.abs(v).toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const mark = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  return L(`${mark}${s}${nbsp}${SYMBOL[cur]}`, `${mark}${SYMBOL[cur]}${cur === 'BYN' ? nbsp : ''}${s}`);
}
export const fmt0 = (n, cur) => fmt(n, cur, { digits: 0 });
const parse = iso => { const [y, m, d = 1] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const monthName = (key, opt = { month: 'long', year: 'numeric' }) => {
  const s = parse(key).toLocaleDateString(locale(), opt).replace(' г.', '');
  return s[0].toUpperCase() + s.slice(1);
};
export const dayName = (iso, opt = { day: 'numeric', month: 'long' }) => parse(iso).toLocaleDateString(locale(), opt).replace(' г.', '');

// ── Уведомления ──
export function toast(text, action) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.append(text);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
  }
  box.replaceChildren(el);
  setTimeout(() => el.remove(), action ? 7000 : 3200);
}
