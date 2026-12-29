// Today: what's next, where today's workout and food stand, a weigh-in, and how the week is going. It
// only reads the log; logging happens on the other tabs, except the weigh-in. One button is filled: the
// next useful thing to do.
import { LB_PER_KG } from './metabolism.js';
import { dayDoc, dayTotals } from './calories.js';
import { MEALS, defaultMeal } from './analyze.js';
import { bodyweightSeries } from './weight.js';
import { workoutStatus, weekWorkouts, nextPlanned, logged } from './workout.js';
import { daySummary, macroAims, aimText } from './day-summary.js';
import { ICON, skeleton } from './ui.js';
import { dayNum } from './charts.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

let ctx;

export function initToday(c) {
  ctx = c;
  const el = $('td-body');
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    if (b.dataset.do === 'workout') ctx.startWorkout(b.dataset.day || null);
    if (b.dataset.do === 'open-workout') ctx.openToday('lifting');
    if (b.dataset.do === 'food') ctx.openToday('calories', 'log');
    if (b.dataset.do === 'meals') ctx.openToday('calories', 'meals');
    if (b.dataset.do === 'plan') { ctx.openToday('lifting', 'split'); $('split').open = true; }
  });
  el.addEventListener('submit', onWeigh);
  return { render };
}

export function render() {
  if (!ctx) return;
  const today = ctx.today(), store = ctx.store(), el = $('td-body');
  $('td-date').textContent = dateOf(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  if (!store) { el.innerHTML = `<div class="view-grid"><div class="stack"><div class="card">${skeleton()}</div><div class="card">${skeleton('Opening your log', 5)}</div></div></div>`; return; }
  const focus = document.activeElement?.closest?.('#td-body') ? document.activeElement.id || document.activeElement.dataset.do : null;
  const w = workoutStatus(store, today), workoutNext = w.state === 'active' || w.state === 'planned';
  el.innerHTML = `<div class="view-grid">
    <div class="stack">
      <section class="card" aria-labelledby="td-w">${workoutHtml(w, workoutNext, store, today)}</section>
      <section class="card" aria-labelledby="td-f">${foodHtml(store, today, !workoutNext)}</section>
    </div>
    <div class="stack">
      <section class="card" aria-labelledby="td-b">${weighHtml(store, today)}</section>
      <section class="card" aria-labelledby="td-p">${weekHtml(store, today)}</section>
    </div>
  </div>`;
  if (focus) ($(focus) || el.querySelector(`[data-do="${focus}"]`))?.focus({ preventScroll: true });
}

const btn = (label, what, primary, extra = '') => `<button type="button" class="btn ${primary ? 'btn-primary' : 'btn-tinted'} btn-block" data-do="${what}"${extra}>${label}</button>`;
const head = (id, title, side = '') => `<div class="card-head"><h2 id="${id}">${title}</h2>${side}</div>`;

function workoutHtml(w, primary, store, today) {
  const name = w.day ? esc(w.day.name) : 'Workout', list = xs => esc(xs.slice(0, 4).map(x => x.name).join(', ') + (xs.length > 4 ? ` and ${xs.length - 4} more` : ''));
  if (w.state === 'active') {
    return `${head('td-w', w.sets ? `${name} in progress` : `${name} started`, `<span class="muted num">${w.planned ? `${w.sets} of ${w.planned} sets` : plural(w.sets, 'set')}</span>`)}
      ${w.planned ? `<div class="td-bar" aria-hidden="true"><i style="transform:scaleX(${Math.min(1, w.sets / w.planned)})"></i></div>` : ''}
      ${nextUp(w)}${btn(w.sets ? 'Continue workout' : 'Log your first set', 'open-workout', primary)}`;
  }
  if (w.state === 'done') {
    const done = w.session.exercises.filter(logged);
    return `${head('td-w', `${name} done`, `<span class="ls-check" aria-hidden="true">${ICON.check}</span>`)}
      <p class="td-line">${plural(done.length, 'exercise')}, ${plural(w.sets, 'set')}</p>
      <button type="button" class="link-btn" data-do="open-workout">View workout</button>`;
  }
  if (w.state === 'planned') {
    return `${head('td-w', name, '<span class="muted">Today’s workout</span>')}
      <p class="td-line muted">${plural(w.day.exercises.length, 'exercise')}, ${plural(w.planned, 'set')}: ${list(w.day.exercises)}</p>
      ${btn(`Start ${name}`, 'workout', primary, ` data-day="${esc(w.day.id)}"`)}`;
  }
  const next = nextPlanned(store, today);
  if (w.state === 'rest') {
    return `${head('td-w', 'Rest day')}
      ${next ? `<p class="td-line muted">Next is ${esc(next.day.name)} on ${dateOf(next.date).toLocaleDateString(undefined, { weekday: 'long' })}.</p>` : ''}
      <button type="button" class="link-btn" data-do="workout">Log a workout anyway</button>`;
  }
  return `${head('td-w', 'Workout')}<p class="td-line muted">Nothing logged today. A weekly split puts each day’s workout here, ready to start.</p>
    <div class="td-two"><button type="button" class="btn btn-tinted" data-do="workout">Start workout</button><button type="button" class="btn btn-plain" data-do="plan">Plan a split</button></div>`;
}

function nextUp(w) {
  const x = w.session.exercises.find(e => e.sets.length < (w.day?.exercises.find(p => p.name.toLowerCase() === e.name.toLowerCase())?.sets || 1));
  return x ? `<p class="td-line muted">Next: ${esc(x.name)}</p>` : '<p class="td-line muted">All planned sets are logged. Finish when you’re ready.</p>';
}

function foodHtml(store, today, primary) {
  const entries = dayDoc(store, today).entries, t = dayTotals({ entries }), due = defaultMeal();
  const by = Object.entries(MEALS).map(([k, label]) => [label, entries.filter(e => e.meal === k).reduce((a, e) => a + (Number(e.totals?.kcal) || 0), 0)]).filter(([, v]) => v > 0);
  return `${head('td-f', 'Food', entries.length ? `<button type="button" class="link-btn" data-do="meals">${plural(entries.length, 'meal')}</button>` : '<span class="muted">Nothing logged yet</span>')}
    ${daySummary(t, store, ctx.units())}
    ${by.length ? `<p class="td-line muted td-meals">${by.map(([l, v]) => `${l} ${fmt(v)}`).join(' · ')} kcal</p>` : ''}
    ${btn(entries.some(e => e.meal === due) ? 'Log a meal' : `Log ${MEALS[due].toLowerCase()}`, 'food', primary)}`;
}

/* ---------- weigh-in ---------- */

const unit = () => (ctx.units() === 'us' ? 'lb' : 'kg');
const toU = kg => (unit() === 'lb' ? kg * LB_PER_KG : kg);
const wfmt = kg => `${fmt(toU(kg), 1)} ${unit()}`;

function weighHtml(store, today) {
  const s = bodyweightSeries(store), last = s.at(-1);
  if (last?.d === today) return `${head('td-b', 'Weigh-in', `<button type="button" class="link-btn" data-goto="weight">Change</button>`)}<p class="td-line"><b>${wfmt(last.kg)}</b> today${s.length > 1 ? `<span class="muted">, trend ${wfmt(last.trend)}</span>` : ''}</p>`;
  const ago = last ? dayNum(today) - last.day : 0;
  return `${head('td-b', 'Weigh-in', last ? `<span class="muted">${wfmt(last.kg)} ${ago === 1 ? 'yesterday' : `${ago} days ago`}</span>` : '')}
    <form id="td-weigh" class="td-weigh" novalidate>
      <label class="visually-hidden" for="td-kg">Today’s weight in ${unit()}</label>
      <div class="field-row"><input id="td-kg" type="number" inputmode="decimal" enterkeyhint="done" step="0.1" min="0" placeholder="${last ? fmt(toU(last.kg), 1) : unit() === 'lb' ? '175.0' : '80.0'}" aria-describedby="td-kg-err"><span class="u">${unit()}</span></div>
      <button type="submit" class="btn btn-tinted">Save</button>
      <p id="td-kg-err" class="form-error" role="alert" hidden></p>
    </form>`;
}

async function onWeigh(e) {
  e.preventDefault();
  const input = $('td-kg'), v = Number(input.value), err = $('td-kg-err');
  const bad = v > 0 ? await ctx.weighIn(unit() === 'lb' ? v / LB_PER_KG : v) : 'Enter your weight first.';
  if (bad) { err.textContent = bad; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
  if (bad === '') { input.blur(); render(); }
}

/* ---------- the week ---------- */

function weekHtml(store, today) {
  const { from, list, planned } = weekWorkouts(store, today), rows = [];
  rows.push(['Workouts', planned ? `${list.length} of ${planned} planned` : list.length ? `${list.length} logged` : 'None logged yet', '']);
  // Averages use finished days, so this morning's breakfast doesn't pull them down.
  const days = Object.keys(store.days || {}).filter(d => d >= from && d < today).map(d => dayTotals(dayDoc(store, d))).filter(t => t.kcal > 0);
  const aim = macroAims(store, ctx.units()).protein, avg = days.reduce((a, t) => a + t.protein, 0) / days.length;
  rows.push(['Protein', days.length ? `About ${fmt(Math.round(avg / 5) * 5)} g a day` : 'No finished days logged', days.length ? `from ${plural(days.length, 'finished day')}, ${aimText(aim)}` : `${aimText(aim)} a day`]);
  const s = bodyweightSeries(store), now = s.at(-1), then = s.filter(p => p.day <= dayNum(today) - 21).at(-1);
  if (now && then && dayNum(today) - now.day <= 14) {
    const c = Math.round(toU(now.trend - then.trend) * 10) / 10, wk = Math.round((now.day - then.day) / 7);
    rows.push(['Weight trend', c === 0 ? 'Steady' : `${c < 0 ? 'Down' : 'Up'} ${fmt(Math.abs(c), 1)} ${unit()}`, `over ${plural(wk, 'week')}`]);
  } else rows.push(['Weight trend', 'Not enough weigh-ins yet', 'Needs about 3 weeks']);
  return `${head('td-p', 'This week', '<button type="button" class="link-btn" data-goto="progress">All trends</button>')}
    <dl class="stats">${rows.map(([k, v, sub]) => `<div><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>`;
}
