import { shiftMonth, daysInMonth, dayOf, monthOf } from './money.js';

// Примерные данные для первого визита: восемь месяцев до сегодняшнего дня.
// Генератор с фиксированным зерном, поэтому картинка одинакова у всех.
function random(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const REGULAR = [
  ['Жильё', 3, 610, 'Квартира и коммуналка'],
  ['Образование', 8, 120, 'Курс английского'],
  ['Транспорт', 1, 74, 'Проездной'],
];
const DAILY = [
  ['Продукты', [2, 6, 10, 14, 18, 22, 26, 29], 34, 82, ['Рынок', 'Магазин у дома', 'Закупка на неделю']],
  ['Кафе', [5, 12, 19, 25, 28], 12, 38, ['Кофе с собой', 'Обед', 'Пицца с друзьями']],
  ['Развлечения', [9, 21], 25, 70, ['Кино', 'Концерт']],
  ['Транспорт', [13, 24], 9, 26, ['Такси']],
  ['Здоровье', [16], 28, 90, ['Аптека']],
  ['Другое', [20], 30, 140, ['Подарок', 'Для дома']],
];

export function demoState(today) {
  const rnd = random(20261);
  const ops = [];
  let id = 0;
  const add = (type, cat, key, day, amt, note, extra) => {
    const date = `${key}-${String(Math.min(day, daysInMonth(key))).padStart(2, '0')}`;
    ops.push({ id: 'demo' + id++, type, cat, amt, cur: 'BYN', date, note, ...extra });
  };
  for (let back = 7; back >= 0; back--) {
    const key = shiftMonth(monthOf(today), -back);
    add('inc', 'Зарплата', key, 5, 1980 + (back < 4 ? 220 : 0), '');
    if (back % 2 === 0) add('inc', 'Подработка', key, 15, 120 + 20 * (back % 3), 'Сайт для кофейни', { cur: 'USD' });
    for (const [cat, day, amt, note] of REGULAR) add('exp', cat, key, day, amt, note);
    for (const [cat, days, min, max, notes] of DAILY) {
      for (const d of days) add('exp', cat, key, d, Math.round((min + rnd() * (max - min)) * 10) / 10, notes[Math.floor(rnd() * notes.length)]);
    }
    add('goal', 'Цели', key, 6, 260, 'Ноутбук', { goalId: 'demo-laptop' });
    if (back < 5) add('goal', 'Цели', key, 16, 50, 'Поездка в Грузию', { goalId: 'demo-trip', cur: 'USD' });
  }
  return {
    demo: true,
    cur: 'BYN',
    ops: ops.filter(o => o.date <= today),
    goals: [
      { id: 'demo-laptop', name: 'Ноутбук', amt: 3400, cur: 'BYN', base: 300, due: shiftMonth(monthOf(today), 4) + '-01' },
      { id: 'demo-trip', name: 'Поездка в Грузию', amt: 900, cur: 'USD', base: 0, due: shiftMonth(monthOf(today), 8) + '-01' },
    ],
    budgets: {
      Продукты: { amt: 520, cur: 'BYN' },
      Кафе: { amt: 130, cur: 'BYN' },
      Развлечения: { amt: 150, cur: 'BYN' },
      Транспорт: { amt: 140, cur: 'BYN' },
    },
    cats: [{ name: 'Кафе', icon: 'coffee' }],
  };
}

/** В начале месяца операций ещё мало, поэтому пример открывается на прошлом. */
export const demoMonth = today => (dayOf(today) < 10 ? shiftMonth(monthOf(today), -1) : monthOf(today));
