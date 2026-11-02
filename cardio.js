// Cardio log, on the Lifting tab. Every session lives in one `cardio` document per person:
// {entries: [{id, d, type, min, effort, km?, hr?}]}, with effort 'easy' | 'moderate' | 'hard'.
// Energy uses metabolic equivalents (METs). For walks and runs with a distance, the ACSM metabolic
// equations give oxygen cost from speed (walking VO2 = 3.5 + 0.1 × m/min, running 3.5 + 0.2 × m/min,
// ml/kg/min; ACSM's Guidelines for Exercise Testing and Prescription, 11th ed.). Otherwise METs come
// from the Compendium of Physical Activities (Ainsworth et al., Med Sci Sports Exerc 2011; Herrmann
// et al., J Sport Health Sci 2024) for the chosen effort; where the Compendium lists one value, easy
// and hard scale it by 0.75 and 1.3. Calories shown are net of resting, (MET − 1) × kg × hours, and
// are not added to the calorie target: the activity level in Settings already counts regular exercise.
// The weekly guideline is WHO 2020: 150–300 minutes of moderate or 75–150 of vigorous activity, a
// vigorous minute (6+ METs) counting as two moderate ones.
import { bodyweightSeries } from './weight.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const KM_PER_MI = 1.609344;
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const mondayOf = s => { const d = parseISO(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };

// METs for easy, moderate and hard effort.
export const TYPES = [
  { id: 'walk', label: 'Walk', met: [2.8, 3.5, 5.0], distance: true },
  { id: 'run', label: 'Run', met: [8.3, 9.8, 11.0], distance: true },
  { id: 'cycle', label: 'Cycling', met: [4.8, 6.8, 8.8], distance: true },
  { id: 'row', label: 'Rowing machine', met: [4.8, 7.0, 8.5], distance: true },
  { id: 'elliptical', label: 'Elliptical', met: 5.0 },
  { id: 'stairs', label: 'Stair climber', met: 9.0 },
  { id: 'swim', label: 'Swimming', met: [5.8, 8.3, 9.8], distance: true },
  { id: 'hiit', label: 'Intervals / HIIT', met: 8.0 },
  { id: 'sport', label: 'Sport', met: 6.0 },
  { id: 'other', label: 'Other', met: 4.0 },
];
const EFFORTS = [['easy', 'Easy'], ['moderate', 'Moderate'], ['hard', 'Hard']];
const typeOf = id => TYPES.find(t => t.id === id) || TYPES.at(-1);

export function normalizeCardio(raw) {
  const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const entries = (Array.isArray(raw?.entries) ? raw.entries : [])
    .filter(e => e && ISO_RE.test(e.d) && num(e.min, 1, 1440) != null)
    .map(e => {
      const km = num(e.km, 0.01, 1000), hr = num(e.hr, 40, 230);
      return {
        id: String(e.id || `${e.d}-${e.min}`).slice(0, 40), d: e.d, type: typeOf(e.type).id, min: Math.round(e.min),
        effort: EFFORTS.some(([k]) => k === e.effort) ? e.effort : 'moderate',
        ...(km != null && { km: Math.round(km * 100) / 100 }), ...(hr != null && { hr: Math.round(hr) }),
      };
    })
    .sort((a, b) => a.d.localeCompare(b.d));
  return { entries };
}

export function metOf(e) {
  const t = typeOf(e.type), i = EFFORTS.findIndex(([k]) => k === e.effort);
  const v = e.km ? e.km * 1000 / e.min : 0;
  if (t.id === 'walk' && v >= 40 && v <= 134) return (3.5 + 0.1 * v) / 3.5;
  if (t.id === 'run' && v >= 110 && v <= 400) return (3.5 + 0.2 * v) / 3.5;
  return Array.isArray(t.met) ? t.met[i] : t.met * [0.75, 1, 1.3][i];
}

// Net kcal above resting for one session at body weight `kg`.
export const netKcal = (e, kg) => (kg > 0 ? (metOf(e) - 1) * kg * e.min / 60 : null);

// Moderate-equivalent minutes: vigorous (6+ METs) count double, light (under 3) not at all.
export const modMinutes = e => { const m = metOf(e); return m >= 6 ? 2 * e.min : m >= 3 ? e.min : 0; };

export const cardioEntries = store => normalizeCardio(store?.cardio).entries;
export const cardioLabel = e => typeOf(e.type).label;

export function bodyKg(store) {
  const s = bodyweightSeries(store);
  return s.length ? s.at(-1).trend : store?.profile?.weightKg || null;
}

let ctx, confirmDel = null;

export function initCardio(c) {
  ctx = c;
  $('cd-type').innerHTML = TYPES.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('');
  $('cd-effort').innerHTML = EFFORTS.map(([k, l]) => `<label><input type="radio" name="cd-effort" value="${k}"${k === 'moderate' ? ' checked' : ''}>${l}</label>`).join('');
  $('cd-type').addEventListener('change', syncFields);
  $('cd-form').addEventListener('submit', e => { e.preventDefault(); save(); });
  $('cd-list').addEventListener('click', onListClick);
  syncFields();
  return { render };
}

const us = () => ctx.units() === 'us';

function syncFields() {
  $('cd-dist-field').hidden = !typeOf($('cd-type').value).distance;
  $('cd-dist-unit').textContent = us() ? 'mi' : 'km';
}

export function render() {
  if (!ctx) return;
  syncFields();
  const all = cardioEntries(ctx.store()), date = ctx.date(), kg = bodyKg(ctx.store());
  const day = all.filter(e => e.d === date);
  const list = $('cd-list');
  list.innerHTML = day.length ? `<ul class="cd-list">${day.map(e => {
    if (confirmDel === e.id) return `<li class="confirming" data-id="${esc(e.id)}"><span>Delete this ${esc(cardioLabel(e).toLowerCase())}?</span><span class="wl-confirm"><button type="button" class="link-btn danger" data-act="del-yes">Delete</button><button type="button" class="link-btn" data-act="del-no">Keep</button></span></li>`;
    const dist = e.km ? ` · ${fmt(us() ? e.km / KM_PER_MI : e.km, 2)} ${us() ? 'mi' : 'km'}` : '';
    const kcal = netKcal(e, kg);
    return `<li data-id="${esc(e.id)}"><span class="cd-main"><strong>${esc(cardioLabel(e))}</strong><span class="muted">${e.min} min · ${e.effort}${dist}${e.hr ? ` · ${e.hr} bpm` : ''}</span></span>`
      + `<span class="cd-kcal">${kcal != null ? `~${fmt(kcal)} kcal` : ''}</span>`
      + `<button type="button" class="remove-btn" data-act="del" aria-label="Delete ${esc(cardioLabel(e))}">${ICON_X}</button></li>`;
  }).join('')}</ul>` : '';
  const from = mondayOf(ctx.today()), week = all.filter(e => e.d >= from && e.d <= ctx.today());
  const min = week.reduce((a, e) => a + e.min, 0), mod = week.reduce((a, e) => a + modMinutes(e), 0);
  $('cd-week').textContent = week.length
    ? `This week: ${week.length} session${week.length === 1 ? '' : 's'}, ${min} min. ${mod >= 150 ? `${fmt(mod)} moderate-equivalent minutes, past the WHO's 150 a week.` : `${fmt(mod)} of the WHO's 150 moderate-equivalent minutes a week.`}`
    : 'No cardio yet this week. The WHO suggests 150 minutes of moderate activity a week, or 75 of vigorous.';
}

function say(msg) { const p = $('cd-error'); p.textContent = msg; p.hidden = !msg; }

async function save() {
  const store = ctx.store();
  if (!store) return say('Your log is still loading. Try again in a moment.');
  const min = Number($('cd-min').value), distRaw = $('cd-dist').value.trim(), hrRaw = $('cd-hr').value.trim();
  const t = typeOf($('cd-type').value);
  if (!(min >= 1 && min <= 1440)) return say('Enter how many minutes, from 1 to 1,440.');
  const dist = distRaw ? Number(distRaw) : null, hr = hrRaw ? Number(hrRaw) : null;
  if (t.distance && dist != null && !(dist > 0 && dist <= 600)) return say('Distance should be a positive number, or left blank.');
  if (hr != null && !(hr >= 40 && hr <= 230)) return say('Average heart rate should be 40–230 bpm, or left blank.');
  const effort = document.querySelector('input[name="cd-effort"]:checked')?.value || 'moderate';
  const entry = {
    id: `${ctx.date()}-${Date.now().toString(36)}`, d: ctx.date(), type: t.id, min: Math.round(min), effort,
    ...(t.distance && dist != null && { km: Math.round((us() ? dist * KM_PER_MI : dist) * 100) / 100 }), ...(hr != null && { hr: Math.round(hr) }),
  };
  say('');
  try {
    await store.saveCardio({ entries: [...cardioEntries(store), entry] });
    $('cd-min').value = ''; $('cd-dist').value = ''; $('cd-hr').value = '';
    ctx.toast(`${t.label} saved`);
  } catch (e) { say(ctx.saveError(e)); }
}

async function onListClick(e) {
  const b = e.target.closest('[data-act]'), id = b?.closest('li')?.dataset.id;
  if (!b || !id) return;
  if (b.dataset.act === 'del') { confirmDel = id; render(); $('cd-list').querySelector('[data-act="del-no"]')?.focus(); return; }
  confirmDel = null;
  if (b.dataset.act === 'del-yes') {
    const store = ctx.store();
    try { await store.saveCardio({ entries: cardioEntries(store).filter(x => x.id !== id) }); } catch (err) { ctx.toast(ctx.saveError(err)); }
  }
  render();
}
