// One day's calories and macros against what they're measured by. Today and Food show the same block,
// so a number means the same thing in both places.
import { AMDR, macroRanges } from './metabolism.js';
import { targetsFor } from './targets.js';

const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const r10 = n => Math.round(n / 10) * 10;
export const MACROS = [['protein', 'P', 'Protein'], ['carb', 'C', 'Carbs'], ['fat', 'F', 'Fat']];

// What each macro is measured by: {goal} in grams when the person set one, else a recommended {min, max}.
export function macroAims(store, units) {
  const tg = targetsFor(store, units), ranges = macroRanges(tg.kcal || 2000, tg.est?.protein, tg.est?.amdr);
  return Object.fromEntries(MACROS.map(([k]) => [k, tg.macros[k] != null ? { goal: tg.macros[k] } : { min: ranges[k].min, max: ranges[k].max }]));
}
const range = a => `${fmt(a.min)}–${fmt(a.max)} g`;
export const aimText = a => (a.goal != null ? `goal ${fmt(a.goal)} g` : `recommended ${range(a)}`);

function macroHtml([k, key, label], g, a) {
  // The person's goal shows as a mark on the bar; otherwise the recommended range is shaded.
  const scale = a.goal != null ? Math.max(a.goal * 1.15, g * 1.05, 1) : Math.max(a.max * 1.1, g * 1.05), pct = v => `${(v / scale) * 100}%`;
  return `<div class="macro">
    <span class="mname"><span class="mkey" data-k="${key}" aria-hidden="true">${key}</span>${label}</span>
    <span class="mval">${fmt(g)} g</span>
    <div class="mbar" aria-hidden="true">${a.goal != null ? `<div class="goal" style="left:${pct(a.goal)}"></div>` : `<div class="band" style="left:${pct(a.min)};width:${pct(a.max - a.min)};background:var(--${k})"></div>`}
      <div class="fill" style="transform:scaleX(${Math.min(1, g / scale)});background:var(--${k})"></div></div>
    <span class="mrange">${a.goal != null ? aimText(a) : `<span class="visually-hidden">recommended </span>${range(a)}`}</span>
  </div>`;
}

// `t`: {kcal, protein, carb, fat} eaten.
export function daySummary(t, store, units) {
  const tg = targetsFor(store, units), est = tg.est, target = tg.kcal, maint = est ? r10(est.maintenance) : null, aims = macroAims(store, units);
  const R = 56, C = 2 * Math.PI * R, frac = target ? Math.min(1, t.kcal / target) : 0, left = target ? target - t.kcal : null;
  const kv = [['Eaten', fmt(t.kcal)], target && [tg.source === 'estimate' ? 'Target' : 'Your target', fmt(target)], maint && maint !== target && ['Maintenance', `~${fmt(maint)}`]].filter(Boolean);
  return `<div class="ring-row">
      <div class="ring" role="img" aria-label="${fmt(t.kcal)} kcal eaten${target ? ` of a ${fmt(target)} kcal target` : ''}">
        <svg viewBox="0 0 132 132" aria-hidden="true"><circle class="track" cx="66" cy="66" r="${R}"/>${frac > 0 ? `<circle class="prog" cx="66" cy="66" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/>` : ''}</svg>
        <div class="ring-center">${target ? `<b>${fmt(Math.abs(left))}</b><span>${left >= 0 ? 'kcal left' : 'kcal above'}</span>` : `<b>${fmt(t.kcal)}</b><span>kcal eaten</span>`}</div>
      </div>
      <dl class="kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
        ${target ? '' : '<div><dt><button type="button" class="link-btn" data-goto="settings" data-anchor="targets">Set a target</button></dt><dd></dd></div>'}</dl>
    </div>
    <div class="macros">${MACROS.map(m => macroHtml(m, t[m[0]], aims[m[0]])).join('')}</div>`;
}

// Why the macro figures are what they are, for the Food tab's disclosure.
export function macroNotes(t, store, units) {
  const tg = targetsFor(store, units), est = tg.est, aims = macroAims(store, units);
  return MACROS.map(([k, , label]) => {
    const share = t.kcal ? `${Math.round((t[k] * AMDR[k].kcalPerG / t.kcal) * 100)}% of the day’s calories so far` : '';
    const why = aims[k].goal != null ? `Your goal is ${fmt(aims[k].goal)} g`
      : `Recommended ${range(aims[k])}${k === 'protein' && est ? (est.protein ? `, ${est.protein.why}` : `, at least ${fmt(est.proteinRda)} g`) : ''}`;
    return `<li><b>${label}</b> ${why}${share ? `. ${share}` : ''}.</li>`;
  }).join('');
}
