// Workout tab: the session being logged. Each exercise shows what was done last time and what to aim
// for (progression.js), and blank set rows suggest those numbers; checking a row logs it. Each set can
// also log reps in reserve (RIR): how many more reps were left, 0 at failure. On assisted lifts the
// weight logged is the help. Edits save as they're made, and anything removed can be undone. The saved
// shape is workout.js, the HTML session-view.js; the split planner, calendar, rest timer and progress
// charts live in their own modules.
import { LB_PER_KG, isYouth } from './metabolism.js';
import { initSplit, startEditing, normalizePlan, plannedFor, dayById } from './split.js';
import { initCalendar } from './lift-calendar.js';
import { initRestTimer, startRest, stopRest } from './rest-timer.js';
import { stats, wins, initWins, history, withHints, hasSets, compare, volumeText } from './improvements.js';
import { nextFor, isAssisted } from './progression.js';
import { initProgress } from './lift-progress.js';
import { liftingYears } from './experience.js';
import { currentPrefs } from './appearance.js';
import { EXERCISES } from './exercises.js';
import { e1rm, normalizeSession, cleanSession as clean, weekWorkouts, keyOf, isLogged, logged } from './workout.js';
import { exHtml, endHtml, summaryHtml, totalLine, dayChips, countHtml } from './session-view.js';
import { skeleton } from './ui.js';

export { EXERCISES } from './exercises.js';
export { e1rm, normalizeSession } from './workout.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 });
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateShort = s => dateOf(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dateOf(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const blank = () => ({ kg: 0, reps: 0 });
const blanks = n => Array.from({ length: n || 1 }, blank);

// `draft` is the edit copy of the shown day: rows may be blank, a typed row not yet checked has
// ok: false, and an exercise whose note box is open has noteOpen. `editing` is the day whose logging
// controls stay up although it is finished or in the past.
let ctx, draft = null, editing = null, loadedJSON = '', dirty = false, saveTimer = null, split = null, calendar = null, winsCard = null, progress = null;

/* ---------- data ---------- */

function sessions() {
  const all = ctx.store()?.lifts || {};
  const out = Object.entries(all).filter(([d]) => ISO_RE.test(d)).map(([d, s]) => normalizeSession(d, s));
  if (draft && !out.some(s => s.date === draft.date)) out.push(clean(draft));
  return out.map(s => (draft && s.date === draft.date ? clean(draft) : s)).sort((a, b) => a.date.localeCompare(b.date));
}

function lastSessionWith(key, before) {
  const list = sessions().filter(s => s.date < before);
  for (let i = list.length - 1; i >= 0; i--) {
    const ex = list[i].exercises.find(x => keyOf(x.name) === key && logged(x));
    if (ex) return { date: list[i].date, ex };
  }
  return null;
}

/* ---------- units ---------- */

const unit = () => (ctx.units() === 'us' ? 'lb' : 'kg');
const toU = kg => (unit() === 'lb' ? kg * LB_PER_KG : kg);
const fromU = v => (unit() === 'lb' ? v / LB_PER_KG : v);
// One decimal, or two for kilos on the quarter (71.25 is a real plate weight, not false precision).
const wNum = kg => { const v = Math.round(toU(kg) * 100) / 100; return unit() === 'kg' && Number.isInteger(v * 4) ? v : Math.round(v * 10) / 10; };
const wfmt = kg => `${fmt(wNum(kg), 2)} ${unit()}`;
const viewCtx = () => ({ unit, toU, wfmt, wNum, dateShort, rir: currentPrefs().rir !== 'hide' });

/* ---------- editing state ---------- */

function loadDraft(date) {
  const doc = normalizeSession(date, ctx.store()?.lifts?.[date]);
  // An exercise started from the split but not yet done gets one blank row per planned set.
  const planned = doc.day ? dayById(normalizePlan(ctx.store()?.plan), doc.day.id) : null;
  const rows = name => blanks(planned?.exercises.find(x => keyOf(x.name) === keyOf(name))?.sets);
  // The rest of a planned exercise's sets stay as blank rows until the workout is finished.
  const fill = (x, list) => (doc.done || date !== ctx.today() ? list : [...list, ...rows(x.name).slice(list.length)]);
  draft = { ...doc, day: doc.day || null, exercises: doc.exercises.map(x => ({ ...x, sets: x.sets.length ? fill(x, x.sets.map(s => ({ ...s }))) : rows(x.name) })) };
  if (editing !== date) editing = null;
  loadedJSON = JSON.stringify(doc);
}

function scheduleSave() {
  editing = draft.date;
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

// Says what was removed and offers to put it back. `restore` changes the session the removal was made
// on, which may no longer be the one on screen.
function undoable(msg, restore) {
  const d = draft;
  ctx.toast(msg, { label: 'Undo', run: () => {
    restore(d);
    if (d === draft) { scheduleSave(); renderSession(); winsCard.render(); }
    else ctx.store().saveLift(d.date, clean(d)).catch(e => ctx.toast(ctx.saveError(e)));
  } });
}

/* ---------- setup ---------- */

export function initLifting(c) {
  ctx = c;
  const card = $('lift-card');
  card.addEventListener('input', onInput);
  card.addEventListener('change', e => { if (e.target.classList.contains('lx-name')) { renderSession(); renderNames(); } });
  card.addEventListener('click', onClick);
  card.addEventListener('keydown', onKey);
  $('lift-add').addEventListener('click', addExercise);
  $('lift-new').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addExercise(); } });
  // A workout is often closed mid-set: save what's typed when the app is hidden.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
  addEventListener('pagehide', flushAll);
  const sub = { ...c, sessions, onPlanChange: () => render() };
  split = initSplit(sub);
  calendar = initCalendar(sub);
  winsCard = initWins({ ...sub, wfmt, summaryShown: d => draft?.date === d && showsSummary() });
  progress = initProgress({ ...sub, unit, toU, wfmt });
  initRestTimer(c);
  $('split-edit').addEventListener('click', () => startEditing());
  return { render, flush: flushAll, start, renderProgress: range => progress.render(range) };
}

function flushAll() { flush(); split?.flush(); }

export function render() {
  if (!ctx) return;
  const date = ctx.date(), busy = $('lift-card').contains(document.activeElement);
  if (!draft || draft.date !== date) { flush(); loadDraft(date); renderSession(); }
  else if (!dirty && JSON.stringify(normalizeSession(date, ctx.store()?.lifts?.[date])) !== loadedJSON) {
    // Changed elsewhere (another device or a restored backup): reload unless the person is mid-edit.
    if (!busy) { loadDraft(date); renderSession(); }
  } else if (!busy) renderSession();
  renderWeek();
  renderNames();
  split.render();
  calendar.render();
  winsCard.render();
}

// From the Today screen: opens today's workout, starting a split day (or an empty one) if there's none.
function start(dayId) {
  render();
  if (draft.exercises.length) return;
  if (dayId) startDay(dayId); else $('lift-new').focus();
}

/* ---------- session ---------- */

// None on assisted lifts: the weight there is help, so the formula doesn't apply.
function bestText(ex) {
  if (currentPrefs().e1rm === 'hide' || isAssisted(ex.name)) return '';
  const best = Math.max(0, ...ex.sets.map(s => e1rm(s.kg, s.reps) || 0));
  return best ? `Est. 1RM ~${fmt(toU(best))} ${unit()}` : '';
}

// The strongest improvement on the last time this exercise was done, as the sets are logged.
function winText(ex) {
  const h = history(sessions(), keyOf(ex.name), draft.date);
  const ws = wins(stats(withHints(ex.sets, h.prev?.st.sets), isAssisted(ex.name)), h.prev?.st, h.record, wfmt);
  // Up to two wins, so an extra rep still shows beside a record (volume only when it's the only one).
  const shown = ws.filter(x => x.kind !== 'volume' || ws.length === 1).slice(0, 2);
  return shown.length ? `${shown.map(x => x.short).join(' · ')}${shown.some(x => x.kind !== 'record') ? ' vs last time' : ''}` : '';
}

// The plan's sets and reps for this exercise on this session's split day, if any.
function planFor(ex) {
  const plan = normalizePlan(ctx.store()?.plan), d = draft.day ? dayById(plan, draft.day.id) : plannedFor(plan, draft.date);
  return d?.exercises.find(x => keyOf(x.name) === keyOf(ex.name)) || null;
}

// What to show beside an exercise: last time, the aim and why, the plan and the suggestion per row.
function guideFor(ex) {
  const last = lastSessionWith(keyOf(ex.name), draft.date), lastSets = last?.ex.sets.filter(isLogged) || [];
  const pe = planFor(ex), assisted = isAssisted(ex.name), profile = ctx.store()?.profile;
  // With suggestions off, the aim and its reason are hidden and the gray numbers are last time's sets.
  const nx = currentPrefs().hints === 'last' ? null : nextFor(sessions(), ex.name, draft.date, pe, unit(), { youth: isYouth(profile?.age), years: liftingYears(profile, ctx.today()) });
  const planText = pe ? `${pe.sets} × ${pe.reps}${pe.kg && !last ? `, start at ${wfmt(pe.kg)}` : ''}` : '';
  const before = (ex2, j) => ex2.sets.slice(0, j).filter(isLogged).at(-1);
  return {
    last, best: bestText(ex), win: winText(ex), noteOpen: ex.noteOpen,
    aim: nx ? `${nx.sets} × ${nx.reps}${nx.kg > 0 ? (assisted ? ` with ${wfmt(nx.kg)} assistance` : ` at ${wfmt(nx.kg)}`) : ''}` : '',
    why: nx ? `${nx.backFrom ? `Back to your usual ${assisted ? 'assistance' : 'working weight'} after the lighter session.` : nx.why}${pe ? ` Your plan: ${planText}.` : ''}` : '',
    plan: nx ? '' : planText,
    hintFor: j => (nx && j < nx.sets ? { kg: nx.kg, reps: nx.reps } : lastSets[j] || before(ex, j) || lastSets.at(-1) || (pe?.kg ? { kg: pe.kg } : null)),
  };
}

const splitDays = () => (normalizePlan(ctx.store()?.plan)?.days || []).filter(d => d.exercises.length);
const showsSummary = () => !!draft && hasSets(draft) && editing !== draft.date && (!!draft.done || draft.date < ctx.today());

function renderSession() {
  const el = $('lift-session'), end = $('lift-end'), today = draft.date === ctx.today(), v = viewCtx();
  const dayName = draft.day ? dayById(normalizePlan(ctx.store()?.plan), draft.day.id)?.name || draft.day.name : '';
  const title = dayName || (today ? 'Today’s workout' : 'Workout'), summary = showsSummary();
  $('lift-session-h').textContent = `${title}${today ? '' : `, ${dateShort(draft.date)}`}${summary && draft.done ? ' · finished' : ''}`;
  $('lift-add-row').hidden = summary || !ctx.store();
  if (!ctx.store()) { el.innerHTML = skeleton('Opening your workout log', 4); end.innerHTML = ''; return; }
  if (summary) {
    const list = sessions().filter(hasSets);
    el.innerHTML = summaryHtml(draft, { ...compare(list, draft, wfmt), volume: volumeText(list, clean(draft), normalizePlan(ctx.store()?.plan)) }, v);
    end.innerHTML = '';
    return;
  }
  if (!draft.exercises.length) { el.innerHTML = emptyHtml(today); end.innerHTML = ''; return; }
  const days = splitDays(), open = $('lift-more')?.open;
  el.innerHTML = (days.length > 1 && !hasSets(draft) ? dayChips(days, draft.day?.id) : '') + draft.exercises.map((x, i) => exHtml(x, i, guideFor(x), v)).join('');
  end.innerHTML = endHtml(draft, days, v, open);
}

// With a split, the day's planned workout (or any other split day) starts with one tap.
function emptyHtml(today) {
  const plan = normalizePlan(ctx.store()?.plan), planned = plannedFor(plan, draft.date), others = splitDays().filter(d => d.id !== planned?.id);
  const say = plan ? (planned ? `${today ? 'Today' : 'This day'} is ${esc(planned.name)} in your split.` : `${today ? 'Today' : 'This day'} is a rest day in your split. You can still log one.`)
    : 'Add your first exercise below. Each one then shows what you did last time and what to aim for.';
  return `<p class="lift-empty">${say}</p>
    ${plan ? `<div class="start-days">${planned?.exercises.length ? `<button type="button" class="btn btn-primary" data-act="start-day" data-day="${esc(planned.id)}">Start ${esc(planned.name)}</button>` : ''}${others.map(d => `<button type="button" class="btn btn-plain btn-sm" data-act="start-day" data-day="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>` : ''}`;
}

/* ---------- events ---------- */

function onInput(e) {
  const t = e.target, xEl = t.closest('.lx');
  if (!draft) return;
  if (t.id === 'lift-note') { draft.note = t.value; scheduleSave(); return; }
  if (!xEl) return;
  const ex = draft.exercises[Number(xEl.dataset.x)];
  if (t.classList.contains('lx-name')) ex.name = t.value;
  else if (t.classList.contains('ex-note')) { ex.note = t.value; ex.noteOpen = true; }
  else {
    const set = ex.sets[Number(t.closest('.set').dataset.s)], val = Number(t.value);
    if (t.classList.contains('set-w')) set.kg = val > 0 ? Math.round(fromU(val) * 100) / 100 : 0;
    // Blank is "not logged"; 0 is a set taken to failure.
    if (t.classList.contains('set-rir')) { if (t.value === '' || !(val >= 0)) delete set.rir; else set.rir = Math.min(10, Math.round(val)); }
    if (t.classList.contains('set-r')) {
      if (!isLogged(set)) set.ok = false;
      set.reps = val > 0 ? Math.min(500, Math.round(val)) : 0;
      if (isLogged(set)) takeWeight(set, t.closest('.set'));
    }
    refreshTotals(xEl, ex);
  }
  winsCard?.render();
  scheduleSave();
}

// Reps logged under a suggested weight mean that weight: fill it in for real (the exact suggestion, not
// the rounded figure shown).
function takeWeight(set, row) {
  const w = row.querySelector('.set-w'), hint = Number(w.dataset.kg);
  if (!(set.kg > 0) && w.value === '' && hint > 0) { set.kg = Math.round(hint * 100) / 100; w.value = w.placeholder; }
}

function refreshTotals(xEl, ex) {
  xEl.querySelector('.lx-best').textContent = bestText(ex);
  xEl.querySelector('.lx-win').textContent = winText(ex);
  xEl.querySelector('.lx-count').innerHTML = countHtml(ex);
  const total = $('lift-end').querySelector('.lift-total'), fin = $('lift-end').querySelector('[data-act="finish"]');
  if (total) total.innerHTML = totalLine(draft, viewCtx());
  if (fin) fin.disabled = !hasSets(draft);
}

// Enter moves along the row, then logs it and goes to the next one.
function onKey(e) {
  const t = e.target;
  if (e.key !== 'Enter' || e.isComposing || !t.closest('.set') || t.matches('button')) return;
  e.preventDefault();
  const row = t.closest('.set');
  const next = t.classList.contains('set-w') ? row.querySelector('.set-r') : t.classList.contains('set-r') ? row.querySelector('.set-rir') : null;
  if (next) { next.focus(); return; }
  const x = row.closest('.lx').dataset.x, j = Number(row.dataset.s);
  if (row.querySelector('.set-ok').getAttribute('aria-pressed') !== 'true') toggleSet(Number(x), j);
  ($('lift-session').querySelector(`.lx[data-x="${x}"] .set[data-s="${j + 1}"]:not(.is-on) .set-w`) || okBtn(x, j))?.focus();
}

const okBtn = (i, j) => $('lift-session').querySelector(`.lx[data-x="${i}"] .set[data-s="${j}"] .set-ok`);

// The check on a set: logs what's typed or suggested and starts the rest timer. On a logged set it
// clears the row again.
function toggleSet(i, j) {
  const ex = draft.exercises[i], set = ex.sets[j], row = okBtn(i, j).closest('.set'), reps = row.querySelector('.set-r');
  if (isLogged(set) && set.ok !== false) {
    const was = { ...set };
    delete set.rir;
    Object.assign(set, blank());
    undoable(`Set ${j + 1} of ${ex.name} cleared`, () => Object.assign(set, was));
  } else {
    if (!isLogged(set)) set.reps = Math.round(Number(reps.placeholder)) || 0;
    if (!isLogged(set)) { reps.focus(); ctx.toast('Enter the reps you did first.'); return; }
    takeWeight(set, row);
    delete set.ok;
    // No rest after the last set of a planned day. Without a plan, another set may always follow.
    const more = !draft.day || draft.exercises.some(x => x.sets.some(s => !isLogged(s)));
    if (more && draft.date === ctx.today() && currentPrefs().autorest !== 'off') startRest();
  }
  scheduleSave();
  renderSession();
  winsCard.render();
  okBtn(i, j)?.focus({ preventScroll: true });
}

function onClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b || !draft) return;
  const act = b.dataset.act, xEl = b.closest('.lx'), i = Number(xEl?.dataset.x), ex = xEl && draft.exercises[i];
  if (act === 'ok') return toggleSet(i, Number(b.closest('.set').dataset.s));
  if (act === 'start-day') return startDay(b.dataset.day);
  if (act === 'switch-day') return switchDay(b.dataset.day);
  if (act === 'clear-session') return clearSession();
  if (act === 'finish') return finish();
  if (act === 'reopen') return reopen();
  if (act === 'rest') return startRest();
  if (act === 'add-set') ex.sets.push(blank());
  if (act === 'note') ex.noteOpen = true;
  if (act === 'rm-set') {
    const [gone] = ex.sets.splice(-1), at = ex.sets.length;
    if (isLogged(gone)) undoable(`Set ${at + 1} of ${ex.name} removed`, () => ex.sets.splice(at, 0, gone));
  }
  if (act === 'rm-ex') { draft.exercises.splice(i, 1); undoable(`${ex.name || 'Exercise'} removed`, d => d.exercises.splice(i, 0, ex)); }
  scheduleSave();
  renderSession();
  winsCard.render();
  const box = $('lift-session').querySelector(`.lx[data-x="${i}"]`);
  if (act === 'note') box?.querySelector('.ex-note')?.focus();
  else if (act === 'add-set') box?.querySelector('.set:last-child .set-ok')?.focus({ preventScroll: true });
  else if (act === 'rm-set') (box?.querySelector('[data-act="rm-set"]') || box?.querySelector('[data-act="add-set"]'))?.focus({ preventScroll: true });
}

function finish() {
  draft.done = new Date().toISOString();
  stopRest();
  scheduleSave();
  editing = null;
  flush();
  renderSession(); renderWeek(); winsCard.render();
  $('lift-card').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  undoable('Workout finished', d => { delete d.done; });
}

function reopen() {
  delete draft.done;
  scheduleSave();
  renderSession(); renderWeek(); winsCard.render();
}

// Fills an empty session with a split day's exercises, one blank row per planned set.
function startDay(id) {
  const d = dayById(normalizePlan(ctx.store()?.plan), id);
  if (!d || !draft) return;
  draft.day = { id: d.id, name: d.name };
  draft.exercises = d.exercises.map(x => ({ name: x.name, sets: blanks(x.sets) }));
  scheduleSave();
  renderSession();
  $('lift-session').querySelector('.set-ok')?.focus({ preventScroll: true });
}

// Makes this session a different split day. Exercises with sets already logged stay; the rest of the
// old day's planned exercises are swapped for the new day's.
function switchDay(id) {
  const d = dayById(normalizePlan(ctx.store()?.plan), id);
  if (!d || !draft || draft.day?.id === d.id) return;
  const was = { day: draft.day, exercises: draft.exercises }, kept = draft.exercises.filter(x => x.name.trim() && logged(x));
  const have = new Set(kept.map(x => keyOf(x.name)));
  draft.day = { id: d.id, name: d.name };
  draft.exercises = [...kept, ...d.exercises.filter(x => !have.has(keyOf(x.name))).map(x => ({ name: x.name, sets: blanks(x.sets) }))];
  scheduleSave();
  renderSession();
  if (kept.length) undoable(`Switched to ${d.name}, with the ${kept.length} exercise${kept.length === 1 ? '' : 's'} you’d logged`, s => Object.assign(s, was));
}

// Empties the session, back to the choice of split days.
function clearSession() {
  const was = { exercises: draft.exercises, day: draft.day, note: draft.note };
  Object.assign(draft, { exercises: [], day: null, note: '' });
  stopRest();
  undoable('Workout cleared', d => Object.assign(d, was, { exercises: [...was.exercises, ...d.exercises] }));
  scheduleSave();
  renderSession(); renderWeek(); winsCard.render();
}

function addExercise() {
  const name = $('lift-new').value.trim().slice(0, 60);
  if (!name || !draft) { $('lift-new').focus(); return; }
  const pe = planFor({ name });
  draft.exercises.push({ name, sets: blanks(pe?.sets || lastSessionWith(keyOf(name), draft.date)?.ex.sets.filter(isLogged).length) });
  $('lift-new').value = '';
  scheduleSave();
  renderSession();
  $('lift-session').querySelector('.lx:last-of-type .set-w')?.focus();
}

function renderNames() {
  const seen = new Map();
  for (const s of sessions()) for (const x of s.exercises) seen.set(keyOf(x.name), x.name);
  for (const n of EXERCISES) if (!seen.has(keyOf(n))) seen.set(keyOf(n), n);
  $('lift-names').innerHTML = [...seen.values()].map(n => `<option value="${esc(n)}"></option>`).join('');
}

function renderWeek() {
  const { list, planned } = weekWorkouts(ctx.store(), ctx.today()), sets = list.reduce((a, s) => a + s.exercises.reduce((b, x) => b + x.sets.length, 0), 0);
  $('lift-week').textContent = list.length
    ? `This week: ${list.length}${planned ? ` of ${planned} planned` : ''} workout${(planned || list.length) === 1 ? '' : 's'}, ${sets} set${sets === 1 ? '' : 's'}`
    : planned ? `${planned} workout${planned === 1 ? '' : 's'} planned this week` : 'No workouts logged this week';
}
