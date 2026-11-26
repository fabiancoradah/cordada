// Horario por día: divide la ruta en tramos (partida → campamentos → cumbre → regreso)
// y calcula a qué hora se llega a cada punto según el ritmo, la subida por hora y las paradas.
import { haversine } from './map.js';
import { recommend, tripDateList } from './auto.js';

export const SCHEDULE_DEFAULTS = { pace: 15, climb: 350, descend: 700, pauses: 2, pauseMin: 15 };

// Puntos del track con distancia acumulada (km).
function trackPoints(trip) {
  const pts = (trip.gpx?.pts || []).filter((p) => p.lat != null);
  if (pts.length < 2) return null;
  let d = 0;
  return pts.map((p, i) => {
    if (i) d += haversine(pts[i - 1], p) / 1000;
    return { ...p, km: d };
  });
}

// Índice donde el track alcanza una altura (para cortar en un campamento).
function indexAtEle(pts, ele) {
  const i = pts.findIndex((p) => p.ele != null && p.ele >= ele);
  return i < 0 ? pts.length - 1 : i;
}

// Distancia y desnivel entre dos índices (con filtro de ruido de 5 m).
function segment(pts, i0, i1) {
  const [a, b] = i0 <= i1 ? [i0, i1] : [i1, i0];
  let up = 0;
  let down = 0;
  let last = null;
  for (let i = a; i <= b; i++) {
    const e = pts[i].ele;
    if (e == null) continue;
    if (last == null) { last = e; continue; }
    if (Math.abs(e - last) >= 5) { if (e > last) up += e - last; else down += last - e; last = e; }
  }
  const km = Math.abs(pts[b].km - pts[a].km);
  // Recorrido inverso: la subida pasa a ser bajada.
  return i0 <= i1 ? { km, up, down } : { km, up: down, down: up };
}

const toMin = (t) => { const [h, m] = String(t || '08:00').split(':').map(Number); return h * 60 + (m || 0); };
export const hhmm = (mins) => { const m = Math.round(mins); const d = Math.floor(m / 1440); const r = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}${d > 0 ? ' (+1 día)' : ''}`; };

// Horas de un tramo: ritmo en plano + subida/bajada por hora.
function legHours(seg, p) {
  const flat = (seg.km * p.pace) / 60;
  const climbing = seg.up / p.climb;
  const descending = seg.down / p.descend;
  return flat + climbing + descending;
}

export function buildSchedule(trip) {
  const p = { ...SCHEDULE_DEFAULTS, ...(trip.schedule || {}) };
  const pts = trackPoints(trip);
  const dates = tripDateList(trip);
  if (!pts || !dates.length) return null;
  const rec = recommend(trip);
  const startName = trip.info?.start?.name || trip.gpx?.wpts?.[0]?.name || 'Partida';
  const summitName = trip.peak || 'Cumbre';
  const last = pts.length - 1;
  // Paradas de subida: campamentos sugeridos que caben en los días de la salida.
  const camps = (rec.camps || []).slice(0, Math.max(0, dates.length - 1)).map((c) => ({
    name: c.name || `Campamento ~${c.ele.toLocaleString('es-CL')} m`, i: indexAtEle(pts, c.ele),
  })).filter((c, k, arr) => c.i > 0 && c.i < last && (k === 0 || c.i > arr[k - 1].i));
  const stops = [{ name: startName, i: 0 }, ...camps];
  const days = [];
  // Días de aproximación (hasta cada campamento).
  for (let k = 1; k < stops.length; k++) days.push([{ from: stops[k - 1], to: stops[k] }]);
  // Día de cumbre: subir y bajar al último campamento, o hasta la partida si es el último día.
  const base = stops[stops.length - 1];
  const summitIsLast = days.length === dates.length - 1;
  const back = summitIsLast ? stops[0] : base;
  days.push([{ from: base, to: { name: summitName, i: last }, summit: true }, { from: { name: summitName, i: last }, to: back }]);
  // Días restantes: bajar a la partida.
  if (!summitIsLast && days.length < dates.length) days.push([{ from: base, to: stops[0] }]);
  while (days.length < dates.length) days.push([]);

  const sun = trip.weather?.daily?.daily;
  return days.slice(0, dates.length).map((legs, k) => {
    const date = dates[k];
    const isSummit = legs.some((l) => l.summit);
    const defStart = isSummit && rec.start ? rec.start : '08:00';
    const start = p.starts?.[date] || defStart;
    let t = toMin(start);
    const nLegs = legs.length || 1;
    const out = legs.map((l, j) => {
      const seg = segment(pts, l.from.i, l.to.i);
      const h = legHours(seg, p);
      // Las paradas se reparten entre los tramos del día.
      const pauses = (p.pauses * p.pauseMin) / nLegs;
      t += h * 60 + pauses;
      return { from: l.from.name, to: l.to.name, km: seg.km, up: seg.up, down: seg.down, arrive: t, summit: !!l.summit, j };
    });
    const si = sun ? sun.time.indexOf(date) : -1;
    const sunset = si >= 0 ? toMin(sun.sunset[si].slice(11, 16)) : null;
    const turn = isSummit && rec.turnaround ? toMin(rec.turnaround) : null;
    const summitLeg = out.find((l) => l.summit);
    return {
      date,
      start,
      legs: out,
      end: out.length ? out[out.length - 1].arrive : null,
      dark: sunset != null && out.length && out[out.length - 1].arrive > sunset,
      sunset: sunset != null ? hhmm(sunset) : null,
      lateSummit: turn != null && summitLeg && summitLeg.arrive > turn,
      turnaround: rec.turnaround,
    };
  });
}

// Totales ida y vuelta y pendiente media (desnivel acumulado / distancia).
export function routeTotals(trip) {
  const s = trip.gpx?.stats;
  if (!s || !s.distKm) return null;
  return { km: s.distKm * 2, up: s.up, down: s.up, grade: (s.up / (s.distKm * 1000)) * 100 };
}
