// Strength-training log. Each day's session holds exercises and their sets (weight stored in kg,
// reps), and the split day it was started from. Estimated one-rep max uses the Epley formula,
// 1RM = weight × (1 + reps / 30), which is reasonable up to about 12 reps; higher-rep sets are left
// out of the estimate. Each exercise shows what to aim for (progression.js), and blank set rows hint
// those numbers. Each set can also log reps in reserve (RIR): how many more reps were left, 0 at
// failure. On assisted lifts the weight logged is the help. The split planner, calendar, rest timer
// and progress charts live in their own modules.
import { LB_PER_KG, isYouth } from './metabolism.js';
import { initSplit, startEditing, normalizePlan, plannedFor, dayById } from './split.js';
import { initCalendar } from './lift-calendar.js';
import { initRestTimer, startRest, restLabel } from './rest-timer.js';
import { stats, wins, initWins, history, withHints, sessionVolume } from './improvements.js';
import { nextFor, isAssisted } from './progression.js';
import { initProgress } from './lift-progress.js';
import { liftingYears } from './experience.js';
import { currentPrefs } from './appearance.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 });
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateShort = s => dateOf(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dateOf(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const keyOf = name => String(name || '').trim().toLowerCase();

export const EXERCISES = [
  'Back squat', 'Bench press', 'Deadlift', 'Overhead press', 'Barbell row', 'Pull-up', 'Chin-up',
  'Romanian deadlift', 'Front squat', 'Incline bench press', 'Dumbbell bench press', 'Dumbbell row',
  'Lat pulldown', 'Seated cable row', 'Leg press', 'Hip thrust', 'Walking lunge', 'Bulgarian split squat',
  'Leg curl', 'Leg extension', 'Calf raise', 'Dip', 'Biceps curl', 'Triceps pushdown', 'Lateral raise', 'Face pull',
];

export function e1rm(kg, reps) {
  if (!(kg > 0) || !(reps > 0) || reps > 12) return null;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

/* ---------- data ---------- */

// Untrusted input (the store, a backup) becomes {date, exercises:[{name, sets:[{kg, reps, rir?}]}], day?:{id, name}}.
export function normalizeSession(date, raw) {
  const day = raw?.day?.id ? { id: String(raw.day.id).slice(0, 24), name: String(raw.day.name || '').slice(0, 30) } : null;
  const exercises = (Array.isArray(raw?.exercises) ? raw.exercises : []).slice(0, 40).map(x => ({
    name: String(x?.name || '').trim().slice(0, 60),
    sets: (Array.isArray(x?.sets) ? x.sets : []).slice(0, 50).map(s => ({
      kg: Number.isFinite(s?.kg) && s.kg >= 0 && s.kg <= 1000 ? Math.round(s.kg * 100) / 100 : 0,
      reps: Number.isInteger(s?.reps) && s.reps >= 0 && s.reps <= 500 ? s.reps : 0,
      ...(Number.isInteger(s?.rir) && s.rir >= 0 && s.rir <= 10 && { rir: s.rir }),
    })),
  })).filter(x => x.name);
  return day ? { date, exercises, day } : { date, exercises };
}

let ctx, draft = null, loadedJSON = '', dirty = false, saveTimer = null, split = null, calendar = null, winsCard = null, progress = null;

function sessions() {
  const all = ctx.store()?.lifts || {};
  const out = Object.entries(all).filter(([d]) => ISO_RE.test(d)).map(([d, s]) => normalizeSession(d, s));
  if (draft && !out.some(s => s.date === draft.date)) out.push(clean(draft));
  return out.map(s => (draft && s.date === draft.date ? clean(draft) : s)).sort((a, b) => a.date.localeCompare(b.date));
}

function lastSessionWith(key, before) {
  const list = sessions().filter(s => s.date < before);
  for (let i = list.length - 1; i >= 0; i--) {
    const ex = list[i].exercises.find(x => keyOf(x.name) === key && x.sets.some(st => st.reps > 0));
    if (ex) return { date: list[i].date, ex };
  }
  return null;
}

/* ---------- units ---------- */

const unit = () => (ctx.units() === 'us' ? 'lb' : 'kg');
const toU = kg => (unit() === 'lb' ? kg * LB_PER_KG : kg);
const fromU = v => (unit() === 'lb' ? v / LB_PER_KG : v);
const wNum = kg => Math.round(toU(kg) * 10) / 10;
const wfmt = kg => `${fmt(toU(kg), 1)} ${unit()}`;

function setsSummary(sets, assisted) {
  const groups = [];
  for (const s of sets.filter(x => x.reps > 0)) {
    const g = groups[groups.length - 1];
    if (g && g.kg === s.kg && g.reps === s.reps) g.n++; else groups.push({ ...s, n: 1 });
  }
  return groups.map(g => (g.kg > 0 ? `${g.n} × ${g.reps} ${assisted ? `with ${wfmt(g.kg)} assistance` : `at ${wfmt(g.kg)}`}` : `${g.n} × ${g.reps} reps`)).join(', ');
}

/* ---------- editing state ---------- */

function clean(d) {
  const out = {
    date: d.date,
    exercises: d.exercises.filter(x => x.name.trim()).map(x => ({ name: x.name.trim().slice(0, 60), sets: x.sets.filter(s => s.reps > 0).map(s => ({ kg: s.kg, reps: s.reps, ...(s.rir != null && { rir: s.rir }) })) })),
  };
  return d.day ? { ...out, day: d.day } : out;
}

function loadDraft(date) {
  const doc = normalizeSession(date, ctx.store()?.lifts?.[date]);
  // Edit copy: blank set rows are allowed here and dropped on save.
  // An exercise started from the split but not yet done gets one blank row per planned set.
  const planned = doc.day ? dayById(normalizePlan(ctx.store()?.plan), doc.day.id) : null;
  const blanks = name => Array.from({ length: planned?.exercises.find(x => keyOf(x.name) === keyOf(name))?.sets || 1 }, () => ({ kg: 0, reps: 0 }));
  draft = { date, day: doc.day || null, exercises: doc.exercises.map(x => ({ name: x.name, sets: x.sets.length ? x.sets.map(s => ({ ...s })) : blanks(x.name) })) };
  loadedJSON = JSON.stringify(doc);
}

function scheduleSave() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 700);
}

async function flush() {
  clearTimeout(saveTimer);
  if (!dirty || !draft || !ctx.store()) return;
  dirty = false;
  const doc = clean(draft);
  loadedJSON = JSON.stringify(doc);
  try { await ctx.store().saveLift(draft.date, doc); }
  catch (e) { ctx.toast(ctx.saveError(e)); }
}

/* ---------- setup ---------- */

export function initLifting(c) {
  ctx = c;
  const sess = $('lift-session');
  sess.addEventListener('input', onInput);
  sess.addEventListener('change', e => { if (e.target.classList.contains('lx-name')) { renderSession(); renderNames(); } });
  sess.addEventListener('click', onClick);
  $('lift-add').addEventListener('click', addExercise);
  $('lift-new').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addExercise(); } });
  // A workout is often closed mid-set: save what's typed when the app is hidden.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
  addEventListener('pagehide', flushAll);
  const sub = { ...c, sessions, onPlanChange: () => render() };
  split = initSplit(sub);
  calendar = initCalendar(sub);
  winsCard = initWins({ ...sub, wfmt });
  progress = initProgress({ ...sub, unit, toU, wfmt });
  initRestTimer(c);
  $('split-edit').addEventListener('click', () => startEditing());
  return { render, flush: flushAll };
}

function flushAll() { flush(); split?.flush(); }

export function render() {
  if (!ctx) return;
  const date = ctx.date();
  if (!draft || draft.date !== date) { flush(); loadDraft(date); renderSession(); }
  else if (!dirty && JSON.stringify(normalizeSession(date, ctx.store()?.lifts?.[date])) !== loadedJSON) {
    // Changed elsewhere (another device or a restored backup): reload unless the person is mid-edit.
    if (!$('lift-session').contains(document.activeElement)) { loadDraft(date); renderSession(); }
  } else if (!$('lift-session').contains(document.activeElement)) renderSession();
  renderWeek();
  renderNames();
  progress.render();
  split.render();
  calendar.render();
  winsCard.render();
}

/* ---------- session ---------- */

// `ph`: the gray hint (the aim, or last time's set); `rir`: whether the reps-in-reserve box shows.
function setHtml(s, j, ph, rir, assisted) {
  const u = unit();
  return `<div class="set" data-s="${j}">
    <span class="set-n">${j + 1}</span>
    <span class="set-f"><input type="number" class="set-w" inputmode="decimal" step="any" min="0" value="${s.kg > 0 ? wNum(s.kg) : ''}" placeholder="${ph?.kg > 0 ? wNum(ph.kg) : '0'}" aria-label="Set ${j + 1} ${assisted ? 'assistance' : 'weight'} in ${u}"><span class="u">${u}</span></span>
    <span class="set-x" aria-hidden="true">×</span>
    <span class="set-f"><input type="number" class="set-r" inputmode="numeric" step="1" min="0" value="${s.reps > 0 ? s.reps : ''}" placeholder="${ph?.reps || ''}" aria-label="Set ${j + 1} reps"><span class="u">reps</span></span>
    ${rir ? `<span class="set-f set-rf"><input type="number" class="set-rir" inputmode="numeric" step="1" min="0" max="10" value="${s.rir ?? ''}" placeholder="${ph?.rir ?? ''}" aria-label="Set ${j + 1} reps in reserve"><span class="u">RIR</span></span>` : ''}
    <button type="button" class="remove-btn" data-act="rm-set" aria-label="Remove set ${j + 1}">${ICON_X}</button>
  </div>`;
}

function exBest(ex) {
  let best = null;
  for (const s of ex.sets) { const e = e1rm(s.kg, s.reps); if (e != null && (best == null || e > best)) best = e; }
  return best;
}

// None on assisted lifts: the weight there is help, so the formula doesn't apply.
function bestText(ex) {
  if (currentPrefs().e1rm === 'hide' || isAssisted(ex.name)) return '';
  const best = exBest(ex);
  return best ? `Est. 1RM ${wfmt(best)}` : '';
}

// The strongest improvement on the last time this exercise was done, as the sets are typed.
function winText(ex) {
  const h = history(sessions(), keyOf(ex.name), draft.date);
  const ws = wins(stats(withHints(ex.sets, h.prev?.st.sets), isAssisted(ex.name)), h.prev?.st, h.record, wfmt);
  // Up to two wins, so an extra rep still shows beside a record (volume only when it's the only one).
  const shown = ws.filter(x => x.kind !== 'volume' || ws.length === 1).slice(0, 2);
  return shown.length ? `▲ ${shown.map(x => x.short).join(' · ')} vs last time` : '';
}

// The plan's sets and reps for this exercise on this session's split day, if any.
function planFor(ex) {
  const plan = normalizePlan(ctx.store()?.plan), d = draft.day ? dayById(plan, draft.day.id) : plannedFor(plan, draft.date);
  return d?.exercises.find(x => keyOf(x.name) === keyOf(ex.name)) || null;
}

function exHtml(ex, i) {
  const last = lastSessionWith(keyOf(ex.name), draft.date);
  const lastSets = last?.ex.sets.filter(s => s.reps > 0) || [];
  const best = bestText(ex);
  const pe = planFor(ex), assisted = isAssisted(ex.name), rir = currentPrefs().rir !== 'hide';
  const nx = nextFor(sessions(), ex.name, draft.date, pe, unit(), { youth: isYouth(ctx.store()?.profile?.age), years: liftingYears(ctx.store()?.profile, ctx.today()) });
  const aim = nx ? `${nx.sets} × ${nx.reps}${nx.kg > 0 ? (assisted ? ` with ${wfmt(nx.kg)} assistance` : ` at ${wfmt(nx.kg)}`) : ' reps'}` : '';
  const lastRir = rir && lastSets.some(s => s.rir != null) ? ` · RIR ${lastSets.map(s => s.rir ?? '–').join(', ')}` : '';
  // With suggestions off, the aim and its reason are hidden and the gray numbers are last time's sets.
  const aimNx = currentPrefs().hints !== 'last' ? nx : null;
  const hintFor = j => (aimNx && j < aimNx.sets ? { kg: nx.kg, reps: nx.reps } : lastSets[j] || lastSets[lastSets.length - 1] || ex.sets[j - 1] || (pe?.kg ? { kg: pe.kg } : null));
  return `<div class="lx" data-x="${i}">
    <div class="lx-head">
      <input type="text" class="lx-name" list="lift-names" value="${esc(ex.name)}" maxlength="60" aria-label="Exercise name">
      <button type="button" class="remove-btn" data-act="rm-ex" aria-label="Remove ${esc(ex.name)}">${ICON_X}</button>
    </div>
    ${aimNx ? `<details class="lx-next"><summary><b>Aim: ${esc(aim)}</b> <span class="lx-why">Why?</span></summary><p>${esc(nx.backFrom ? `Back to your usual ${assisted ? 'assistance' : 'working weight'} after the lighter session.` : nx.why)}</p></details>`
      : pe ? `<p class="lx-plan">Plan: ${pe.sets} × ${esc(pe.reps)}${pe.kg && !last ? ` · start at ${esc(wfmt(pe.kg))}` : ''}</p>` : ''}
    ${last ? `<p class="lx-last">Last ${esc(dateShort(last.date))}: ${esc(setsSummary(last.ex.sets, assisted))}${esc(lastRir)}${aimNx && pe ? ` · plan ${pe.sets} × ${esc(pe.reps)}` : ''}</p>` : ''}
    <div class="sets${rir ? ' has-rir' : ''}">${ex.sets.map((s, j) => setHtml(s, j, hintFor(j), rir, assisted)).join('')}</div>
    <p class="lx-win" aria-live="polite">${esc(winText(ex))}</p>
    <div class="lx-foot">
      <button type="button" class="btn btn-plain btn-sm" data-act="add-set">+ Add set</button>
      <button type="button" class="btn btn-plain btn-sm" data-act="rest">${restLabel()}</button>
      <span class="lx-best">${esc(best)}</span>
    </div>
  </div>`;
}

function renderSession() {
  const el = $('lift-session');
  const today = draft.date === ctx.today();
  const dayName = draft.day ? dayById(normalizePlan(ctx.store()?.plan), draft.day.id)?.name || draft.day.name : '';
  $('lift-session-h').textContent = `${today ? 'Today’s session' : `Session, ${dateShort(draft.date)}`}${dayName ? ` · ${dayName}` : ''}`;
  if (!ctx.store()) { el.innerHTML = '<p class="fine">Opening your training log…</p>'; return; }
  if (!draft.exercises.length) {
    // With a split, the day's planned workout (or any other split day) starts with one tap.
    const plan = normalizePlan(ctx.store()?.plan), planned = plannedFor(plan, draft.date);
    const others = plan ? plan.days.filter(d => d !== planned && d.exercises.length) : [];
    el.innerHTML = `<div class="empty"><strong>Nothing logged ${today ? 'yet today' : 'on this day'}.</strong>${plan ? (planned ? `${today ? 'Today' : 'This day'} is ${esc(planned.name)} in your split.` : 'A rest day in your split.') : 'Add an exercise below, or plan a split further down to start workouts with one tap.'} Sets save as you type, and each exercise shows what to aim for, based on your last sessions, as hints.</div>
      ${plan ? `<div class="start-days">${planned?.exercises.length ? `<button type="button" class="btn btn-primary" data-act="start-day" data-day="${esc(planned.id)}">Start ${esc(planned.name)}</button>` : ''}${others.map(d => `<button type="button" class="btn btn-plain btn-sm" data-act="start-day" data-day="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>` : ''}`;
    return;
  }
  el.innerHTML = dayBarHtml() + draft.exercises.map(exHtml).join('') + `<p class="lift-total">${totalLine()}</p>`;
}

function totalLine() {
  const c = clean(draft);
  const sets = c.exercises.reduce((a, x) => a + x.sets.length, 0);
  const vol = sessionVolume(c);
  return `${c.exercises.length} exercise${c.exercises.length === 1 ? '' : 's'} · ${sets} set${sets === 1 ? '' : 's'}${vol ? ` · ${fmt(toU(vol))} ${unit()} lifted` : ''}`;
}

function onInput(e) {
  const t = e.target, xEl = t.closest('.lx');
  if (!xEl || !draft) return;
  const ex = draft.exercises[Number(xEl.dataset.x)];
  if (t.classList.contains('lx-name')) ex.name = t.value;
  else {
    const set = ex.sets[Number(t.closest('.set').dataset.s)];
    const v = Number(t.value);
    if (t.classList.contains('set-w')) set.kg = v > 0 ? Math.round(fromU(v) * 100) / 100 : 0;
    // Blank is "not logged"; 0 is a set taken to failure.
    if (t.classList.contains('set-rir')) { if (t.value === '' || !(v >= 0)) delete set.rir; else set.rir = Math.min(10, Math.round(v)); }
    if (t.classList.contains('set-r')) {
      set.reps = v > 0 ? Math.min(500, Math.round(v)) : 0;
      // Reps typed under a hinted weight (grey, the aim or last time's) mean that weight: fill it in for real.
      const wIn = t.closest('.set').querySelector('.set-w'), hint = Number(wIn.placeholder);
      if (set.reps > 0 && !(set.kg > 0) && wIn.value === '' && hint > 0) { set.kg = Math.round(fromU(hint) * 100) / 100; wIn.value = String(hint); }
    }
    xEl.querySelector('.lx-best').textContent = bestText(ex);
    xEl.querySelector('.lx-win').textContent = winText(ex);
  }
  const total = $('lift-session').querySelector('.lift-total');
  if (total) total.textContent = totalLine();
  winsCard?.render();
  scheduleSave();
}

function onClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  if (b.dataset.act === 'start-day') return startDay(b.dataset.day);
  if (b.dataset.act === 'switch-day') return switchDay(b.dataset.day);
  if (b.dataset.act === 'clear-session') return clearSession(b);
  if (b.dataset.act === 'rest') { startRest(); return; }
  const xEl = b.closest('.lx'), i = Number(xEl.dataset.x), ex = draft.exercises[i];
  if (b.dataset.act === 'add-set') {
    const prev = ex.sets[ex.sets.length - 1];
    ex.sets.push(prev && prev.reps > 0 ? { kg: prev.kg, reps: prev.reps } : { kg: 0, reps: 0 });
  } else if (b.dataset.act === 'rm-set') {
    ex.sets.splice(Number(b.closest('.set').dataset.s), 1);
    if (!ex.sets.length) ex.sets.push({ kg: 0, reps: 0 });
  } else if (b.dataset.act === 'rm-ex') {
    draft.exercises.splice(i, 1);
  }
  scheduleSave();
  renderSession();
  if (b.dataset.act === 'add-set') $('lift-session').querySelector(`.lx[data-x="${i}"] .set:last-child .set-w`)?.focus({ preventScroll: true });
}

// Fills an empty session with a split day's exercises, one blank row per planned set; last
// session's weights and reps show in each row as placeholders.
function startDay(id) {
  const d = dayById(normalizePlan(ctx.store()?.plan), id);
  if (!d || !draft) return;
  draft.day = { id: d.id, name: d.name };
  draft.exercises = d.exercises.map(x => ({ name: x.name, sets: Array.from({ length: x.sets }, () => ({ kg: 0, reps: 0 })) }));
  scheduleSave();
  renderSession();
  $('lift-session').querySelector('.set-w')?.focus({ preventScroll: true });
}

const logged = ex => ex.sets.some(s => s.reps > 0);

// Above a session's exercises: the split's days, to switch what this session is, and a way to start over.
function dayBarHtml() {
  const days = (normalizePlan(ctx.store()?.plan)?.days || []).filter(d => d.exercises.length);
  return `<div class="day-bar">
    ${days.length ? `<div class="day-chips" role="group" aria-label="Workout day">${days.map(d => `<button type="button" class="day-chip" data-act="switch-day" data-day="${esc(d.id)}" aria-pressed="${draft.day?.id === d.id}">${esc(d.name)}</button>`).join('')}</div>` : ''}
    <button type="button" class="link-btn danger" data-act="clear-session">Clear session</button>
  </div>`;
}

// Makes this session a different split day. Exercises with sets already logged stay; the rest of the
// old day's planned exercises are swapped for the new day's.
function switchDay(id) {
  const d = dayById(normalizePlan(ctx.store()?.plan), id);
  if (!d || !draft || draft.day?.id === d.id) return;
  const kept = draft.exercises.filter(x => x.name.trim() && logged(x));
  const have = new Set(kept.map(x => keyOf(x.name)));
  draft.day = { id: d.id, name: d.name };
  draft.exercises = [...kept, ...d.exercises.filter(x => !have.has(keyOf(x.name))).map(x => ({ name: x.name, sets: Array.from({ length: x.sets }, () => ({ kg: 0, reps: 0 })) }))];
  scheduleSave();
  renderSession();
  if (kept.length) ctx.toast(`Switched to ${d.name}. Kept ${kept.length} exercise${kept.length === 1 ? '' : 's'} you’d already logged.`);
}

// Empties the session, back to the choice of split days. Asks again first if sets would be deleted.
function clearSession(b) {
  if (draft.exercises.some(logged) && b.dataset.confirm !== '1') {
    b.dataset.confirm = '1';
    b.textContent = 'Tap again to delete the logged sets';
    return;
  }
  draft.exercises = [];
  draft.day = null;
  scheduleSave();
  renderSession();
}

function addExercise() {
  const name = $('lift-new').value.trim().slice(0, 60);
  if (!name || !draft) { $('lift-new').focus(); return; }
  draft.exercises.push({ name, sets: [{ kg: 0, reps: 0 }] });
  $('lift-new').value = '';
  scheduleSave();
  renderSession();
  $('lift-session').querySelector('.lx:last-of-type .set-w')?.focus({ preventScroll: true });
}

function renderNames() {
  const seen = new Map();
  for (const s of sessions()) for (const x of s.exercises) seen.set(keyOf(x.name), x.name);
  for (const n of EXERCISES) if (!seen.has(keyOf(n))) seen.set(keyOf(n), n);
  $('lift-names').innerHTML = [...seen.values()].map(n => `<option value="${esc(n)}"></option>`).join('');
}

function renderWeek() {
  const t = dateOf(ctx.today()), monday = new Date(t);
  monday.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const from = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const week = sessions().filter(s => s.date >= from && s.date <= ctx.today() && s.exercises.some(x => x.sets.length));
  const sets = week.reduce((a, s) => a + s.exercises.reduce((b, x) => b + x.sets.length, 0), 0);
  const vol = week.reduce((a, s) => a + sessionVolume(s), 0);
  $('lift-week').textContent = week.length
    ? `This week: ${week.length} workout${week.length === 1 ? '' : 's'} · ${sets} set${sets === 1 ? '' : 's'}${vol ? ` · ${fmt(toU(vol))} ${unit()}` : ''}`
    : 'No workouts yet this week';
}
