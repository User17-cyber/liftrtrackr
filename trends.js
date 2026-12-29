// Progress → Trends: strength, body weight, calories and protein over one shared time range. Averages
// count only days with meals logged, are rounded, and say how many days they cover; today is left out
// because it isn't over. Too little data says so instead of drawing a line through it.
import { LB_PER_KG } from './metabolism.js';
import { timeChart, dayAtPointer, hoverAt, nearest, dayNum, DAY } from './charts.js';
import { bodyweightSeries, weeklyRate } from './weight.js';
import { dayDoc, dayTotals } from './calories.js';
import { macroAims, aimText } from './day-summary.js';
import { targetsFor } from './targets.js';
import { skeleton } from './ui.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const RANGES = [['1M', 30, 'month'], ['3M', 91, '3 months'], ['6M', 182, '6 months'], ['1Y', 365, 'year'], ['All', 0, 'whole log']];
const isoOf = n => new Date(n * DAY).toISOString().slice(0, 10);
const dateText = n => new Date(n * DAY).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC', ...(isoOf(n).slice(0, 4) !== String(new Date().getFullYear()) && { year: 'numeric' }) });
const CARDS = { weight: ['Body weight', 'weight', 'Weigh-ins'], kcal: ['Calories', 'calories', 'Food'], protein: ['Protein', 'calories', 'Food'] };

let ctx, range = 91, views = {};

export function initTrends(c) {
  ctx = c;
  for (const [id, [title, tab, label]] of Object.entries(CARDS)) {
    $(`tr-${id}`).innerHTML = `<div class="card-head"><h2>${title}</h2><button type="button" class="link-btn" data-goto="${tab}">${label}</button></div>
      <div id="tr-${id}-sum" class="tr-sum"></div><div id="tr-${id}-chart" class="chart"></div><p id="tr-${id}-read" class="readout"></p>`;
    const el = $(`tr-${id}-chart`), on = e => { const v = views[id], d = dayAtPointer(el, v?.view, e); hover(id, d == null ? null : nearest(v.pts, d)); };
    el.addEventListener('pointermove', on);
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerleave', () => hover(id, null));
  }
  $('tr-ranges').addEventListener('click', e => { const b = e.target.closest('[data-range]'); if (b) { range = Number(b.dataset.range); render(); $('tr-ranges').querySelector('[aria-pressed="true"]')?.focus(); } });
  let lastW = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== lastW) { lastW = w; draw(); } }).observe($('tr-kcal'));
  return { render };
}

export function render() {
  if (!ctx) return;
  $('tr-ranges').innerHTML = RANGES.map(([l, d, name]) => `<button type="button" data-range="${d}" aria-pressed="${d === range}" aria-label="Last ${name}">${l}</button>`).join('');
  if (!ctx.store()) { for (const id in CARDS) $(`tr-${id}-sum`).innerHTML = skeleton(); return; }
  ctx.renderStrength(range);
  draw();
}

function hover(id, p) {
  const v = views[id];
  if (!v) return;
  hoverAt($(`tr-${id}-chart`), v.view, p?.day ?? null, p?.v ?? null);
  // At rest it names the latest point, so the numbers are readable without a hover or a drag.
  const last = v.view && v.pts.at(-1);
  $(`tr-${id}-read`).textContent = p ? v.read(p) : last ? `Latest · ${v.read(last)}` : '';
}

function draw() {
  if (!ctx?.store() || $('view-progress').hidden) return;
  views = {};
  drawWeight();
  drawFood();
  for (const id in views) hover(id, null);
}

const say = (id, lead, sub) => { $(`tr-${id}-sum`).innerHTML = `<p><b>${esc(lead)}</b></p>${sub ? `<p class="muted">${esc(sub)}</p>` : ''}`; };

function drawWeight() {
  const us = ctx.units() === 'us', u = us ? 'lb' : 'kg', toU = kg => (us ? kg * LB_PER_KG : kg), w = kg => `${fmt(toU(kg), 1)} ${u}`;
  const all = bodyweightSeries(ctx.store()), end = dayNum(ctx.today()), start = range ? end - range : Math.min(all[0]?.day ?? end, end - 14);
  const s = all.filter(p => p.day >= start), first = s[0], last = s.at(-1), days = s.length ? last.day - first.day : 0;
  const goal = ctx.store().weights?.goalKg;
  if (s.length < 2 || days < 7) {
    say('weight', last ? w(last.kg) : 'No weigh-ins in this range', last ? `Last weigh-in ${dateText(last.day)}. A trend needs a week or more of weigh-ins.` : 'Weigh in from Today to start a trend.');
  } else {
    const c = Math.round(toU(last.trend - first.trend) * 10) / 10, rate = weeklyRate(all), r = rate == null ? 0 : Math.round(toU(rate) * 10) / 10;
    say('weight', c === 0 ? `Steady at about ${w(last.trend)}` : `${c < 0 ? 'Down' : 'Up'} ${fmt(Math.abs(c), 1)} ${u} since ${dateText(first.day)}`,
      `Trend ${w(first.trend)} to ${w(last.trend)}, from ${s.length} weigh-ins${r ? `. Lately about ${fmt(Math.abs(r), 1)} ${u} a week ${r < 0 ? 'down' : 'up'}` : ''}.`);
  }
  const pts = s.map(p => ({ day: p.day, v: toU(p.trend), raw: p.kg, trend: p.trend }));
  views.weight = { pts, read: p => `${dateText(p.day)}: trend ${w(p.trend)}, weighed ${w(p.raw)}`,
    view: s.length ? timeChart($('tr-weight-chart'), { start, end, height: 170, unit: u, minSpread: us ? 4 : 2, label: `Body weight in ${u}: dots are weigh-ins, the line is the trend`, ref: goal ? { v: toU(goal), label: `goal ${fmt(toU(goal), 1)}` } : null,
      series: [{ type: 'dots', pts: s.map(p => ({ day: p.day, v: toU(p.kg) })) }, { type: 'line', pts }] }) : null };
  if (!s.length) $('tr-weight-chart').innerHTML = '';
}

// Calories and protein. Up to three months shows days; longer shows each week's daily average.
function drawFood() {
  const store = ctx.store(), end = dayNum(ctx.today()) - 1;
  const logs = Object.keys(store.days || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).map(d => ({ day: dayNum(d), t: dayTotals(dayDoc(store, d)) })).filter(x => x.t.kcal > 0 && x.day <= end).sort((a, b) => a.day - b.day);
  const start = range ? end - range + 1 : Math.min(logs[0]?.day ?? end, end - 13), span = end - start + 1, list = logs.filter(x => x.day >= start), weekly = span > 100;
  const tg = targetsFor(store, ctx.units()), aim = macroAims(store, ctx.units()).protein, avg = k => list.reduce((a, x) => a + x.t[k], 0) / list.length;
  const covers = `On average, over the ${list.length} of ${span} days with meals logged`;
  const ref = { kcal: tg.kcal ? { v: tg.kcal, label: `target ${fmt(tg.kcal)}` } : null, protein: aim.goal != null ? { v: aim.goal, label: `goal ${fmt(aim.goal)}` } : { v: aim.min, label: `from ${fmt(aim.min)}` } };
  for (const [id, unit, round] of [['kcal', 'kcal', 10], ['protein', 'g', 5]]) {
    if (list.length < 3) say(id, 'Not enough logged days yet', `${list.length ? `${list.length} finished day${list.length === 1 ? '' : 's'} logged` : 'No finished days logged'} in this range. An average needs at least 3.`);
    else say(id, `About ${fmt(Math.round(avg(id) / round) * round)} ${unit} a day`, `${covers}. ${id === 'kcal' ? (tg.kcal ? `Target ${fmt(tg.kcal)} kcal.` : '') : `${aim.goal != null ? 'Your' : 'The'} ${aimText(aim).replace('recommended ', 'recommended range is ').replace('goal ', 'goal is ')} a day.`}`);
    const pts = weekly ? weeks(list, id) : list.map(x => ({ day: x.day, v: x.t[id], n: 1 }));
    const view = list.length ? timeChart($(`tr-${id}-chart`), { start: weekly ? start - 3 : start, end, height: 150, zero: true, unit, minSpread: id === 'kcal' ? 500 : 40, decimals: 0, ref: ref[id], barDays: weekly ? 7 : 1,
      label: `${CARDS[id][0]} in ${unit}, ${weekly ? 'daily average each week' : 'per day'}`, series: [{ type: 'bars', pts }] }) : null;
    if (!list.length) $(`tr-${id}-chart`).innerHTML = '';
    views[id] = { pts, view, read: p => `${weekly ? `Week of ${dateText(p.day - 3)}: about ${fmt(Math.round(p.v / round) * round)}` : `${dateText(p.day)}: ${fmt(p.v)}`} ${unit}${weekly ? ` a day, ${p.n} day${p.n === 1 ? '' : 's'} logged` : ''}` };
  }
}

// Each Monday–Sunday week's average per logged day, placed mid-week.
function weeks(list, k) {
  const by = new Map();
  for (const x of list) { const mon = x.day - ((x.day + 3) % 7), w = by.get(mon) || { day: mon + 3, sum: 0, n: 0 }; w.sum += x.t[k]; w.n++; by.set(mon, w); }
  return [...by.values()].map(w => ({ day: w.day, v: w.sum / w.n, n: w.n }));
}
