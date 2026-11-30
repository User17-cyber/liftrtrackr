// Lifting → Progress: one exercise's records and charts of its top set's weight and reps per session,
// beside the bodyweight trend. On an assisted lift the weight is help, so the top set is the one with
// the least help, a record is a new low, and there is no estimated 1RM.
import { timeChart, dayAtPointer, hoverAt, nearest, dayNum } from './charts.js';
import { bodyweightSeries } from './weight.js';
import { e1rm } from './lifting.js';
import { isAssisted } from './progression.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyOf = name => String(name || '').trim().toLowerCase();
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateShort = s => dateOf(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dateOf(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const RANGES = [['3M', 91], ['6M', 182], ['1Y', 365], ['All', 0]];

// `c` adds to the app context: sessions(), unit(), toU(kg) and wfmt(kg) from lifting.js.
let ctx, pick = null, range = 91, charts = null;

export function initProgress(c) {
  ctx = c;
  $('lift-progress').addEventListener('change', e => { if (e.target.id === 'lift-pick') { pick = e.target.value; render(); } });
  $('lift-ranges').addEventListener('click', e => {
    const b = e.target.closest('[data-range]');
    if (b) { range = Number(b.dataset.range); render(); }
  });
  const wrap = $('lift-charts');
  const onPointer = e => {
    const el = e.target.closest('.chart');
    if (!el || !charts) return;
    const v = charts.views[el.id];
    const d = dayAtPointer(el, v, e);
    drawHover(d == null ? null : nearest(charts.sessions, d));
  };
  wrap.addEventListener('pointermove', onPointer);
  wrap.addEventListener('pointerdown', onPointer);
  wrap.addEventListener('pointerleave', () => drawHover(null));
  let lastW = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== lastW) { lastW = w; drawCharts(); } }).observe(wrap);
  return { render };
}

// Per-session figures for one exercise, oldest first. The top set is the heaviest (on an assisted
// lift the least help), most reps on ties.
function seriesFor(key) {
  const assisted = isAssisted(key), out = [];
  for (const s of ctx.sessions()) {
    const sets = s.exercises.filter(x => keyOf(x.name) === key).flatMap(x => x.sets).filter(st => st.reps > 0);
    if (!sets.length) continue;
    let best = null, bestSet = null, top = sets[0], maxReps = 0;
    for (const st of sets) {
      const e = assisted ? null : e1rm(st.kg, st.reps);
      if (e != null && (best == null || e > best)) { best = e; bestSet = st; }
      if ((assisted ? st.kg < top.kg : st.kg > top.kg) || (st.kg === top.kg && st.reps > top.reps)) top = st;
      maxReps = Math.max(maxReps, st.reps);
    }
    out.push({ date: s.date, day: dayNum(s.date), best, bestSet, top, maxReps, sets: sets.length });
  }
  return out;
}

export function render() {
  const { wfmt } = ctx;
  const counts = new Map();
  for (const s of ctx.sessions()) for (const x of s.exercises) if (x.sets.length) {
    const k = keyOf(x.name), c = counts.get(k) || { name: x.name, n: 0, last: '' };
    c.n++; c.last = s.date; c.name = x.name; counts.set(k, c);
  }
  const list = [...counts.entries()].sort((a, b) => b[1].last.localeCompare(a[1].last));
  const box = $('lift-progress');
  if (!list.length) {
    box.innerHTML = '<p class="empty">Charts of your weight, reps and bodyweight for each exercise appear here once you log sets.</p>';
    $('lift-tools').hidden = true; charts = null;
    return;
  }
  if (!pick || !counts.has(pick)) pick = list[0][0];
  $('lift-tools').hidden = false;
  const s = seriesFor(pick), assisted = isAssisted(pick);
  const weighted = s.some(p => p.top.kg > 0);
  const bw = bodyweightSeries(ctx.store());
  const rows = [];
  const bestP = s.reduce((a, p) => (p.best != null && (!a || p.best > a.best) ? p : a), null);
  if (bestP) {
    const bwAt = nearest(bw, bestP.day);
    rows.push(['Best estimated 1RM', wfmt(bestP.best), `${wfmt(bestP.bestSet.kg)} × ${bestP.bestSet.reps}, ${dateShort(bestP.date)}${bwAt ? ` · ${(bestP.best / bwAt.trend).toFixed(2)}× bodyweight` : ''}`]);
  }
  const heavy = s.reduce((a, p) => ((assisted ? p.top.kg < a.top.kg : p.top.kg > a.top.kg) ? p : a), s[0]);
  const reps = s.reduce((a, p) => (p.maxReps > a.maxReps ? p : a), s[0]);
  if (weighted) rows.push([assisted ? 'Least assistance' : 'Heaviest set', `${wfmt(heavy.top.kg)} × ${heavy.top.reps}`, dateShort(heavy.date)]);
  else rows.push(['Most reps in a set', `${reps.maxReps} reps`, dateShort(reps.date)]);
  rows.push(['Sessions', String(s.length), `last ${dateShort(s[s.length - 1].date)}`]);
  box.innerHTML = `<div class="field" style="margin-bottom:10px"><label for="lift-pick" class="visually-hidden">Exercise</label><select id="lift-pick">${list.map(([k, c]) => `<option value="${esc(k)}" ${k === pick ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <dl class="stats">${rows.map(([k, v, sub]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ''}</dd></div>`).join('')}</dl>`;
  $('lift-ranges').innerHTML = RANGES.map(([l, d]) => `<button type="button" data-range="${d}" aria-pressed="${d === range}">${l}</button>`).join('');
  $('lift-charts').innerHTML = `${weighted ? `<div class="chart-label">${assisted ? 'Assistance<span>least each session, less is stronger</span>' : 'Weight<span>heaviest set each session</span>'}</div><div class="chart" id="lc-w"></div>` : ''}
    <div class="chart-label">Reps<span>${weighted ? 'reps in that set' : 'most reps in a set'}</span></div><div class="chart" id="lc-r"></div>
    <div class="chart-label">Bodyweight<span>trend from your weigh-ins</span></div><div class="chart" id="lc-bw"></div>`;
  charts = { weighted, assisted, series: s, bw, views: {}, sessions: [] };
  drawCharts();
}

function drawCharts() {
  if (!charts || $('lift-tools').hidden || $('lift-charts').closest('[hidden]')) return;
  const { toU, unit } = ctx, s = charts.series, end = Math.max(dayNum(ctx.today()), s.at(-1)?.day ?? 0);
  const start = range ? end - range : Math.min(s[0].day, charts.bw[0]?.day ?? s[0].day, end - 14);
  // A record is a new heaviest top set, or on an assisted lift a new least help.
  let record = charts.assisted ? Infinity : 0;
  const pts = s.map(p => { const hl = charts.assisted ? p.top.kg < record : p.top.kg > record; if (hl) record = p.top.kg; return { ...p, hl }; });
  charts.sessions = pts.filter(p => p.day >= start);
  const v = charts.views;
  if (charts.weighted) {
    v['lc-w'] = timeChart($('lc-w'), { start, end, height: 150, minSpread: unit() === 'lb' ? 20 : 10, label: charts.assisted ? 'Least assistance per session' : 'Top-set weight per session',
      empty: 'No sessions in this range.', series: [{ type: 'line', markers: true, pts: charts.sessions.filter(p => charts.assisted || p.top.kg > 0).map(p => ({ day: p.day, v: toU(p.top.kg), hl: p.hl })) }] });
  }
  v['lc-r'] = timeChart($('lc-r'), { start, end, height: 120, zero: true, minSpread: 4, decimals: 0, label: 'Reps per session',
    empty: 'No sessions in this range.', series: [{ type: 'bars', pts: charts.sessions.map(p => ({ day: p.day, v: charts.weighted ? p.top.reps : p.maxReps })) }] });
  const bwPts = charts.bw.filter(p => p.day >= start);
  v['lc-bw'] = timeChart($('lc-bw'), { start, end, height: 120, minSpread: unit() === 'lb' ? 4 : 2, label: 'Bodyweight trend',
    empty: 'Log weigh-ins in the Weight tab to compare your bodyweight here.',
    series: [{ type: 'dots', pts: bwPts.map(p => ({ day: p.day, v: toU(p.kg) })) }, { type: 'line', pts: bwPts.map(p => ({ day: p.day, v: toU(p.trend) })) }] });
  drawHover(null);
}

function drawHover(p) {
  if (!charts) return;
  const { toU, wfmt } = ctx, v = charts.views, bwP = p ? nearest(charts.bw, p.day) : null;
  if (charts.weighted) hoverAt($('lc-w'), v['lc-w'], p?.day ?? null, p && (charts.assisted || p.top.kg > 0) ? toU(p.top.kg) : null);
  hoverAt($('lc-r'), v['lc-r'], p?.day ?? null, p ? (charts.weighted ? p.top.reps : p.maxReps) : null);
  hoverAt($('lc-bw'), v['lc-bw'], bwP && p ? bwP.day : null, bwP && p ? toU(bwP.trend) : null);
  const q = p || charts.sessions.at(-1);
  if (!q) { $('lift-readout').textContent = ''; return; }
  const b = nearest(charts.bw, q.day);
  const set = charts.weighted ? `${wfmt(q.top.kg)} × ${q.top.reps}${charts.assisted ? ' (assistance)' : ''}` : `${q.maxReps} reps`;
  $('lift-readout').textContent = `${p ? '' : 'Latest · '}${dateShort(q.date)}: ${set}${q.best ? `, est. 1RM ${wfmt(q.best)}` : ''}${b ? ` · bodyweight ${wfmt(b.trend)}` : ''}${q.hl ? ' · record' : ''}`;
}
