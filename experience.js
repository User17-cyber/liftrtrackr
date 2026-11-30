// Settings → Lifting experience: how long the person has been lifting. It's saved on the profile as
// the date that much time ago (`experience: {since, unit}`), so it counts up on its own. The weight
// suggestions (progression.js) take bigger steps in the first 6 months and smaller ones from 2 years,
// and the coach is told it.
import { levelOf } from './progression.js';

const $ = id => document.getElementById(id);
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAYS = { months: 30.4375, years: 365.25 };
const LEVEL_TEXT = {
  new: 'Under 6 months: bigger weight steps, since strength climbs fastest at first.',
  mid: '6 months to 2 years: the standard weight steps.',
  adv: '2 years or more: smaller weight steps, and a lighter session only after 4 weeks without a new best.',
};
const pad = n => String(n).padStart(2, '0');
let ctx, dirty = false;

// Years spent lifting as of `today`, or null when not set.
export function liftingYears(profile, today) {
  const since = profile?.experience?.since;
  if (!ISO_RE.test(since || '') || !ISO_RE.test(today || '')) return null;
  const y = (Date.parse(`${today}T12:00:00`) - Date.parse(`${since}T12:00:00`)) / 864e5 / DAYS.years;
  return Number.isFinite(y) ? Math.max(0, y) : null;
}

// The time in the unit it was entered in: {n, unit}.
function shown(profile, today) {
  const y = liftingYears(profile, today);
  if (y == null) return null;
  const unit = profile.experience.unit === 'months' ? 'months' : 'years';
  return { n: unit === 'months' ? Math.round(y * 12) : Math.round(y * 10) / 10, unit };
}

// "about 8 months (newer lifter, under 6 months)" for the coach, or null.
export function experienceText(profile, today) {
  const y = liftingYears(profile, today);
  if (y == null) return null;
  const m = Math.round(y * 12), yr = Math.round(y * 10) / 10;
  const time = y < 1 ? `${m} month${m === 1 ? '' : 's'}` : `${yr} year${yr === 1 ? '' : 's'}`;
  const level = { new: 'newer lifter, under 6 months', mid: 'intermediate, 6 months to 2 years', adv: 'advanced, 2+ years' }[levelOf(y)];
  return `about ${time} (${level})`;
}

export function initExperience(c) {
  ctx = c;
  const form = $('exp-form');
  form.addEventListener('input', () => { dirty = true; $('exp-error').hidden = true; hint(); });
  form.addEventListener('change', hint);
  form.addEventListener('submit', onSubmit);
  return { render };
}

// The typed value in years: null when blank, NaN when out of range.
function typed() {
  const v = $('exp-n').value.trim();
  if (v === '') return null;
  const n = Number(v), years = $('exp-u').value === 'months' ? n / 12 : n;
  return n >= 0 && years <= 80 ? years : NaN;
}

function hint() {
  const y = dirty ? typed() : liftingYears(ctx.store()?.profile, ctx.today());
  $('exp-level').textContent = y == null ? 'Not set: the standard weight steps.' : Number.isNaN(y) ? '' : LEVEL_TEXT[levelOf(y)];
}

// Fills the field from the saved profile, unless the person is changing it.
export function render() {
  if (!ctx) return;
  if (!dirty && !$('exp-form').contains(document.activeElement)) {
    const s = shown(ctx.store()?.profile, ctx.today());
    $('exp-n').value = s ? s.n : '';
    $('exp-u').value = s?.unit || 'years';
  }
  hint();
}

async function onSubmit(e) {
  e.preventDefault();
  const store = ctx.store();
  if (!store) return ctx.toast(ctx.saveError({ code: 'not_ready' }));
  const years = typed();
  if (Number.isNaN(years)) {
    $('exp-error').textContent = 'Enter a time from 0 up to 80 years, or leave it blank.';
    $('exp-error').hidden = false;
    $('exp-n').focus();
    return;
  }
  const { experience: _, ...rest } = store.profile || {};
  let next = rest;
  if (years != null) {
    const unit = $('exp-u').value === 'months' ? 'months' : 'years';
    const d = new Date(`${ctx.today()}T12:00:00`);
    d.setDate(d.getDate() - Math.round(Number($('exp-n').value) * DAYS[unit]));
    next = { ...rest, experience: { since: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, unit } };
  }
  try {
    await store.saveProfile(next);
    dirty = false;
    document.activeElement?.blur?.();
    render();
    ctx.toast(years == null ? 'Cleared. Weight suggestions use the standard steps.' : 'Saved. Weight suggestions and the coach now use it.');
  } catch (err) { ctx.toast(ctx.saveError(err)); }
}
