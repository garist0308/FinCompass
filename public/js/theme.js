// Обычный скрипт в <head>: тема ставится до первой отрисовки, без вспышки.
try {
  const p = JSON.parse(localStorage.getItem('fincompass.prefs') || '{}');
  if (p.theme === 'light') document.documentElement.dataset.theme = 'light';
  if (p.lang === 'en') document.documentElement.lang = 'en';
} catch { /* хранилище недоступно: остаётся тёмная тема */ }
