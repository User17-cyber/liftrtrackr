// Progress → Calendar: the whole log one month at a time. Each day shows the calories eaten and how far
// they were above or below estimated maintenance, with marks for a lifting session and for cardio;
// tapping a day lists everything logged that day: calories, protein, carbs and fat, the weigh-in
// (with the trend weight and the change since the previous weigh-in), the workout's exercises and
// sets, and each cardio session. Weigh-in days get a mark too. The month's averages and totals sit under the grid.
// Above or below uses the current maintenance estimate (targets.js), which the log keeps updated;
// there is no per-day history of it.
import { dayDoc, dayTotals } from './calories.js';
import { targetsFor } from './targets.js';
import { normalizeSession } from './lifting.js';
import { isAssisted } from './progression.js';
import { normalizePlan, sessionDay, WEEKDAYS } from './split.js';
import { cardioEntries, cardioLabel, netKcal, bodyKg } from './cardio.js';
import { bodyweightSeries } from './weight.js';
import { LB_PER_KG } from './metabolism.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return iso(d); };
const mondayOf = s => addDays(s, -((dateOf(s).getDay() + 6) % 7));
const dec = (n, d) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });
const signed = n => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmt(Math.abs(n))}`;
const KM_PER_MI = 1.609344;

let ctx, month = null, sel = null;

export function initMonthCalendar(c) {
  ctx = c;
  $('mc-prev').addEventListener('click', () => shift(-1));
  $('mc-next').addEventListener('click', () => shift(1));
  $('mc-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-date]');
    if (!b) return;
    sel = b.dataset.date;
    render();
    $('mc-day').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  $('mc-day').addEventListener('click', e => {
    const b = e.target.closest('[data-open]');
    if (b && sel) { ctx.setDate(sel); ctx.goTo(b.dataset.open); }
  });
  return { render };
}

function shift(n) {
  month = new Date(month.getFullYear(), month.getMonth() + n, 1);
  const today = ctx.today();
  // Keep a day selected inside the month shown: the same date number, or today if that's sooner.
  const want = new Date(month.getFullYear(), month.getMonth(), Math.min(dateOf(sel).getDate(), new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()));
  sel = iso(want) > today ? today : iso(want);
  render();
}

// Everything the log holds for one day.
function dayInfo(store, d, maint, plan, cardioBy, kg, weighBy) {
  const day = dayDoc(store, d), t = dayTotals(day), meals = day.entries.length;
  const raw = store?.lifts?.[d], s = raw ? normalizeSession(d, raw) : null;
  const lift = s && s.exercises.some(x => x.sets.some(st => st.reps > 0)) ? s : null;
  const cardio = cardioBy.get(d) || [];
  return {
    // Today is still being eaten, so it isn't compared with a whole day's maintenance.
    d, meals, ...t, diff: meals && maint && d < ctx.today() ? t.kcal - maint : null, weigh: weighBy.get(d) || null,
    lift, liftName: lift ? sessionDay(plan, lift)?.name || 'Workout' : null,
    cardio, cardioMin: cardio.reduce((a, e) => a + e.min, 0), cardioKcal: cardio.reduce((a, e) => a + (netKcal(e, kg) || 0), 0),
  };
}

export function render() {
  if (!ctx) return;
  const store = ctx.store(), today = ctx.today();
  sel ||= ctx.date();
  month ||= new Date(dateOf(sel).getFullYear(), dateOf(sel).getMonth(), 1);
  const maint = targetsFor(store, ctx.units()).est?.maintenance;
  const m = maint ? Math.round(maint / 10) * 10 : null;
  const plan = normalizePlan(store?.plan), kg = bodyKg(store);
  const cardioBy = new Map();
  for (const e of cardioEntries(store)) (cardioBy.get(e.d) || cardioBy.set(e.d, []).get(e.d)).push(e);
  // Each weigh-in with its trend and the one before it.
  const weighBy = new Map(bodyweightSeries(store).map((w, i, all) => [w.d, { ...w, prev: all[i - 1] || null }]));
  const info = d => dayInfo(store, d, m, plan, cardioBy, kg, weighBy);

  $('mc-title').textContent = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('mc-next').disabled = iso(new Date(month.getFullYear(), month.getMonth() + 1, 1)) > today;

  const cells = [], inMonth = [];
  const start = mondayOf(iso(month));
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), dt = dateOf(d), here = dt.getMonth() === month.getMonth();
    if (i >= 35 && !here) break;
    if (!here) { cells.push('<span class="mc-cell mc-pad" aria-hidden="true"></span>'); continue; }
    const x = info(d), future = d > today;
    if (!future) inMonth.push(x);
    const label = [dt.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
      x.meals ? `${fmt(x.kcal)} kcal${x.diff != null ? `, ${fmt(Math.abs(x.diff))} ${x.diff >= 0 ? 'above' : 'below'} maintenance` : ''}` : 'no food logged',
      x.weigh ? `weighed in at ${wt(x.weigh.kg)}` : '', x.lift ? `lifted: ${x.liftName}` : '', x.cardio.length ? `cardio ${x.cardioMin} min` : ''].filter(Boolean).join(', ');
    cells.push(`<button type="button" class="mc-cell${d === today ? ' today' : ''}${d === sel ? ' sel' : ''}" data-date="${d}"${future ? ' disabled' : ''} aria-pressed="${d === sel}" aria-label="${esc(label)}">
      <b>${dt.getDate()}</b>
      ${x.meals ? `<span class="mc-kcal">${fmt(x.kcal)}</span>${x.diff != null ? `<span class="mc-diff">${signed(Math.round(x.diff / 10) * 10).replace(/[,.\s]/g, '')}</span>` : ''}` : ''}
      ${x.weigh || x.lift || x.cardio.length ? `<span class="mc-dots">${x.weigh ? '<i class="mc-dot weigh"></i>' : ''}${x.lift ? '<i class="mc-dot lift"></i>' : ''}${x.cardio.length ? '<i class="mc-dot cardio"></i>' : ''}</span>` : ''}
    </button>`);
  }
  $('mc-grid').innerHTML = `<div class="cal-dow">${WEEKDAYS.map(w => `<span>${w.slice(0, 1)}</span>`).join('')}</div><div class="mc-grid">${cells.join('')}</div>`;
  $('mc-legend').innerHTML = `Calories eaten, then ${m ? `above (+) or below (−) your estimated maintenance of ${fmt(m)} kcal` : 'no maintenance comparison until you add your details in Settings'}. <span class="mc-key"><i class="mc-dot weigh"></i> Weigh-in</span> <span class="mc-key"><i class="mc-dot lift"></i> Lifting</span> <span class="mc-key"><i class="mc-dot cardio"></i> Cardio</span>`;
  $('mc-month').innerHTML = monthHtml(inMonth, m);
  $('mc-day').innerHTML = dayHtml(info(sel), m);
}

function monthHtml(days, m) {
  const fed = days.filter(x => x.meals && x.d < ctx.today());
  const avg = k => fed.reduce((a, x) => a + x[k], 0) / fed.length;
  const lifts = days.filter(x => x.lift).length, cardio = days.reduce((a, x) => a + x.cardio.length, 0);
  const min = days.reduce((a, x) => a + x.cardioMin, 0);
  const food = fed.length
    ? `<p><b>${fmt(avg('kcal'))} kcal</b> a day on average over ${fed.length} finished day${fed.length === 1 ? '' : 's'}${m ? `, ${signed(Math.round((avg('kcal') - m) / 10) * 10)} vs maintenance` : ''}.</p>
      <p class="mc-macros">Protein ${fmt(avg('protein'))} g · Carbs ${fmt(avg('carb'))} g · Fat ${fmt(avg('fat'))} g a day</p>`
    : '<p class="muted">No finished days with food this month.</p>';
  return `<h3>This month</h3>${food}<p>${lifts} lifting session${lifts === 1 ? '' : 's'} · ${cardio} cardio session${cardio === 1 ? '' : 's'}${min ? `, ${fmt(min)} min` : ''}</p>`;
}

const wt = kg => (ctx.units() === 'us' ? `${dec(kg * LB_PER_KG, 1)} lb` : `${dec(kg, 1)} kg`);

function weighHtml(w) {
  if (!w) return '<p class="muted">No weigh-in.</p>';
  const p = w.prev, change = p ? w.kg - p.kg : null;
  const since = p ? ` · ${change > 0 ? '+' : change < 0 ? '−' : '±'}${wt(Math.abs(change))} since ${dateOf(p.d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
  return `<p><b>${wt(w.kg)}</b></p><p class="mc-macros">Trend ${wt(w.trend)}${since}</p>`;
}

function dayHtml(x, m) {
  const us = ctx.units() === 'us';
  const w = wt;
  const title = dateOf(x.d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const e = x.protein * 4 + x.carb * 4 + x.fat * 9, pct = v => (e ? ` (${Math.round(v / e * 100)}%)` : '');
  const food = x.meals
    ? `<p><b>${fmt(x.kcal)} kcal</b> in ${x.meals} meal${x.meals === 1 ? '' : 's'}${x.d === ctx.today() ? ' so far' : ''}${x.diff != null ? `, <b>${fmt(Math.abs(x.diff))}</b> ${x.diff >= 0 ? 'above' : 'below'} estimated maintenance (${fmt(m)})` : ''}.</p>
      <div class="mc-mac"><span><i style="background:var(--protein)"></i>Protein <b>${fmt(x.protein)} g</b>${pct(x.protein * 4)}</span><span><i style="background:var(--carb)"></i>Carbs <b>${fmt(x.carb)} g</b>${pct(x.carb * 4)}</span><span><i style="background:var(--fat)"></i>Fat <b>${fmt(x.fat)} g</b>${pct(x.fat * 9)}</span></div>`
    : '<p class="muted">No food logged.</p>';
  const lift = x.lift
    ? `<p><b>${esc(x.liftName)}</b></p><ul class="mc-list">${x.lift.exercises.filter(ex => ex.sets.some(s => s.reps > 0)).map(ex => {
        // On an assisted lift the weight is help, so the best set has the least of it.
        const helped = isAssisted(ex.name), sets = ex.sets.filter(s => s.reps > 0);
        const top = sets.reduce((a, s) => ((helped ? s.kg < a.kg : s.kg > a.kg) || (s.kg === a.kg && s.reps > a.reps) ? s : a), sets[0]);
        return `<li><span>${esc(ex.name)}${ex.note ? `<small class="mc-note">${esc(ex.note)}</small>` : ''}</span><span class="muted">${sets.length} set${sets.length === 1 ? '' : 's'} · ${top.kg > 0 ? `${helped ? 'least assistance' : 'top'} ${w(top.kg)} × ${top.reps}` : `best ${top.reps} reps`}</span></li>`;
      }).join('')}</ul>${x.lift.note ? `<p class="mc-macros">${esc(x.lift.note)}</p>` : ''}`
    : '<p class="muted">No lifting.</p>';
  const cardio = x.cardio.length
    ? `<ul class="mc-list">${x.cardio.map(c => {
        const kcal = netKcal(c, bodyKg(ctx.store()));
        const dist = c.km ? ` · ${dec(us ? c.km / KM_PER_MI : c.km, 2)} ${us ? 'mi' : 'km'}` : '';
        return `<li><span>${esc(cardioLabel(c))}</span><span class="muted">${c.min} min · ${c.effort}${dist}${kcal != null ? ` · ~${fmt(kcal)} kcal` : ''}</span></li>`;
      }).join('')}</ul>`
    : '<p class="muted">No cardio.</p>';
  return `<h2>${esc(title)}</h2>
    <section class="mc-sec"><h3>Food</h3>${food}</section>
    <section class="mc-sec"><h3>Weigh-in</h3>${weighHtml(x.weigh)}</section>
    <section class="mc-sec"><h3>Lifting</h3>${lift}</section>
    <section class="mc-sec"><h3>Cardio</h3>${cardio}</section>
    <div class="mc-open"><button type="button" class="btn btn-tinted btn-sm" data-open="calories">Open food</button><button type="button" class="btn btn-tinted btn-sm" data-open="lifting">Open workout</button></div>`;
}
