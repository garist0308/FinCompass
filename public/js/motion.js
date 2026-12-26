// Короткие анимации интерфейса. В разметке всегда стоят готовые значения:
// если движение отключено или вкладка в фоне, на экране сразу итог.
(function () {
  'use strict';

  const EASE = 'cubic-bezier(.22,1,.36,1)';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduced.matches || document.hidden;
  const last = new Map(); // прошлые числа и ширины полос по их месту на странице
  const place = (kind, el, i) => `${kind}:${UI.page}:${el.dataset.key || i}`;
  const print = { fmt: (...a) => fmt(...a), fmt0: (...a) => fmt0(...a) };

  /** Вход страницы: блоки поднимаются по очереди, всего не дольше 500 мс. */
  function page(view) {
    if (still()) return;
    [...view.children].slice(0, 6).forEach((el, i) => el.animate(
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
      { duration: 320, delay: i * 35, easing: EASE, fill: 'backwards' }));
  }

  /** Числа [data-count] набегают от прошлого значения. В конце возвращается исходный текст. */
  function count(root) {
    root.querySelectorAll('[data-count]').forEach((el, i) => {
      const end = Number(el.dataset.count);
      if (!Number.isFinite(end)) return;
      const key = place('n', el, i);
      const start = last.get(key) ?? 0;
      last.set(key, end);
      if (still() || start === end) return;
      const final = el.innerHTML;
      const show = v => { el.textContent = (print[el.dataset.fmt] || print.fmt)(v, el.dataset.cur || undefined, { sign: 'sign' in el.dataset }); };
      const t0 = performance.now();
      let done = false;
      const finish = () => { if (!done) { done = true; el.innerHTML = final; } };
      const tick = now => {
        if (done || !el.isConnected) return;
        const p = Math.min(1, Math.max(0, (now - t0) / 460));
        if (p === 1) return finish();
        show(start + (end - start) * (1 - (1 - p) ** 3));
        requestAnimationFrame(tick);
      };
      show(start);
      requestAnimationFrame(tick);
      setTimeout(finish, 500); // в фоновой вкладке кадры не идут, а таймер сработает
    });
  }

  /** Подложка меню переезжает к выбранному разделу, даже если меню нарисовано заново. */
  let pillTop = null;
  function nav(side) {
    side.querySelector('.nav-pill')?.remove();
    const link = side.querySelector('[aria-current]');
    const list = link?.closest('nav');
    if (!list || !link.offsetHeight) return list?.classList.remove('has-pill');
    list.classList.add('has-pill');
    const a = link.getBoundingClientRect(), b = list.getBoundingClientRect();
    const top = a.top - b.top;
    const pill = document.createElement('span');
    pill.className = 'nav-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.cssText = `top:${top}px;left:${a.left - b.left}px;width:${a.width}px;height:${a.height}px`;
    list.prepend(pill);
    if (pillTop !== null && pillTop !== top && !still()) {
      pill.animate([{ transform: `translateY(${pillTop - top}px)` }, { transform: 'none' }], { duration: 280, easing: EASE });
    }
    pillTop = top;
  }

  // Высота окна меняет отступы меню: ставим подложку на новое место без анимации.
  addEventListener('resize', () => { const side = document.querySelector('#side'); if (side) { pillTop = null; nav(side); } });

  /** Полосы [data-w]: ширина ставится сразу, рост показывает transform. */
  function bars(root) {
    root.querySelectorAll('[data-w]').forEach((el, i) => {
      const w = Math.max(0, Math.min(100, Number(el.dataset.w) || 0));
      const key = place('w', el, i);
      const from = last.get(key) ?? 0;
      last.set(key, w);
      el.style.width = w + '%';
      if (still() || !w || from === w) return;
      el.style.transformOrigin = 'left';
      el.animate([{ transform: `scaleX(${from / w})` }, { transform: 'none' }], { duration: 460, easing: EASE });
    });
  }

  window.Motion = { page, count, nav, bars };
})();
