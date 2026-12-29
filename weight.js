// Long-term weight log. Weigh-ins are smoothed with an exponentially weighted moving average
// (10% per day, the method from John Walker's "The Hacker's Diet") so day-to-day water swings
// don't hide real change. Maintenance is measured by energy balance: average logged intake minus
// the weight change × the energy in each kilogram of it, which depends on body fat (Hall, Int J
// Obes 2008: about 6,000–6,500 kcal/kg for lean people, nearer 7,700 with more body fat).
import { LB_PER_KG, weightChangeEnergy } from './metabolism.js';
import { timeChart, dayAtPointer, hoverAt, nearest, dayNum, DAY } from './charts.js';
import { skeleton } from './ui.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const RANGES = [['1M', 30], ['3M', 91], ['6M', 182], ['1Y', 365], ['All', 0]];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoFromDay = n => new Date(n * DAY).toISOString().slice(0, 10);
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateShort = s => dateOf(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dateLong = s => dateOf(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(dateOf(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

let ctx, range = 91, showAll = false, view = null, viewPts = [];

/* ---------- math ---------- */

export function normalizeWeights(raw) {
  const entries = (Array.isArray(raw?.entries) ? raw.entries : [])
    .filter(e => e && ISO_RE.test(e.d) && Number.isFinite(e.kg) && e.kg >= 20 && e.kg <= 400)
    .map(e => ({ d: e.d, kg: Math.round(e.kg * 100) / 100 }))
    .sort((a, b) => a.d.localeCompare(b.d));
  const goalKg = Number.isFinite(raw?.goalKg) && raw.goalKg >= 20 && raw.goalKg <= 400 ? raw.goalKg : null;
  // Tape measurements in cm for the body fat estimate (bodyfat.js), one set per day.
  const cm = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  const tape = (Array.isArray(raw?.tape) ? raw.tape : [])
    .filter(t => t && ISO_RE.test(t.d) && cm(t.waist, 40, 200) && cm(t.neck, 20, 70))
    .map(t => ({ d: t.d, waist: t.waist, neck: t.neck, ...(cm(t.hip, 50, 200) && { hip: t.hip }) }))
    .sort((a, b) => a.d.localeCompare(b.d));
  return { entries, goalKg, tape };
}

export function withTrend(entries) {
  let t = null, prev = null;
  return entries.map(e => {
    const day = dayNum(e.d);
    t = t == null ? e.kg : t + (1 - 0.9 ** Math.max(1, day - prev)) * (e.kg - t);
    prev = day;
    return { ...e, day, trend: t };
  });
}

// Least-squares slope of the raw weigh-ins (kg/day) and its standard error. Unlike the smoothed
// trend it has no lag, so rates and energy balance are not understated.
function fit(pts) {
  const n = pts.length, mx = pts.reduce((a, p) => a + p.day, 0) / n, my = pts.reduce((a, p) => a + p.kg, 0) / n;
  let sxy = 0, sxx = 0, sse = 0;
  for (const p of pts) { sxy += (p.day - mx) * (p.kg - my); sxx += (p.day - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0;
  for (const p of pts) sse += (p.kg - my - b * (p.day - mx)) ** 2;
  return { b, se: n > 2 && sxx ? Math.sqrt(sse / (n - 2) / sxx) : 0, sxx };
}
const lastWindow = series => series.filter(p => p.day >= series[series.length - 1].day - 28);

export function weeklyRate(series) {
  if (series.length < 3) return null;
  const pts = lastWindow(series);
  if (pts.length < 3 || pts[pts.length - 1].day - pts[0].day < 10) return null;
  return fit(pts).b * 7;
}

// Needs 5+ weigh-ins over 21+ days in the last 28, and meals logged on at least 60% of those days.
// The first week of weigh-ins is left out: a new diet first sheds glycogen and water, which hold
// far less energy per kilogram than tissue, so counting it overstates the deficit (Hall, Int J Obes
// 2008). The range allows for weigh-ins scattering about ±0.5 kg with water, however well a few of
// them happen to line up, and for logged intake being about 5% off.
// `fatPct` (body fat %, or null for the 7,700 kcal/kg rule) sets the energy per kilogram of change.
const NOISE_KG = 0.5, INTAKE_ERR = 0.05;
export function measuredMaintenance(series, intakeFor, fatPct = null) {
  if (series.length < 2) return { status: 'weighins' };
  const pts = lastWindow(series).filter(p => p.day >= series[0].day + 7);
  const start = pts[0], end = pts[pts.length - 1], span = pts.length ? end.day - start.day : 0;
  if (pts.length < 5 || span < 21) return { status: 'span', span, count: pts.length };
  let sum = 0, n = 0;
  for (let d = start.day; d < end.day; d++) { const k = intakeFor(isoFromDay(d)); if (k > 0) { sum += k; n++; } }
  if (n < Math.ceil(span * 0.6)) return { status: 'logs', n, span };
  const perKg = weightChangeEnergy(fatPct > 0 ? end.trend * fatPct / 100 : null);
  const { b, se, sxx } = fit(pts), intake = sum / n, kcal = intake - b * perKg;
  const sdW = Math.max(se, NOISE_KG / Math.sqrt(sxx)) * perKg, sdI = INTAKE_ERR * intake;
  const margin = 1.96 * Math.hypot(sdW, sdI);
  return { status: 'ok', kcal, lo: kcal - margin, hi: kcal + margin, n, span, perKg };
}

/* ---------- units ---------- */

const unit = () => (ctx.units() === 'us' ? 'lb' : 'kg');
const toU = kg => (unit() === 'lb' ? kg * LB_PER_KG : kg);
const fromU = v => (unit() === 'lb' ? v / LB_PER_KG : v);
const wfmt = kg => `${fmt(toU(kg), 1)} ${unit()}`;
const dfmt = kg => { const r = Math.round(toU(kg) * 10) / 10; return `${r < 0 ? '−' : r > 0 ? '+' : '±'}${fmt(Math.abs(r), 1)} ${unit()}`; };
const data = () => normalizeWeights(ctx.store()?.weights);
export const bodyweightSeries = store => withTrend(normalizeWeights(store?.weights).entries);

/* ---------- setup ---------- */

export function initWeight(c) {
  ctx = c;
  $('wt-date').value = ctx.today();
  $('wt-date').max = ctx.today();
  $('wt-form').addEventListener('submit', onSave);
  $('wt-goal-form').addEventListener('submit', onGoal);
  $('wt-goal-clear').addEventListener('click', () => saveGoal(null));
  $('wt-ranges').addEventListener('click', e => {
    const b = e.target.closest('[data-range]');
    if (b) { range = Number(b.dataset.range); renderRanges(); renderChart(); renderStats(withTrend(data().entries), data().goalKg); $('wt-ranges').querySelector('[aria-pressed="true"]')?.focus(); }
  });
  $('wt-list').addEventListener('click', onListClick);
  const chart = $('wt-chart');
  const onPointer = e => { const d = dayAtPointer(chart, view, e); const p = d == null ? null : nearest(viewPts, d); drawHover(p); };
  chart.addEventListener('pointermove', onPointer);
  chart.addEventListener('pointerdown', onPointer);
  chart.addEventListener('pointerleave', () => drawHover(null));
  let lastW = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== lastW) { lastW = w; renderChart(); } }).observe(chart);
  const measured = () => measuredMaintenance(withTrend(data().entries), ctx.intakeFor, ctx.bodyFat?.()?.pct ?? null);
  return { render, measured, save: saveWeighIn };
}

export function render() {
  if (!ctx) return;
  const { entries, goalKg } = data();
  const series = withTrend(entries);
  $('wt-unit').textContent = unit();
  $('wt-goal-unit').textContent = unit();
  $('wt-value').placeholder = series.length ? fmt(toU(series.at(-1).kg), 1) : unit() === 'lb' ? '175.0' : '80.0';
  if (document.activeElement !== $('wt-goal')) $('wt-goal').value = goalKg ? String(Math.round(toU(goalKg) * 10) / 10) : '';
  $('wt-goal-clear').hidden = !goalKg;
  renderHero(series);
  renderRanges();
  renderStats(series, goalKg);
  renderChart();
  renderList(series);
}

function renderHero(series) {
  const el = $('wt-hero');
  if (!ctx.store()) { el.innerHTML = skeleton(); return; }
  if (!series.length) {
    el.innerHTML = '<div class="empty"><strong>No weigh-ins yet.</strong>Weigh in at the same time of day for the cleanest trend.</div>';
    return;
  }
  const last = series.at(-1), rate = weeklyRate(series);
  el.innerHTML = `<span class="muted">Trend weight</span>
    <div class="big-figure"><b>${fmt(toU(last.trend), 1)}</b><span class="muted">${unit()}${rate != null ? ` · ${esc(dfmt(rate))} a week` : ''}</span></div>
    <span class="muted">Last weigh-in ${esc(wfmt(last.kg))}, ${esc(dateShort(last.d))}</span>`;
}

function renderRanges() {
  $('wt-ranges').innerHTML = RANGES.map(([l, d]) => `<button type="button" data-range="${d}" aria-pressed="${d === range}">${l}</button>`).join('');
}

/* ---------- insights ---------- */

function needText(m) {
  if (m.status === 'weighins') return 'Needs 5+ weigh-ins over at least three weeks';
  if (m.status === 'span') return `Needs 5+ weigh-ins over 21+ days, after your first week (${m.count} over ${m.span} days so far)`;
  return `Needs meals logged on most days (${m.n} of ${m.span})`;
}

function goalText(trend, goal, rate) {
  const diff = goal - trend;
  if (Math.abs(diff) < 0.25) return [`${wfmt(goal)}`, 'Reached'];
  let sub = `${wfmt(Math.abs(diff))} to go`;
  if (rate && Math.sign(rate) === Math.sign(diff) && Math.abs(rate) > 0.02) {
    const weeks = Math.round(diff / rate);
    if (weeks <= 104) sub += `, about ${weeks} week${weeks === 1 ? '' : 's'} at this rate`;
  }
  return [wfmt(goal), sub];
}

function renderStats(series, goalKg) {
  const el = $('wt-stats');
  if (!ctx.store()) { el.innerHTML = skeleton(); return; }
  if (series.length < 2) { el.innerHTML = '<p class="empty">Your rate of change and measured maintenance appear after a few weigh-ins.</p>'; return; }
  const last = series.at(-1), rate = weeklyRate(series), m = measuredMaintenance(series, ctx.intakeFor, ctx.bodyFat?.()?.pct ?? null);
  const from = series.find(p => p.day >= (range ? last.day - range : series[0].day));
  const rows = [];
  if (from && from !== last) rows.push([`Change since ${dateShort(from.d)}`, dfmt(last.trend - from.trend), null]);
  rows.push(['Rate, last 4 weeks', rate == null ? '—' : `${dfmt(rate)} a week`, rate == null ? 'Needs 3+ weigh-ins over 10+ days' : null]);
  rows.push(['Maintenance from your log', m.status === 'ok' ? `${fmt(Math.round(m.kcal / 10) * 10)} kcal` : '—',
    m.status === 'ok' ? `Likely ${fmt(Math.round(m.lo / 10) * 10)}–${fmt(Math.round(m.hi / 10) * 10)}, from ${m.n} days of meals, counting ${fmt(Math.round(m.perKg / 100) * 100)} kcal per kg of change` : needText(m)]);
  if (goalKg) { const [v, sub] = goalText(last.trend, goalKg, rate); rows.push(['Goal', v, sub]); }
  el.innerHTML = `<dl class="stats">${rows.map(([k, v, s]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${s ? `<small>${esc(s)}</small>` : ''}</dd></div>`).join('')}</dl>`;
}

/* ---------- chart ---------- */

function renderChart() {
  const el = $('wt-chart');
  if (!ctx || !el.isConnected || el.closest('[hidden]')) return;
  const { entries, goalKg } = data();
  const series = withTrend(entries);
  const end = Math.max(dayNum(ctx.today()), series.at(-1)?.day ?? 0);
  const start = range ? end - range : Math.min(series[0]?.day ?? end - 30, end - 14);
  viewPts = series.filter(p => p.day >= start);
  view = timeChart(el, {
    start, end, height: 200, unit: unit(), minSpread: unit() === 'lb' ? 4 : 2, label: 'Body weight over time',
    empty: series.length ? 'No weigh-ins in this range. Choose a longer one.' : 'Your weight chart appears after your first weigh-in.',
    ref: goalKg ? { v: toU(goalKg), label: `goal ${fmt(toU(goalKg), 1)}` } : null,
    series: [
      { type: 'dots', pts: viewPts.map(p => ({ day: p.day, v: toU(p.kg) })) },
      { type: 'line', pts: viewPts.map(p => ({ day: p.day, v: toU(p.trend) })) },
    ],
  });
  drawHover(null);
}

function drawHover(p) {
  hoverAt($('wt-chart'), view, p ? p.day : null, p ? toU(p.kg) : null);
  const q = p || viewPts.at(-1);
  $('wt-readout').textContent = q ? `${p ? '' : 'Latest · '}${dateLong(q.d)}: weighed ${wfmt(q.kg)}, trend ${wfmt(q.trend)}` : '';
}

/* ---------- list ---------- */

function renderList(series) {
  const el = $('wt-list');
  if (!series.length) { el.innerHTML = '<p class="empty">Your weigh-ins will be listed here.</p>'; return; }
  const rows = [...series].reverse();
  const shown = showAll ? rows : rows.slice(0, 7);
  el.innerHTML = `<ul class="wt-list">${shown.map((p, i) => {
    const prev = rows[i + 1];
    return `<li data-d="${p.d}"><span>${esc(dateLong(p.d))}</span><span class="wl-kg">${esc(wfmt(p.kg))}</span><span class="wl-delta">${prev ? esc(dfmt(p.kg - prev.kg)) : ''}</span><button type="button" class="remove-btn" data-act="del" aria-label="Delete the weigh-in from ${esc(dateLong(p.d))}">${ICON_X}</button></li>`;
  }).join('')}</ul>${rows.length > 7 ? `<button type="button" class="link-btn" style="margin-top:12px" data-act="all">${showAll ? 'Show fewer' : `Show all ${rows.length}`}</button>` : ''}`;
}

async function onListClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const d = b.closest('li')?.dataset.d, act = b.dataset.act;
  if (act === 'all') showAll = !showAll;
  if (act === 'del') {
    const cur = data(), gone = cur.entries.find(x => x.d === d);
    try {
      await ctx.store().saveWeights({ ...cur, entries: cur.entries.filter(x => x.d !== d) });
      const synced = await ctx.onWeighIn();
      ctx.toast(synced ? `Weigh-in deleted. Maintenance now uses ${dateShort(synced.d)}’s, ${wfmt(synced.kg)}.` : 'Weigh-in deleted', gone && { label: 'Undo', run: () => putBack(gone) });
    }
    catch (er) { ctx.toast(ctx.saveError(er)); }
  }
  renderList(withTrend(data().entries));
}

const withEntry = (cur, e) => ({ ...cur, entries: cur.entries.filter(x => x.d !== e.d).concat(e).sort((a, b) => a.d.localeCompare(b.d)) });
async function putBack(e) {
  try { await ctx.store().saveWeights(withEntry(data(), e)); await ctx.onWeighIn(); } catch (er) { ctx.toast(ctx.saveError(er)); }
}

/* ---------- saving ---------- */

function formError(id, msg) { $(id).textContent = msg; $(id).hidden = !msg; }

// Saves a weigh-in for a day (replacing one already there). Resolves to a message when the weight is
// out of range, '' when it saved, null when saving failed (and says so itself).
async function saveWeighIn(d, kg) {
  if (!ctx.store()) { ctx.toast(ctx.saveError({ code: 'not_ready' })); return null; }
  if (!(kg >= 25 && kg <= 350)) return unit() === 'lb' ? 'Enter a weight between 55 and 770 lb.' : 'Enter a weight between 25 and 350 kg.';
  try {
    await ctx.store().saveWeights(withEntry(data(), { d, kg: Math.round(kg * 100) / 100 }));
    const synced = await ctx.onWeighIn();
    ctx.toast(synced ? `Saved. Maintenance now uses this weigh-in, ${wfmt(synced.kg)}.` : `Weigh-in saved: ${wfmt(kg)}`);
    return '';
  } catch (er) { ctx.toast(ctx.saveError(er)); return null; }
}

async function onSave(e) {
  e.preventDefault();
  formError('wt-error', '');
  const d = $('wt-date').value;
  if (!ISO_RE.test(d) || d > ctx.today()) return formError('wt-error', 'Choose a date up to today.');
  $('wt-save').disabled = true;
  const bad = await saveWeighIn(d, fromU(Number($('wt-value').value)));
  $('wt-save').disabled = false;
  if (bad) { formError('wt-error', bad); $('wt-value').focus(); }
  if (bad === '') { $('wt-value').value = ''; $('wt-value').blur(); }
}

async function onGoal(e) {
  e.preventDefault();
  const kg = fromU(Number($('wt-goal').value));
  if (!(kg >= 25 && kg <= 350)) return formError('wt-goal-error', unit() === 'lb' ? 'Enter a goal between 55 and 770 lb.' : 'Enter a goal between 25 and 350 kg.');
  formError('wt-goal-error', '');
  await saveGoal(Math.round(kg * 100) / 100);
}

async function saveGoal(goalKg) {
  if (!ctx.store()) return ctx.toast(ctx.saveError({ code: 'not_ready' }));
  try {
    await ctx.store().saveWeights({ ...data(), goalKg });
    $('wt-goal').blur();
    ctx.toast(goalKg ? `Goal set: ${wfmt(goalKg)}` : 'Goal cleared');
  } catch (er) { ctx.toast(ctx.saveError(er)); }
}
