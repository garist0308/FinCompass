import { h, raw, fmt, fmt0, L, dayName, monthName } from './ui.js';

const niceMax = v => {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 7.5, 10].find(k => k * p >= v) * p;
};
const axis = n => (n >= 10000 ? Math.round(n / 1000) + L(' тыс', 'k') : Math.round(n).toLocaleString(L('ru-RU', 'en-US')));

function frame(width, height, max) {
  const box = { l: 46, r: 6, t: 12, b: 26 };
  const y = v => box.t + (height - box.t - box.b) * (1 - v / max);
  const grid = [0, 0.5, 1].map(k => h`
    <line class="grid" x1="${box.l}" x2="${width - box.r}" y1="${y(max * k)}" y2="${y(max * k)}"/>
    <text class="tick" x="${box.l - 10}" y="${y(max * k) + 4}" text-anchor="end">${axis(max * k)}</text>`);
  return { box, y, grid };
}
const bar = (x, y, w, base, cls) => {
  const height = base - y;
  if (height <= 0.5) return '';
  const r = Math.min(4, w / 2, height);
  return raw(`<path class="${cls}" d="M${x} ${base}V${y + r}q0-${r} ${r}-${r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>`);
};

/** Доходы и расходы по месяцам. rows: [{ key, inc, exp }] */
export function monthBars(rows, width, current) {
  const height = width > 480 ? 370 : 250;
  const max = niceMax(Math.max(...rows.flatMap(r => [r.inc, r.exp])));
  const { box, y, grid } = frame(width, height, max);
  const step = (width - box.l - box.r) / rows.length;
  const w = Math.min(22, step * 0.3);
  return h`<svg width="${width}" height="${height}" role="img" aria-label="${L('Доходы и расходы по месяцам', 'Income and expenses by month')}">
    ${grid}
    ${rows.map((r, i) => {
      const c = box.l + step * (i + 0.5);
      const tip = `${monthName(r.key)}\n${L('Доходы', 'Income')}: ${fmt(r.inc)}\n${L('Расходы', 'Expenses')}: ${fmt(r.exp)}`;
      return h`<g class="col ${r.key === current ? 'now' : ''}" data-tip="${tip}" data-month="${r.key}">
        <rect class="hit" x="${c - step / 2}" y="0" width="${step}" height="${height}"/>
        ${bar(c - w - 1, y(r.inc), w, y(0), 'f-inc')}${bar(c + 1, y(r.exp), w, y(0), 'f-exp')}
        <text class="tick" x="${c}" y="${height - 6}" text-anchor="middle">${monthName(r.key, { month: 'short' }).replace('.', '')}</text>
      </g>`;
    })}
  </svg>`;
}

/** Расходы месяца нарастающим итогом и пунктир прогноза. */
export function paceLine({ line, days, total, key }, width) {
  const height = 190;
  const last = line.at(-1) || 0;
  const max = niceMax(Math.max(last, total || 0));
  const { box, y, grid } = frame(width, height, max);
  const x = d => box.l + ((width - box.l - box.r - 8) * (d - 1)) / (days - 1);
  const path = line.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const end = line.length;
  const step = (width - box.l - box.r) / days;
  return h`<svg width="${width}" height="${height}" role="img" aria-label="${L('Расходы с начала месяца', 'Spending since the start of the month')}">
    ${grid}
    <path class="area" d="${path}L${x(end)} ${y(0)}L${x(1)} ${y(0)}z"/>
    ${total !== null && end < days ? h`<path class="line dash" d="M${x(end)} ${y(last)}L${x(days)} ${y(total)}"/><circle class="dot hollow" cx="${x(days)}" cy="${y(total)}" r="4.5"/>` : ''}
    <path class="line" d="${path}"/><circle class="dot" cx="${x(end)}" cy="${y(last)}" r="5"/>
    ${[1, Math.round(days / 2), days].map((d, i) => h`<text class="tick" x="${x(d)}" y="${height - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${dayName(`${key}-${d}`, { day: 'numeric', month: 'short' }).replace('.', '')}</text>`)}
    ${line.map((v, i) => h`<rect class="hit" x="${x(i + 1) - step / 2}" y="0" width="${step}" height="${height}" data-tip="${dayName(`${key}-${i + 1}`)}\n${L('С начала месяца', 'Since the 1st')}: ${fmt(v)}"/>`)}
  </svg>`;
}

/**
 * Компас: стрелка показывает, какая доля дохода месяца осталась.
 * Влево до −100 % (потрачено вдвое больше дохода), вправо до +100 % (не потрачено ничего).
 */
export function compass(rate, fromAngle) {
  const angle = rate === null ? 0 : Math.max(-1, Math.min(1, rate)) * 120;
  const R = 150;
  const at = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return [(R * Math.cos(a) * r).toFixed(1), (R * Math.sin(a) * r).toFixed(1)]; };
  const arc = (a, b, r) => { const [x1, y1] = at(a, r), [x2, y2] = at(b, r); return `M${x1} ${y1}A${R * r} ${R * r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${x2} ${y2}`; };
  const ticks = [];
  for (let i = -20; i <= 20; i++) {
    const [x1, y1] = at(i * 6, 1), [x2, y2] = at(i * 6, i % 5 ? 0.955 : 0.91);
    ticks.push(raw(`<line class="${i % 5 ? '' : 'major'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`));
  }
  const label = (deg, text) => { const [x, y] = at(deg, 0.79); return h`<text x="${x}" y="${Number(y) + 4}" text-anchor="middle">${text}</text>`; };
  return {
    angle,
    svg: h`<svg class="compass" viewBox="-165 -165 330 275" role="img" aria-label="${rate === null ? L('Нет дохода за месяц', 'No income this month') : L('Осталось от дохода', 'Share of income kept') + `: ${Math.round(rate * 100)}%`}">
      <g class="dial">${ticks}${label(-120, '−100')}${label(-60, '−50')}${label(0, '0')}${label(60, '50')}${label(120, '100')}</g>
      ${rate !== null && Math.abs(angle) > 1 ? h`<path class="sweep ${rate < 0 ? 'bad' : ''}" d="${arc(0, angle, 1.05)}"/>` : ''}
      <g class="needle" style="--from:${fromAngle}deg;--to:${angle}deg"><path class="n" d="M0-104L9 0H-9z"/><path class="s" d="M0 46L9 0H-9z"/></g>
      <circle class="hub" r="5"/>
    </svg>`,
  };
}

/** Категории: один оттенок, длина и подпись несут величину. */
export function rankBars(rows, total, name, cur) {
  const top = rows[0]?.amt || 1;
  return h`<ol class="rank">${rows.map(r => h`<li>
    <span class="rank-name">${name(r.cat)}</span><span class="rank-amt">${fmt0(r.amt, cur)}</span>
    <span class="rank-bar"><i style="width:${Math.max(1, (r.amt / top) * 100)}%"></i></span><span class="rank-pct">${Math.round((r.amt / total) * 100)}%</span>
  </li>`)}</ol>`;
}
