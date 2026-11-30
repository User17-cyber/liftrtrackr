// Training split: named workout days (Push, Pull, Legs…) with their planned exercises, sets and rep
// ranges, and which day falls on each weekday. Saved as one `plan` document per person:
// {template, days: [{id, name, exercises: [{name, sets, reps}]}], week: [day id or null, Monday first]}.
// Exercises keep the order set here (drag them to reorder), which is the order a session started
// from the plan lists them.
import { sortable } from './drag-sort.js';
import { isYouth } from './metabolism.js';
import { experienceText } from './experience.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const ICON_GRIP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const keyOf = name => String(name || '').trim().toLowerCase();

const T = (name, sets, reps) => ({ name, sets, reps });
const day = (id, name, exercises) => ({ id, name, exercises });
export const TEMPLATES = [
  { id: 'ppl', name: 'Push / Pull / Legs', blurb: '6 days a week, each muscle twice', week: ['push', 'pull', 'legs', 'push', 'pull', 'legs', null], days: [
    day('push', 'Push', [T('Bench press', 3, '5–8'), T('Overhead press', 3, '6–10'), T('Incline dumbbell press', 3, '8–12'), T('Lateral raise', 3, '12–15'), T('Triceps pushdown', 3, '10–15')]),
    day('pull', 'Pull', [T('Deadlift', 2, '3–5'), T('Pull-up', 3, '6–10'), T('Barbell row', 3, '6–10'), T('Face pull', 3, '12–15'), T('Biceps curl', 3, '8–12')]),
    day('legs', 'Legs', [T('Back squat', 3, '5–8'), T('Romanian deadlift', 3, '8–10'), T('Leg press', 3, '10–12'), T('Leg curl', 3, '10–15'), T('Calf raise', 4, '10–15')]),
  ] },
  { id: 'ul', name: 'Upper / Lower', blurb: '4 days a week', week: ['upper', 'lower', null, 'upper', 'lower', null, null], days: [
    day('upper', 'Upper', [T('Bench press', 3, '5–8'), T('Barbell row', 3, '6–10'), T('Overhead press', 3, '6–10'), T('Lat pulldown', 3, '8–12'), T('Biceps curl', 2, '10–12'), T('Triceps pushdown', 2, '10–12')]),
    day('lower', 'Lower', [T('Back squat', 3, '5–8'), T('Romanian deadlift', 3, '8–10'), T('Bulgarian split squat', 3, '8–12'), T('Leg curl', 3, '10–12'), T('Calf raise', 3, '10–15')]),
  ] },
  { id: 'full', name: 'Full body', blurb: '3 days a week', week: ['full-a', null, 'full-b', null, 'full-a', null, null], days: [
    day('full-a', 'Full body A', [T('Back squat', 3, '5'), T('Bench press', 3, '5'), T('Barbell row', 3, '6–10'), T('Biceps curl', 2, '10–12')]),
    day('full-b', 'Full body B', [T('Deadlift', 2, '5'), T('Overhead press', 3, '6–8'), T('Pull-up', 3, '6–10'), T('Leg press', 3, '10–12')]),
  ] },
  { id: 'bro', name: 'Body-part split', blurb: '5 days a week, one area a day', week: ['chest', 'back', 'shoulders', 'legs', 'arms', null, null], days: [
    day('chest', 'Chest', [T('Bench press', 4, '6–10'), T('Incline dumbbell press', 3, '8–12'), T('Dip', 3, '8–12'), T('Cable fly', 3, '12–15')]),
    day('back', 'Back', [T('Deadlift', 2, '3–5'), T('Pull-up', 3, '6–10'), T('Barbell row', 3, '8–10'), T('Seated cable row', 3, '10–12')]),
    day('shoulders', 'Shoulders', [T('Overhead press', 4, '6–10'), T('Lateral raise', 4, '12–15'), T('Face pull', 3, '12–15')]),
    day('legs', 'Legs', [T('Back squat', 4, '5–8'), T('Romanian deadlift', 3, '8–10'), T('Leg press', 3, '10–12'), T('Leg curl', 3, '10–15'), T('Calf raise', 4, '10–15')]),
    day('arms', 'Arms', [T('Biceps curl', 3, '8–12'), T('Triceps pushdown', 3, '10–15'), T('Hammer curl', 3, '10–12'), T('Overhead triceps extension', 3, '10–12')]),
  ] },
];

/* ---------- data ---------- */

// Untrusted input (the store, a backup) becomes a well-formed plan, or null.
export function normalizePlan(raw) {
  if (!raw || !Array.isArray(raw.days)) return null;
  const days = raw.days.slice(0, 7).map((d, i) => ({
    id: String(d?.id || `day-${i + 1}`).slice(0, 24),
    name: String(d?.name || `Day ${i + 1}`).trim().slice(0, 30) || `Day ${i + 1}`,
    exercises: (Array.isArray(d?.exercises) ? d.exercises : []).slice(0, 15).map(x => ({
      name: String(x?.name || '').trim().slice(0, 60),
      sets: Math.min(10, Math.max(1, Math.round(Number(x?.sets) || 3))),
      reps: String(x?.reps ?? '8–12').trim().slice(0, 12),
      // Suggested starting weight, kg (0 = none).
      kg: Number(x?.kg) > 0 && Number(x.kg) <= 500 ? Math.round(Number(x.kg) * 10) / 10 : 0,
    })),
  }));
  const ids = new Set(days.map(d => d.id));
  const week = Array.from({ length: 7 }, (_, i) => (ids.has(raw.week?.[i]) ? raw.week[i] : null));
  const template = String(raw.template || 'custom').slice(0, 12);
  const name = String(raw.name || TEMPLATES.find(t => t.id === template)?.name || (template === 'ai' ? 'Claude’s split' : 'My split')).trim().slice(0, 40) || 'My split';
  return { template, name, days, week };
}

const weekdayOf = iso => { const [y, m, d] = iso.split('-').map(Number); return (new Date(y, m - 1, d).getDay() + 6) % 7; };
export const dayById = (plan, id) => plan?.days.find(d => d.id === id) || null;
export const plannedFor = (plan, iso) => dayById(plan, plan?.week[weekdayOf(iso)]);

// Which split day a logged session was: as recorded when it was started from the plan, else the day
// it shares the most exercises with (the weekday's planned day wins ties).
export function sessionDay(plan, session) {
  if (!plan || !session?.exercises?.length) return null;
  if (session.day?.id) return dayById(plan, session.day.id) || { id: session.day.id, name: session.day.name || 'Workout', exercises: [] };
  const done = new Set(session.exercises.filter(x => x.sets.length).map(x => keyOf(x.name)));
  const planned = plannedFor(plan, session.date);
  let best = null, bestN = 0;
  for (const d of plan.days) {
    const n = d.exercises.filter(x => done.has(keyOf(x.name))).length + (d === planned ? 0.5 : 0);
    if (n > bestN) { best = d; bestN = n; }
  }
  return bestN >= 1 ? best : null;
}

/* ---------- editor card ---------- */

let ctx, editing = false, draft = null, saveTimer = null;
const plan = () => normalizePlan(ctx.store()?.plan);
// Other saved splits ride along in the plan document as `saved`; the top-level plan is the active one.
let picking = false;
const savedList = () => (Array.isArray(ctx.store()?.plan?.saved) ? ctx.store().plan.saved : []).map(normalizePlan).filter(Boolean).slice(0, 12);
const writePlan = (active, saved) => ctx.store().savePlan(active ? { ...active, saved } : saved.length ? { ...saved[0], saved: saved.slice(1) } : null);
// A new split becomes active and the current one moves to the saved list.
async function makeActive(p) {
  const cur = plan();
  picking = false;
  try { await writePlan(p, cur ? [cur, ...savedList()].slice(0, 12) : savedList()); } catch (e) { ctx.toast(ctx.saveError(e)); }
}
const pickerHtml = () => `<p class="fine" style="margin-bottom:10px">Pick a split to plan which workout falls on each day. You can change every exercise, set and day afterwards.</p>
  <div class="tpl-list">${TEMPLATES.map(t => `<button type="button" class="tpl" data-tpl="${t.id}"><b>${esc(t.name)}</b><span>${esc(t.blurb)}</span></button>`).join('')}
  <button type="button" class="tpl" data-tpl="custom"><b>Build my own</b><span>Start with one empty day</span></button></div>
  ${askHtml()}`;

export function initSplit(c) {
  ctx = c;
  const el = $('split-body');
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  sortable(el, { item: '.sd-ex', handle: '.sd-grip', onMove: moveExercise });
  return { render, flush };
}

// A dragged exercise lands at its new place in that day's list.
function moveExercise(itemEl, from, to) {
  const di = itemEl.closest('.split-ed-day')?.dataset.d, d = draft?.days[Number(di)];
  if (!d) return null;
  const [x] = d.exercises.splice(from, 1);
  d.exercises.splice(to, 0, x);
  $('split-body').innerHTML = editorHtml();
  scheduleSave();
  return $('split-body').querySelector(`.split-ed-day[data-d="${di}"] .sd-ex[data-x="${to}"]`);
}

export function render() {
  const el = $('split-body');
  if (!ctx.store()) { el.innerHTML = '<p class="fine">Opening your training log…</p>'; return; }
  if (editing) { $('split').open = true; if (!el.contains(document.activeElement)) el.innerHTML = editorHtml(); return; }
  const p = plan();
  // The card starts folded; with no split yet it opens so choosing one is easy to find.
  if (!p) $('split').open = true;
  $('split-edit').hidden = !p;
  if (!p) { el.innerHTML = pickerHtml(); return; }
  if (picking) { el.innerHTML = `<div class="day-bar"><b>New split</b><button type="button" class="link-btn" data-act="cancel-new">Cancel</button></div>${pickerHtml()}`; return; }
  const today = ctx.today(), wd = weekdayOf(today), saved = savedList();
  el.innerHTML = `<div class="day-bar"><div class="day-chips" role="group" aria-label="Your splits">
      <button type="button" class="day-chip" aria-pressed="true">${esc(p.name)}</button>
      ${saved.map((s, i) => `<button type="button" class="day-chip" aria-pressed="false" data-act="switch" data-i="${i}">${esc(s.name)}</button>`).join('')}
    </div><button type="button" class="btn btn-tinted btn-sm" data-act="new">+ New split</button></div>
    <div class="split-week" role="list">${p.week.map((id, i) => {
      const d = dayById(p, id);
      return `<div class="split-wd${i === wd ? ' today' : ''}" role="listitem"><span>${WEEKDAYS[i]}</span><b>${esc(d ? d.name : 'Rest')}</b></div>`;
    }).join('')}</div>
    <div class="split-days">${p.days.map(d => `<details class="disclose split-day"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>${esc(d.name)} <span class="muted">· ${d.exercises.length} exercise${d.exercises.length === 1 ? '' : 's'}</span></summary>
      <ul>${d.exercises.map(x => `<li>${esc(x.name)} <span class="muted">${x.sets} × ${esc(x.reps)}${x.kg ? ` · start ${esc(wtxt(x.kg))}` : ''}</span></li>`).join('') || '<li class="muted">No exercises yet</li>'}</ul></details>`).join('')}</div>
    <div class="start-days"><button type="button" class="btn btn-plain btn-sm" data-act="weights"${weighing ? ' disabled' : ''}>${weighing ? 'Claude is picking weights…' : p.days.some(d => d.exercises.some(x => x.kg)) ? 'Redo starting weights' : 'Suggest starting weights'}</button></div>`;
}

/* ---------- ask Claude for a split ---------- */

// Claude Haiku drafts a split from the person's request, grounded in the evidence-based hypertrophy
// and strength literature; the draft opens in the editor, so nothing is saved until they tap Done.
const ASK_PROMPT = `You are an evidence-based strength coach. Design a weekly lifting split for the request below.
Ground every choice in well-established resistance-training science and evidence-based coaches: Jeff Nippard,
Mike Israetel / Renaissance Periodization, Brad Schoenfeld, Eric Helms, Greg Nuckols / Stronger By Science, Menno Henselmans.
Follow their consensus: train each muscle about twice a week; roughly 10–20 hard sets per muscle per week (fewer for beginners);
compound lifts first in lower rep ranges (5–8), isolation later (8–15+); include exercises that load muscles at long lengths
(e.g. Romanian deadlift, incline curl, overhead triceps extension, deep squats); balance push and pull; 1–3 reps in reserve.
The 2026 ACSM position stand (Currier et al., overview of 137 systematic reviews) agrees: strength improves most with heavy loads
(about 80% of 1RM or more, i.e. 8 reps or fewer) for 2–3 sets, done at the start of a session, full range of motion, 2+ days a week;
hypertrophy improves with 10+ sets per muscle a week; training to failure adds nothing for strength or size.
Give every exercise a rep range (e.g. "6–10"), not a single number, so the app can apply double progression.
Respect the requested days per week, equipment, experience and focus. Use common exercise names.
Reply with JSON only, no prose, in exactly this shape:
{"days":[{"id":"short-id","name":"Day name","exercises":[{"name":"Exercise","sets":3,"reps":"6–10"}]}],
 "week":[7 entries Monday first, each a day id or null for rest],
 "rationale":"2–3 sentences citing the principles and sources used"}
At most 7 days and 8 exercises per day.

Request: `;

let asking = null, weighing = false;
const wtxt = kg => (ctx.units() === 'us' ? `${Math.round(kg * 2.20462 / 5) * 5} lb` : `${Math.round(kg / 2.5) * 2.5} kg`);

// The body details from Settings that starting weights scale with, as text for the prompt, or null.
function bodyText() {
  const p = ctx.store()?.profile;
  if (!(p?.weightKg > 0)) return null;
  const lean = p.bodyFat > 0 ? `, body fat ${p.bodyFat}% (lean mass ${Math.round(p.weightKg * (1 - p.bodyFat / 100))} kg)` : '';
  const exp = experienceText(p, ctx.today());
  return `bodyweight ${Math.round(p.weightKg)} kg${lean}${p.sex ? `, ${p.sex}` : ''}${p.age ? `, age ${p.age}` : ''}${exp ? `, lifting for ${exp}` : ''}`;
}
const WEIGHT_RULES = `Starting weights: give each exercise "kg", a conservative working weight in kilograms for the first session,
scaled to the lifter's lean mass and bodyweight using strength standards for their lifting experience, beginner-to-novice when it isn't given (e.g. Symmetric Strength,
Strength Level, Rippetoe & Kilgore). Pick a load they can lift for the top of the rep range with 2–3 reps in reserve.
For dumbbells give the weight of one dumbbell; for bodyweight exercises (pull-up, dip, push-up) use 0; for assisted
exercises (assisted pull-up, assisted dip) give the assistance to set, since there less weight is harder. Round to 2.5 kg.`;

// Under 19: American Academy of Pediatrics clinical report (Stricker, Faigenbaum & McCambridge,
// Pediatrics 2020) and the international youth resistance training consensus (Lloyd et al., BJSM 2014).
const YOUTH_RULES = `The lifter is under 19 and may still be growing. Follow the American Academy of Pediatrics (2020) and the
international consensus on youth resistance training (Lloyd et al. 2014): technique first, under qualified supervision where
possible; mostly 2–4 sets of 6–12 reps at up to about 80% of 1RM, multi-joint lifts first; heavier sets under 6 reps only
for compound lifts the lifter already performs with solid technique; raise loads 5–10% at a time. Well-supervised training
is safe for growth plates, so do not avoid compound or free-weight lifts. Pick starting weights at the light end.`;
const youthRules = () => (isYouth(ctx.store()?.profile?.age) ? `\n${YOUTH_RULES}` : '');

// Fills in starting weights for every exercise of the active split, keeping everything else.
async function suggestWeights() {
  const body = bodyText(), p = plan();
  if (!body) { ctx.toast('Add your weight in Settings → Your details first.'); return; }
  const sample = await Promise.resolve(window.claude?.use?.('sample')).catch(() => null);
  if (!sample) { ctx.toast('Asking Claude isn’t available here.'); return; }
  weighing = true; render();
  const names = [...new Set(p.days.flatMap(d => d.exercises.map(x => `${x.name} (${x.reps} reps)`)))];
  try {
    const out = await sample.json(`You are an evidence-based strength coach. Lifter: ${body}. ${WEIGHT_RULES}${youthRules()}
Exercises:\n${names.join('\n')}\nReply with JSON only: {"Exercise name exactly as given, without the reps": kg number}`, { model: 'claude-haiku-5-5', modelTier: 'quick' });
    const kgOf = n => { const k = Object.keys(out || {}).find(k => keyOf(k) === keyOf(n)); return k ? Number(out[k]) : 0; };
    p.days.forEach(d => d.exercises.forEach(x => { x.kg = kgOf(x.name); }));
    await writePlan(normalizePlan(p), savedList());
    ctx.toast('Starting weights added. They show as hints when you log.');
  } catch (e) { ctx.toast(e?.code === 'rate_limited' ? 'Too many requests. Try again in a minute.' : 'Claude couldn’t pick weights. Try again.'); }
  weighing = false; render(); ctx.onPlanChange?.();
}
const askHtml = () => `<details class="disclose" id="split-ask"${asking ? ' open' : ''}><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>Ask Claude for a split</summary>
  <div class="settings-form">
    <p class="fine">Claude Haiku drafts a split with exercises from evidence-based training research (Jeff Nippard, Schoenfeld, Israetel, Helms). You can edit it before saving.</p>
    <div class="field"><label for="split-ask-in">What do you want?</label><textarea id="split-ask-in" rows="3" maxlength="400" placeholder="4 days a week, intermediate, full gym, focus on chest and arms">${esc(asking?.q || '')}</textarea></div>
    <label class="switch-row" for="split-ask-kg"><span><b>Suggest starting weights</b><span class="hint">From your weight and body fat in Settings</span></span><input type="checkbox" id="split-ask-kg" role="switch"${asking?.kg ? ' checked' : ''}></label>
    <button type="button" class="btn btn-tinted btn-sm" data-act="ask"${asking?.busy ? ' disabled' : ''}>${asking?.busy ? 'Claude is writing your split…' : 'Generate split'}</button>
    ${asking?.err ? `<p class="form-error" role="alert">${esc(asking.err)}</p>` : ''}
  </div></details>`;

async function askClaude() {
  const q = $('split-ask-in')?.value.trim();
  if (!q) { $('split-ask-in')?.focus(); return; }
  const kg = !!$('split-ask-kg')?.checked, body = kg ? bodyText() : null;
  if (kg && !body) { ctx.toast('Add your weight in Settings → Your details first.'); return; }
  asking = { q, kg, busy: true };
  render();
  const sample = await Promise.resolve(window.claude?.use?.('sample')).catch(() => null);
  if (!sample) { asking = { q, err: 'Asking Claude isn’t available here.' }; render(); return; }
  try {
    const raw = await sample.json(ASK_PROMPT + q + (body ? `\n\nLifter: ${body}.\n${WEIGHT_RULES} Add "kg" to every exercise object.` : '') + youthRules(), { model: 'claude-haiku-5-5', modelTier: 'quick' });
    const p = normalizePlan({ ...raw, template: 'ai' });
    if (!p?.days.length) throw new Error('empty');
    asking = null;
    await makeActive(p);
    draft = structuredClone(p);
    editing = true;
    $('split-edit').hidden = true;
    $('split-body').innerHTML = (raw.rationale ? `<p class="fine" style="margin-bottom:12px">${esc(String(raw.rationale).slice(0, 600))}</p>` : '') + editorHtml();
    ctx.toast('Draft ready. Review it, then tap Done to save.');
  } catch (e) {
    asking = { q, err: e?.code === 'rate_limited' ? 'Too many requests. Try again in a minute.' : 'Claude couldn’t make a split. Try rewording.' };
    render();
  }
}

function editorHtml() {
  const p = draft;
  const opts = sel => `<option value="">Rest</option>${p.days.map(d => `<option value="${esc(d.id)}" ${d.id === sel ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}`;
  return `<div class="split-edit">
    <div class="field"><label for="sp-name">Split name</label><input type="text" id="sp-name" class="sp-name" value="${esc(p.name)}" maxlength="40"></div>
    <fieldset class="split-assign"><legend>Each weekday</legend>
      ${p.week.map((id, i) => `<label class="split-wd-row"><span>${WEEKDAYS[i]}</span><select data-wd="${i}" aria-label="${WEEKDAYS[i]}">${opts(id)}</select></label>`).join('')}
    </fieldset>
    ${p.days.map((d, di) => `<section class="split-ed-day" data-d="${di}">
      <div class="split-ed-head"><input type="text" class="sd-name" value="${esc(d.name)}" maxlength="30" aria-label="Workout day name"><button type="button" class="link-btn danger" data-act="rm-day">Remove day</button></div>
      ${d.exercises.map((x, xi) => `<div class="sd-ex" data-x="${xi}">
        <button type="button" class="sd-grip" aria-label="Reorder ${esc(x.name || 'exercise')}: drag, or use the up and down arrow keys">${ICON_GRIP}</button>
        <input type="text" class="sd-x-name" list="lift-names" value="${esc(x.name)}" maxlength="60" placeholder="Exercise" aria-label="Exercise">
        <input type="number" class="sd-x-sets" inputmode="numeric" min="1" max="10" value="${x.sets}" aria-label="Sets"><span class="u">×</span>
        <input type="text" class="sd-x-reps" value="${esc(x.reps)}" maxlength="12" inputmode="text" aria-label="Rep range, such as 8–12">
        <button type="button" class="remove-btn" data-act="rm-ex" aria-label="Remove ${esc(x.name || 'exercise')}">${ICON_X}</button>
      </div>`).join('')}
      <button type="button" class="btn btn-plain btn-sm" data-act="add-ex">+ Exercise</button>
    </section>`).join('')}
    <div class="backup-actions">
      ${p.days.length < 7 ? '<button type="button" class="btn btn-tinted btn-sm" data-act="add-day">+ Add a day</button>' : ''}
      <button type="button" class="btn btn-primary btn-sm" data-act="done">Done</button>
      <button type="button" class="link-btn danger" data-act="delete-plan">Delete split</button>
    </div>
  </div>`;
}

function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 600); }

export async function flush() {
  clearTimeout(saveTimer);
  if (!draft || !ctx.store()) return;
  const doc = normalizePlan({ ...draft, days: draft.days.map(d => ({ ...d, exercises: d.exercises.filter(x => x.name.trim()) })) });
  try { await writePlan(doc, savedList()); } catch (e) { ctx.toast(ctx.saveError(e)); }
}

export function startEditing() {
  draft = structuredClone(plan() || { template: 'custom', days: [day('day-1', 'Day 1', [])], week: Array(7).fill(null) });
  editing = true;
  $('split-edit').hidden = true;
  $('split-body').innerHTML = editorHtml();
}

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tpl) {
    const t = TEMPLATES.find(x => x.id === b.dataset.tpl);
    await makeActive(normalizePlan(t ? structuredClone({ template: t.id, days: t.days, week: t.week }) : { template: 'custom', days: [day('day-1', 'Day 1', [])], week: Array(7).fill(null) }));
    if (!t) startEditing(); else { ctx.toast(`${t.name} planned. Tap Edit split to change it.`); render(); ctx.onPlanChange?.(); }
    return;
  }
  if (b.dataset.act === 'ask') { askClaude(); return; }
  if (b.dataset.act === 'weights') { suggestWeights(); return; }
  if (b.dataset.act === 'new') { picking = true; render(); return; }
  if (b.dataset.act === 'cancel-new') { picking = false; render(); return; }
  if (b.dataset.act === 'switch') {
    const saved = savedList(), i = Number(b.dataset.i), next = saved[i];
    if (!next) return;
    saved.splice(i, 1, plan());
    try { await writePlan(next, saved); } catch (err) { ctx.toast(ctx.saveError(err)); }
    render(); ctx.onPlanChange?.(); return;
  }
  const act = b.dataset.act, dEl = b.closest('.split-ed-day'), d = dEl ? draft.days[Number(dEl.dataset.d)] : null;
  if (act === 'done') { await flush(); editing = false; draft = null; render(); ctx.onPlanChange?.(); return; }
  if (act === 'delete-plan') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to delete'; return; }
    try { await writePlan(null, savedList()); } catch (err) { ctx.toast(ctx.saveError(err)); }
    editing = false; draft = null; render(); ctx.onPlanChange?.(); return;
  }
  if (act === 'add-day') {
    const n = draft.days.length + 1;
    draft.days.push(day(`day-${Date.now().toString(36)}`, `Day ${n}`, []));
  } else if (act === 'rm-day') {
    draft.week = draft.week.map(id => (id === d.id ? null : id));
    draft.days.splice(Number(dEl.dataset.d), 1);
  } else if (act === 'add-ex') d.exercises.push(T('', 3, '8–12'));
  else if (act === 'rm-ex') d.exercises.splice(Number(b.closest('.sd-ex').dataset.x), 1);
  else return;
  $('split-body').innerHTML = editorHtml();
  if (act === 'add-ex') $('split-body').querySelector(`.split-ed-day[data-d="${dEl.dataset.d}"] .sd-ex:last-of-type .sd-x-name`)?.focus({ preventScroll: true });
  scheduleSave();
}

function onInput(e) {
  if (!editing || !draft) return;
  const t = e.target, dEl = t.closest('.split-ed-day'), d = dEl ? draft.days[Number(dEl.dataset.d)] : null;
  const x = t.closest('.sd-ex') ? d.exercises[Number(t.closest('.sd-ex').dataset.x)] : null;
  if (t.dataset.wd != null) draft.week[Number(t.dataset.wd)] = t.value || null;
  else if (t.classList.contains('sp-name')) draft.name = t.value;
  else if (t.classList.contains('sd-name')) {
    d.name = t.value;
    // Keep the weekday choices' names current without redrawing the field being typed in.
    $('split-body').querySelectorAll(`option[value="${CSS.escape(d.id)}"]`).forEach(o => { o.textContent = t.value || 'Unnamed day'; });
  } else if (t.classList.contains('sd-x-name')) x.name = t.value;
  else if (t.classList.contains('sd-x-sets')) x.sets = Math.min(10, Math.max(1, Math.round(Number(t.value) || 1)));
  else if (t.classList.contains('sd-x-reps')) x.reps = t.value;
  else return;
  scheduleSave();
}
