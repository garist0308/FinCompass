// Графики на SVG без библиотек. Цвета берутся из CSS-токенов, поэтому тема меняется без перерисовки.
(function () {
  'use strict';

  const WEEKS = [1, 8, 15, 22, 29];
  let mounted = null; // корень последнего Charts.mount
  let seen = '';      // страница и период, для которых вход уже показан
  let uid = 0;

  const num = v => Number(v.toFixed(1));
  const locale = () => t('ru-RU', 'en-US');
  const shortMonth = key => {
    const [y, m] = key.split('-').map(Number);
    const s = new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: 'short' }).replace('.', '');
    return s[0].toUpperCase() + s.slice(1);
  };
  const percent = share => (share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)) + '%';

  // ── Данные ──────────────────────────────────────────────
  /** Месяцы периода, а для одного месяца его недели: один столбец на весь график ничего не говорит. */
  function trendData() {
    const today = todayISO();
    const now = Money.monthOf(today);
    if (UI.period === 1) {
      const ops = Money.inMonth(S.data.ops, now);
      const days = Money.daysInMonth(now);
      return WEEKS.filter(d => d <= days).map(d => {
        const end = Math.min(d + 6, days);
        const label = d === end ? String(d) : `${d}–${end}`;
        const part = Money.totals(ops.filter(o => Money.dayOf(o.date) >= d && Money.dayOf(o.date) <= end), to());
        return {
          key: `${now}-${d}`, label, title: `${label} ${shortMonth(now).toLowerCase()}`,
          inc: part.inc, exp: part.exp, future: d > Money.dayOf(today) && !part.inc && !part.exp,
        };
      });
    }
    return Array.from({ length: UI.period }, (_, i) => {
      const key = Money.shiftMonth(now, i - UI.period + 1);
      const part = Money.totals(Money.inMonth(S.data.ops, key), to());
      return { key, label: shortMonth(key), title: monthLabel(key), inc: part.inc, exp: part.exp };
    });
  }

  /** Расходы по категориям за тот же период. После седьмой категории остаток складывается вместе. */
  function donutData() {
    const now = Money.monthOf(todayISO());
    const from = Money.shiftMonth(now, 1 - UI.period);
    return categories(S.data.ops.filter(o => Money.monthOf(o.date) >= from && Money.monthOf(o.date) <= now), 7);
  }

  function reportData() {
    const today = todayISO();
    const from = { week: Money.shiftDay(today, -6), month: today.slice(0, 7) + '-01', year: today.slice(0, 4) + '-01-01', all: '' }[UI.report];
    return categories(S.data.ops.filter(o => o.date >= from && o.date <= today), Infinity);
  }

  function categories(ops, limit) {
    const all = Money.byCategory(ops, to());
    const total = all.reduce((s, c) => s + c.amt, 0);
    const items = all.map(c => {
      const { label, icon, color } = catMeta(c.cat);
      return { cat: c.cat, label, icon, color, amt: c.amt };
    });
    if (items.length > limit + 1) {
      const rest = items.splice(limit);
      items.push({ cat: null, label: t('Остальные', 'Rest'), icon: 'package-duotone', color: 'var(--t3)', amt: rest.reduce((s, c) => s + c.amt, 0) });
    }
    return { items, total };
  }

  // ── Общие части ─────────────────────────────────────────
  function empty(el, text) {
    el.innerHTML = `<p class="chart-empty">${esc(text)}</p>`;
  }
  function niceStep(max) {
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].find(k => k * p >= raw) * p;
  }
  function axis(v) {
    const short = (n, unit) => n.toLocaleString(locale(), { maximumFractionDigits: 1 }) + unit;
    if (v >= 1e6) return short(v / 1e6, t(' млн', 'M'));
    if (v >= 1e4) return short(v / 1e3, t(' тыс', 'k'));
    return short(v, '');
  }
  function barPath(x, y, w, base) {
    const r = num(Math.min(6, w / 2, base - y));
    return `M${num(x)} ${num(base)}V${num(y + r)}q0 ${-r} ${r} ${-r}h${num(w - 2 * r)}q${r} 0 ${r} ${r}V${num(base)}z`;
  }
  /** Плавная линия, которая не выходит за значения точек. */
  function curve(pts) {
    return pts.map(([x, y], i) => {
      if (!i) return `M${num(x)} ${num(y)}`;
      const [px, py] = pts[i - 1];
      const mid = num((px + x) / 2);
      return `C${mid} ${num(py)} ${mid} ${num(y)} ${num(x)} ${num(y)}`;
    }).join('');
  }

  // ── Динамика: столбцы расходов и линия доходов ──────────
  function trend(el, rows, animate) {
    if (!rows.some(r => r.inc || r.exp)) return empty(el, t('За этот период записей нет', 'Nothing recorded for this period'));
    const W = Math.floor(el.clientWidth);
    if (!W) return;
    const H = W > 480 ? 300 : 240;
    const max = Math.max(...rows.map(r => Math.max(r.inc, r.exp)));
    const step = niceStep(max);
    const top = Math.ceil(max / step) * step;
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
    const left = Math.max(...ticks.map(v => axis(v).length)) * 7.4 + 14;
    const box = { t: 12, b: 30, r: 8 };
    const y = v => box.t + (H - box.t - box.b) * (1 - v / top);
    const slot = (W - left - box.r) / rows.length;
    const bw = Math.min(44, slot * 0.52);
    const cx = i => left + slot * (i + 0.5);
    // Линия начинается с первой записи: до неё данных не было, а не доход был нулевым.
    const first = rows.findIndex(r => r.inc || r.exp);
    const line = rows.map((r, i) => [cx(i), y(r.inc), r]).filter((p, i) => i >= first && !p[2].future);
    const every = slot < 34 ? 2 : 1;
    const path = curve(line);
    const clip = 'reveal' + ++uid;
    const [inc, exp] = [t('Доходы', 'Income'), t('Расходы', 'Expenses')];
    const name = t('Доходы и расходы', 'Income and expenses');

    el.innerHTML = `<svg class="chart ${animate ? 'chart-in' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)}">
      <defs><clipPath id="${clip}"><rect class="reveal" width="${W}" height="${H}"/></clipPath></defs>
      ${ticks.map(v => `<line class="c-grid${v ? '' : ' zero'}" x1="${num(left)}" x2="${W - box.r}" y1="${num(y(v))}" y2="${num(y(v))}"/><text class="c-tick" x="${num(left - 10)}" y="${num(y(v) + 4)}" text-anchor="end">${axis(v)}</text>`).join('')}
      ${line.length > 1 ? `<path class="c-area" clip-path="url(#${clip})" d="${path}L${num(line.at(-1)[0])} ${num(y(0))}L${num(line[0][0])} ${num(y(0))}z"/>` : ''}
      ${rows.map((r, i) => `<g class="c-col" style="--i:${i}" data-tip="${esc(`${r.title || r.label}\n${inc}: ${fmt(r.inc)}\n${exp}: ${fmt(r.exp)}`)}">
        <rect class="c-hit" x="${num(cx(i) - slot / 2)}" y="${box.t}" width="${num(slot)}" height="${H - box.t - box.b}" rx="8"/>
        ${y(0) - y(r.exp) > 0.5 ? `<path class="c-exp" d="${barPath(cx(i) - bw / 2, y(r.exp), bw, y(0))}"/>` : ''}
        ${(rows.length - 1 - i) % every ? '' : `<text class="c-tick" x="${num(cx(i))}" y="${H - 8}" text-anchor="middle">${esc(r.label)}</text>`}
      </g>`).join('')}
      <g class="c-line" clip-path="url(#${clip})">
        ${line.length > 1 ? `<path class="c-inc" d="${path}"/>` : ''}
        ${line.map(p => `<circle class="c-dot" cx="${num(p[0])}" cy="${num(p[1])}" r="4.5"/>`).join('')}
      </g>
    </svg>
    <div class="chart-table"><table><caption>${esc(name)}</caption><tr><th></th><th>${esc(inc)}</th><th>${esc(exp)}</th></tr>${rows.map(r => `<tr><th>${esc(r.title || r.label)}</th><td>${esc(plain(fmt(r.inc)))}</td><td>${esc(plain(fmt(r.exp)))}</td></tr>`).join('')}</table></div>`;
  }

  // ── Кольцо категорий ────────────────────────────────────
  function donut(el, items, total, centerText, animate) {
    if (!(total > 0)) return empty(el, t('Расходов за этот период нет', 'No expenses in this period'));
    const size = Math.min(220, Math.floor(el.clientWidth) || 220);
    const R = 82, thick = 22;
    const gap = items.length > 1 ? 2.4 / R : 0;
    const at = ang => `${(100 + R * Math.cos(ang)).toFixed(2)} ${(100 + R * Math.sin(ang)).toFixed(2)}`;
    let a = -Math.PI / 2;
    const arcs = items.map(it => {
      const share = it.amt / total;
      const a0 = a + gap / 2;
      const a1 = a + Math.max(share * Math.PI * 2 - gap / 2, gap / 2 + 0.012);
      a += share * Math.PI * 2;
      const attrs = `class="c-arc" style="stroke:${esc(it.color)}" stroke-width="${thick}" data-tip="${esc(`${it.label}\n${fmt(it.amt)}, ${percent(share)}`)}"`;
      return items.length === 1
        ? `<circle ${attrs} cx="100" cy="100" r="${R}"/>`
        : `<path ${attrs} d="M${at(a0)}A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${at(a1)}"/>`;
    });
    const text = centerText || fmt0(total);
    const list = items.map(i => `${i.label} ${percent(i.amt / total)}`).join(', ');
    el.innerHTML = `<svg class="chart donut ${animate ? 'chart-in' : ''}" width="${size}" height="${size}" viewBox="0 0 200 200" role="img" aria-label="${esc(`${t('Расходы по категориям', 'Expenses by category')}: ${list}`)}">
      <g class="c-ring">${arcs.join('')}</g>
      <text class="c-total" x="100" y="103" text-anchor="middle" style="font-size:${Math.min(23, 200 / text.length).toFixed(1)}px">${esc(text)}</text>
      <text class="c-sub" x="100" y="122" text-anchor="middle">${esc(t('всего', 'total'))}</text>
    </svg>`;
  }

  // ── Столбцы отчёта ──────────────────────────────────────
  function bars(el, items, animate) {
    if (!items.length) return empty(el, t('Расходов за этот период нет', 'No expenses in this period'));
    const top = Math.max(...items.map(i => i.amt));
    const total = items.reduce((s, i) => s + i.amt, 0);
    el.innerHTML = `<ul class="hbars ${animate ? 'chart-in' : ''}">${items.map((it, i) => `<li style="--i:${Math.min(i, 8)}" data-tip="${esc(`${it.label}\n${fmt(it.amt)}, ${percent(it.amt / total)}`)}">
      <span class="hb-name">${esc(it.label)}</span>
      <span class="hb-track"><i style="width:${Math.max(0.6, (it.amt / top) * 100).toFixed(1)}%;background:${esc(it.color)}"></i></span>
      <span class="hb-sum">${esc(fmt0(it.amt))}</span>
    </li>`).join('')}</ul>`;
  }

  // ── Подключение ─────────────────────────────────────────
  function draw(root, animate) {
    for (const el of root.querySelectorAll('[data-chart]')) {
      if (el.dataset.chart === 'trend') trend(el, trendData(), animate);
      if (el.dataset.chart === 'donut') { const d = donutData(); donut(el, d.items, d.total, '', animate); }
      if (el.dataset.chart === 'report') bars(el, reportData().items, animate);
    }
  }
  /** Вход графика показываем при открытии страницы и смене периода, но не после каждой правки. */
  function mount(root) {
    mounted = root;
    const mark = [UI.page, UI.period, UI.report].join();
    const animate = mark !== seen;
    seen = mark;
    hideTip();
    draw(root, animate);
  }
  function redraw() {
    if (mounted?.isConnected) { hideTip(); draw(mounted, false); }
  }
  let timer, width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === width) return; // на телефоне при прокрутке меняется только высота
    width = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(redraw, 100);
  });

  // ── Подсказка: мышь ведёт её за собой, палец ставит нажатием ──
  let tip = null, current = null;
  function hideTip() {
    if (tip) tip.hidden = true;
    current?.classList.remove('hot');
    current = null;
  }
  function moveTip(e) {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return hideTip();
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'chart-tip';
      tip.setAttribute('aria-hidden', 'true');
      document.body.append(tip);
    }
    if (el !== current) {
      current?.classList.remove('hot');
      current = el;
      el.classList.add('hot');
      tip.replaceChildren(...el.dataset.tip.split('\n').map((s, i) => {
        const row = document.createElement(i ? 'div' : 'b');
        row.textContent = s;
        return row;
      }));
      tip.hidden = false;
    }
    const { offsetWidth: w, offsetHeight: h } = tip;
    const x = Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2));
    const y = e.clientY - h - 16 < 8 ? e.clientY + 20 : e.clientY - h - 16;
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') moveTip(e); });
  document.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') moveTip(e); });
  document.documentElement.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideTip(); });
  addEventListener('scroll', hideTip, { passive: true, capture: true });

  window.Charts = { trend, donut, bars, mount, redraw, trendData, donutData, reportData };
})();
