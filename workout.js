// Workout data: what a saved session looks like, and where a day's workout stands. A session is
// {date, exercises:[{name, sets:[{kg, reps, rir?}], note?}], day?:{id, name}, note?, done?}. Weights are
// in kg; `done` is when the person finished it. Everything after `exercises` is optional, so sessions
// saved before a field existed still read the same.
import { normalizePlan, plannedFor, sessionDay } from './split.js';

export const NOTE_MAX = 300;
export const keyOf = name => String(name || '').trim().toLowerCase();
export const isLogged = s => s.reps > 0;
export const logged = ex => ex.sets.some(isLogged);
const noteOf = v => (typeof v === 'string' ? v.trim().slice(0, NOTE_MAX) : '');
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Epley: 1RM = weight × (1 + reps / 30), reasonable up to about 12 reps, so none above that.
export function e1rm(kg, reps) {
  if (!(kg > 0) || !(reps > 0) || reps > 12) return null;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

// Untrusted input (the store, a backup) becomes a session as described above.
export function normalizeSession(date, raw) {
  const day = raw?.day?.id ? { id: String(raw.day.id).slice(0, 24), name: String(raw.day.name || '').slice(0, 30) } : null;
  const exercises = (Array.isArray(raw?.exercises) ? raw.exercises : []).slice(0, 40).map(x => {
    const note = noteOf(x?.note);
    return {
      name: String(x?.name || '').trim().slice(0, 60),
      sets: (Array.isArray(x?.sets) ? x.sets : []).slice(0, 50).map(s => ({
        kg: Number.isFinite(s?.kg) && s.kg >= 0 && s.kg <= 1000 ? Math.round(s.kg * 100) / 100 : 0,
        reps: Number.isInteger(s?.reps) && s.reps >= 0 && s.reps <= 500 ? s.reps : 0,
        ...(Number.isInteger(s?.rir) && s.rir >= 0 && s.rir <= 10 && { rir: s.rir }),
      })),
      ...(note && { note }),
    };
  }).filter(x => x.name);
  const note = noteOf(raw?.note), done = typeof raw?.done === 'string' && !Number.isNaN(Date.parse(raw.done)) ? raw.done : null;
  return { date, exercises, ...(day && { day }), ...(note && { note }), ...(done && { done }) };
}

// The saved form of a session being edited: blank rows dropped, notes trimmed.
export function cleanSession(d) {
  const note = noteOf(d.note);
  return {
    date: d.date,
    exercises: d.exercises.filter(x => x.name.trim()).map(x => {
      const n = noteOf(x.note);
      return { name: x.name.trim().slice(0, 60), sets: x.sets.filter(isLogged).map(s => ({ kg: s.kg, reps: s.reps, ...(s.rir != null && { rir: s.rir }) })), ...(n && { note: n }) };
    }),
    ...(d.day && { day: d.day }), ...(note && { note }), ...(d.done && { done: d.done }),
  };
}

// Where a day's workout stands, for the Today screen: {state, day, sets, planned, session}. `state` is
// 'done', 'active' (started), 'planned', 'rest' (a split with nothing on this day) or 'none' (no split).
export function workoutStatus(store, date) {
  const plan = normalizePlan(store?.plan), raw = store?.lifts?.[date];
  const session = raw ? normalizeSession(date, raw) : null;
  if (session?.exercises.length) {
    const day = sessionDay(plan, session), sets = session.exercises.reduce((a, x) => a + x.sets.length, 0);
    return { state: session.done ? 'done' : 'active', day, sets, planned: plannedSets(day, session), session };
  }
  const day = plannedFor(plan, date);
  if (day?.exercises.length) return { state: 'planned', day, sets: 0, planned: plannedSets(day), session: null };
  return { state: plan ? 'rest' : 'none', day: null, sets: 0, planned: 0, session: null };
}

// Sets the split asks for in this workout. Exercises added on the day count as the sets logged.
function plannedSets(day, session = null) {
  const inPlan = (day?.exercises || []).reduce((a, x) => a + Math.max(x.sets, session?.exercises.find(y => keyOf(y.name) === keyOf(x.name))?.sets.length || 0), 0);
  const own = new Set((day?.exercises || []).map(x => keyOf(x.name)));
  return inPlan && session ? inPlan + session.exercises.filter(x => !own.has(keyOf(x.name))).reduce((a, x) => a + x.sets.length, 0) : inPlan;
}

// This week (from Monday): workouts with sets logged so far, and how many the split plans.
export function weekWorkouts(store, today) {
  const [y, m, d] = today.split('-').map(Number), t = new Date(y, m - 1, d), monday = new Date(y, m - 1, d - ((t.getDay() + 6) % 7));
  const from = iso(monday), plan = normalizePlan(store?.plan);
  const list = Object.entries(store?.lifts || {}).filter(([k]) => k >= from && k <= today).map(([k, s]) => normalizeSession(k, s)).filter(s => s.exercises.some(logged));
  const planned = plan ? Array.from({ length: 7 }, (_, i) => iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))).filter(k => plannedFor(plan, k)?.exercises.length).length : 0;
  return { from, list, planned };
}

// The next day after `date` with a workout in the split, within a week: {day, date} or null.
export function nextPlanned(store, date) {
  const plan = normalizePlan(store?.plan), [y, m, d] = date.split('-').map(Number);
  for (let i = 1; plan && i <= 7; i++) {
    const k = iso(new Date(y, m - 1, d + i)), day = plannedFor(plan, k);
    if (day?.exercises.length) return { day, date: k };
  }
  return null;
}
