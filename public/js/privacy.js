// Тема и язык те же, что в приложении.
try {
  const p = JSON.parse(localStorage.getItem('fincompass.prefs')) || {};
  if (p.theme === 'light') document.documentElement.dataset.theme = 'light';
  if (p.lang === 'en') { document.documentElement.lang = 'en'; document.title = 'How your data is stored · FinCompass'; }
} catch {}
