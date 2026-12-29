// Progress → Strength: one exercise's records and charts of its top set's weight and reps per session,
// over the range chosen for all of Trends (trends.js). On an assisted lift the weight is help, so the top set is the one with
// the least help, a record is a new low, and there is no estimated 1RM.
import { timeChart, dayAtPointer, hoverAt, nearest, dayNum } from './charts.js';
import { bodyweightSeries } from './weight.js';
import { e1rm } from './lifting.js';
import { isAssisted } from './progression.js';
import { skeleton } from './ui.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyOf = name => String(name || '').trim().toLowerCase();
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateShort = s => dateOf(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dateOf(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

// `c` adds to the app context: sessions(), unit(), toU(kg) and wfmt(kg) from lifting.js.
let ctx, pick = null, range = 91, charts = null;

export function initProgress(c) {
  ctx = c;
  $('lift-progress').addEventListener('change', e => { if (e.target.id === 'lift-pick') { pick = e.target.value; render(); } });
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

export function render(days = range) {
  range = days;
  const { wfmt } = ctx;
  const counts = new Map();
  for (const s of ctx.sessions()) for (const x of s.exercises) if (x.sets.length) {
    const k = keyOf(x.name), c = counts.get(k) || { name: x.name, n: 0, last: '' };
    c.n++; c.last = s.date; c.name = x.name; counts.set(k, c);
  }
  const list = [...counts.entries()].sort((a, b) => b[1].last.localeCompare(a[1].last));
  const box = $('lift-progress');
  if (!ctx.store()) { box.innerHTML = skeleton(); return; }
  if (!list.length) {
    box.innerHTML = '<p class="empty">Log sets on the Workout tab and each exercise’s weight and reps are charted here.</p>';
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
    rows.push(['Best est. 1RM', roughly(bestP.best), `${wfmt(bestP.bestSet.kg)} × ${bestP.bestSet.reps}, ${dateShort(bestP.date)}${bwAt ? ` · ${(bestP.best / bwAt.trend).toFixed(1)}× body weight` : ''}`]);
  }
  const heavy = s.reduce((a, p) => ((assisted ? p.top.kg < a.top.kg : p.top.kg > a.top.kg) ? p : a), s[0]);
  const reps = s.reduce((a, p) => (p.maxReps > a.maxReps ? p : a), s[0]);
  if (weighted) rows.push([assisted ? 'Least assistance' : 'Heaviest set', `${wfmt(heavy.top.kg)} × ${heavy.top.reps}`, dateShort(heavy.date)]);
  else rows.push(['Most reps in a set', `${reps.maxReps} reps`, dateShort(reps.date)]);
  rows.push(['Sessions', String(s.length), `last ${dateShort(s[s.length - 1].date)}`]);
  const [lead, sub] = changeText(s, weighted, assisted), refocus = document.activeElement?.id === 'lift-pick';
  box.innerHTML = `<div class="field lift-pick"><label for="lift-pick" class="visually-hidden">Exercise</label><select id="lift-pick">${list.map(([k, c]) => `<option value="${esc(k)}" ${k === pick ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="tr-sum"><p><b>${esc(lead)}</b></p>${sub ? `<p class="muted">${esc(sub)}</p>` : ''}</div>`;
  if (refocus) $('lift-pick').focus({ preventScroll: true });
  $('lift-best').innerHTML = `<h3>All-time bests</h3><dl class="stats">${rows.map(([k, v, small]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${small ? `<small>${esc(small)}</small>` : ''}</dd></div>`).join('')}</dl>`;
  $('lift-charts').innerHTML = `${weighted ? `<div class="chart-label">${assisted ? 'Assistance<span>least each session, less is stronger</span>' : 'Weight<span>heaviest set each session</span>'}</div><div class="chart" id="lc-w"></div>` : ''}
    <div class="chart-label">Reps<span>${weighted ? 'reps in that set' : 'most reps in a set'}</span></div><div class="chart" id="lc-r"></div>`;
  charts = { weighted, assisted, series: s, bw, views: {}, sessions: [] };
  drawCharts();
}

const rangeStart = (s, end) => (range ? end - range : Math.min(s[0].day, end - 14));

// The change in the top set over the range, from the first session in it to the last: [lead, detail].
function changeText(s, weighted, assisted) {
  const list = s.filter(p => p.day >= rangeStart(s, dayNum(ctx.today()))), a = list[0], b = list.at(-1);
  const set = p => (weighted ? `${ctx.wfmt(p.top.kg)}${assisted ? ' help' : ''} × ${p.top.reps}` : `${p.maxReps} reps`);
  if (!a) return ['No sessions in this range', ''];
  if (list.length < 3) return [`Last top set: ${set(b)}`, `${list.length} session${list.length === 1 ? '' : 's'} in this range. A trend needs at least 3.`];
  const kg = Math.round(ctx.toU(b.top.kg - a.top.kg) * 10) / 10, n = weighted ? b.top.reps - a.top.reps : b.maxReps - a.maxReps;
  const lead = weighted && kg ? `Top set ${kg > 0 ? 'up' : 'down'} ${Math.abs(kg)} ${ctx.unit()}${assisted ? ' of help' : ''}` : n ? `Top set ${n > 0 ? 'up' : 'down'} ${Math.abs(n)} rep${Math.abs(n) === 1 ? '' : 's'}` : 'Top set about the same';
  return [lead, `${set(a)} on ${dateShort(a.date)}, ${set(b)} on ${dateShort(b.date)}, over ${list.length} sessions.`];
}

function drawCharts() {
  if (!charts || $('lift-tools').hidden || $('lift-charts').closest('[hidden]')) return;
  const { toU, unit } = ctx, s = charts.series, end = Math.max(dayNum(ctx.today()), s.at(-1)?.day ?? 0);
  const start = rangeStart(s, end);
  // A record is a new heaviest top set, or on an assisted lift a new least help.
  let record = charts.assisted ? Infinity : 0;
  const pts = s.map(p => { const hl = charts.assisted ? p.top.kg < record : p.top.kg > record; if (hl) record = p.top.kg; return { ...p, hl }; });
  charts.sessions = pts.filter(p => p.day >= start);
  const v = charts.views;
  if (charts.weighted) {
    v['lc-w'] = timeChart($('lc-w'), { start, end, height: 150, unit: unit(), minSpread: unit() === 'lb' ? 20 : 10, label: charts.assisted ? 'Least assistance per session' : 'Top-set weight per session',
      empty: 'No sessions in this range.', series: [{ type: 'line', markers: true, pts: charts.sessions.filter(p => charts.assisted || p.top.kg > 0).map(p => ({ day: p.day, v: toU(p.top.kg), hl: p.hl })) }] });
  }
  v['lc-r'] = timeChart($('lc-r'), { start, end, height: 120, unit: 'reps', zero: true, minSpread: 4, decimals: 0, label: 'Reps per session',
    empty: 'No sessions in this range.', series: [{ type: 'bars', pts: charts.sessions.map(p => ({ day: p.day, v: charts.weighted ? p.top.reps : p.maxReps })) }] });
  drawHover(null);
}

// An estimate, so whole units and a tilde.
const roughly = kg => `~${Math.round(ctx.toU(kg))} ${ctx.unit()}`;

function drawHover(p) {
  if (!charts) return;
  const { toU, wfmt } = ctx, v = charts.views;
  if (charts.weighted) hoverAt($('lc-w'), v['lc-w'], p?.day ?? null, p && (charts.assisted || p.top.kg > 0) ? toU(p.top.kg) : null);
  hoverAt($('lc-r'), v['lc-r'], p?.day ?? null, p ? (charts.weighted ? p.top.reps : p.maxReps) : null);
  const q = p || charts.sessions.at(-1);
  if (!q) { $('lift-readout').textContent = ''; return; }
  const b = nearest(charts.bw, q.day);
  const set = charts.weighted ? `${wfmt(q.top.kg)} × ${q.top.reps}${charts.assisted ? ' (assistance)' : ''}` : `${q.maxReps} reps`;
  $('lift-readout').textContent = `${p ? '' : 'Latest · '}${dateShort(q.date)}: ${set}${q.best ? `, est. 1RM ${roughly(q.best)}` : ''}${b ? ` · body weight ${wfmt(b.trend)}` : ''}${q.hl ? ' · record' : ''}`;
}
