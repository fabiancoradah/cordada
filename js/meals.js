// Plan de comidas: se arma solo según los días de la salida
// (Desayuno 1, Almuerzo 1, Cena 1…) y cada comida se detalla y se marca.
import { uid } from './store.js';

export const MEAL_TYPES = {
  desayuno: { label: 'Desayuno', icon: '☕', hint: 'Ej: avena con leche en polvo, frutos secos, café o té' },
  colacion: { label: 'Colación de marcha', icon: '🥜', hint: 'Ej: frutos secos, barras, chocolate, fruta deshidratada' },
  almuerzo: { label: 'Almuerzo', icon: '🥪', hint: 'Ej: pan pita, queso, jamón, palta, galletas' },
  cena: { label: 'Cena', icon: '🍲', hint: 'Ej: sopa instantánea + fideos con salsa o comida liofilizada, té' },
};
export const MEAL_ORDER = ['desayuno', 'colacion', 'almuerzo', 'cena'];

// Comidas que corresponden a cada día de la salida.
function plan(days, camp) {
  if (days.length === 1) return [{ day: days[0], type: 'colacion' }, { day: days[0], type: 'almuerzo' }];
  return days.flatMap((day, i) => {
    const first = i === 0;
    const last = i === days.length - 1;
    const types = first ? ['almuerzo', 'cena'] : last ? ['desayuno', 'colacion', 'almuerzo'] : ['desayuno', 'colacion', 'cena'];
    return types.map((type) => ({ day, type, scope: camp && (type === 'desayuno' || type === 'cena') ? 'c' : 'p' }));
  });
}

const used = (m) => m.checked || Object.values(m.checks || {}).some(Boolean) || (m.detail || '').trim() || m.assignee || m.custom;

// Mantiene el plan al día con las fechas, sin borrar lo que alguien ya detalló o marcó.
export function syncMeals(trip, days) {
  trip.meals ||= [];
  if (!days.length) return;
  const camp = (trip.modules || []).includes('camp') || days.length > 1;
  const wanted = plan(days, camp);
  const key = (m) => `${m.day}|${m.type}`;
  const have = new Set(trip.meals.map(key));
  // Quita comidas automáticas de días que ya no están en la salida (si nadie las tocó).
  trip.meals = trip.meals.filter((m) => days.includes(m.day) || used(m));
  for (const w of wanted) {
    if (have.has(key(w))) continue;
    trip.meals.push({ id: uid(), day: w.day, type: w.type, scope: w.scope || 'p', detail: '', checks: {}, checked: false, assignee: '' });
  }
  sortMeals(trip);
}

export function sortMeals(trip) {
  trip.meals.sort((a, b) => a.day.localeCompare(b.day) || MEAL_ORDER.indexOf(a.type) - MEAL_ORDER.indexOf(b.type));
}

// "Desayuno 1", "Desayuno 2"… numerados a lo largo de la salida.
export function mealLabels(trip) {
  const count = {};
  const out = {};
  for (const m of trip.meals) {
    count[m.type] = (count[m.type] || 0) + 1;
    out[m.id] = `${MEAL_TYPES[m.type]?.label || 'Comida'} ${count[m.type]}`;
  }
  return out;
}
