// Week in review, on the Progress tab: for one Monday–Sunday week, average calories and protein,
// carbs and fat a day, and the change in trend weight. Averages are over the days with meals logged,
// so an unlogged day doesn't read as a day of eating nothing. Weight change is the smoothed trend
// (weight.js) at the end of the week minus at the end of the week before; without an earlier
// weigh-in it counts from the first one that week. On Sundays the current week shows; on other
// days, the last full week. The arrows step through earlier weeks.
import { LB_PER_KG } from './metabolism.js';
import { dayDoc, dayTotals } from './calories.js';
import { bodyweightSeries } from './weight.js';
import { dayNum } from './charts.js';
import { skeleton } from './ui.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
const mondayOf = s => addDays(s, -((parseISO(s).getDay() + 6) % 7));
const dateShort = s => parseISO(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

let ctx, back = 0;

export function initWeekly(c) {
  ctx = c;
  $('week-prev').addEventListener('click', () => { back++; render(); });
  $('week-next').addEventListener('click', () => { back = Math.max(0, back - 1); render(); });
  return { render };
}

// The week shown when not browsing: this one on Sunday, else the last full week.
function latestMonday(today) {
  const mon = mondayOf(today);
  return parseISO(today).getDay() === 0 ? mon : addDays(mon, -7);
}

// The trend point on or before `date`, or null.
const trendAt = (series, date) => { const n = dayNum(date); let p = null; for (const x of series) { if (x.day > n) break; p = x; } return p; };

export function weekSummary(store, mon) {
  const sun = addDays(mon, 6);
  let days = 0;
  const sum = { kcal: 0, protein: 0, carb: 0, fat: 0 };
  for (let i = 0; i < 7; i++) {
    const t = dayTotals(dayDoc(store, addDays(mon, i)));
    if (!(t.kcal > 0)) continue;
    days++;
    for (const k in sum) sum[k] += t[k];
  }
  const avg = days ? Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / days])) : null;
  const series = bodyweightSeries(store), inWeek = series.filter(p => p.d >= mon && p.d <= sun);
  let weight = null;
  if (inWeek.length) {
    const end = trendAt(series, sun), before = trendAt(series, addDays(mon, -1));
    const start = before || inWeek[0];
    if (start !== end) weight = { from: start.trend, to: end.trend, change: end.trend - start.trend, since: before ? null : start.d, n: inWeek.length };
    else weight = { from: end.trend, to: end.trend, change: null, since: start.d, n: 1 };
  }
  return { mon, sun, days, avg, weight };
}

export function render() {
  if (!ctx) return;
  const el = $('week-out'), store = ctx.store();
  const latest = latestMonday(ctx.today()), mon = addDays(latest, -7 * back), w = weekSummary(store, mon);
  const current = w.sun >= ctx.today();
  $('week-title').textContent = `${current ? 'This week · ' : ''}${dateShort(w.mon)} – ${dateShort(w.sun)}`;
  $('week-next').disabled = back === 0;
  if (!store) { el.innerHTML = skeleton(); return; }
  if (!w.avg && !w.weight) { el.innerHTML = '<p class="empty">Nothing logged that week.</p>'; return; }
  const us = ctx.units() === 'us', u = us ? 'lb' : 'kg', toU = kg => (us ? kg * LB_PER_KG : kg);
  const rows = [];
  if (w.avg) {
    rows.push(['Calories', `${fmt(Math.round(w.avg.kcal / 10) * 10)} kcal a day`, null]);
    rows.push(['Protein', `${fmt(w.avg.protein)} g a day`, null]);
    rows.push(['Carbs', `${fmt(w.avg.carb)} g a day`, null]);
    rows.push(['Fat', `${fmt(w.avg.fat)} g a day`, null]);
  } else rows.push(['Calories and macros', '—', 'No meals logged that week']);
  if (w.weight?.change != null) {
    const c = Math.round(toU(w.weight.change) * 10) / 10;
    rows.push([c < 0 ? 'Weight lost' : c > 0 ? 'Weight gained' : 'Weight change', `${c === 0 ? '±0' : fmt(Math.abs(c), 1)} ${u}`,
      `Trend ${fmt(toU(w.weight.from), 1)} → ${fmt(toU(w.weight.to), 1)} ${u}${w.weight.since ? `, since your first weigh-in (${dateShort(w.weight.since)})` : ''}`]);
  } else rows.push(['Weight change', '—', w.weight ? 'Needs a second weigh-in to compare' : 'No weigh-ins that week']);
  el.innerHTML = `<dl class="stats">${rows.map(([k, v, s]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${s ? `<small>${esc(s)}</small>` : ''}</dd></div>`).join('')}</dl>
    ${w.avg ? `<p class="fine" style="margin-top:10px">${w.days === 7 ? 'Averaged over all 7 days.' : `Averaged over the ${w.days} of 7 days with meals logged.`}${current && w.days < 7 ? ' The week isn’t over yet.' : ''}</p>` : ''}`;
}
