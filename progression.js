// What to aim for next time, per exercise, from the sessions logged before it. Double progression:
// keep the weight and add reps until every working set reaches the top of the planned rep range,
// then add load and start again at the bottom. The ACSM position stand (Ratamess et al., Med Sci
// Sports Exerc 2009) advises a 2–10% load increase once the current load can be lifted for one or
// two reps more than the target; here 5% for lower-body compounds and 2.5% for everything else,
// rounded to a loadable step. Two sessions below the range at one weight take the load back ~10%.
// A stall (no new best estimated 1RM in three sessions over two or more weeks) suggests a lighter
// session, fewer sets and ~10% less weight, the volume-first deload expert coaches agree on (Bell
// et al., Sports Med Open 2023); after it, the aim returns to the weight before it.
// Lifting experience (`opts.years`, from Settings) scales this. The same position stand reports
// strength gains of about 40% in untrained people, 20% moderately trained, 16% trained and 10%
// advanced over 4 weeks to 2 years, and calls about 6 months of consistent training intermediate and
// years of it advanced. So under 6 months the steps are bigger (7.5% lower body, 5% the rest); from
// 2 years they are smaller (2.5% and 1.25%) and a stall takes four sessions over four weeks. When it
// isn't set, the middle values apply.
// Under 19 (`opts.youth`), the American Academy of Pediatrics advises raising loads 5–10% at a time
// (Stricker et al., Pediatrics 2020): when the usual step is more than 10%, the aim is one plate step,
// and when even that is more than 10%, the same weight for one more rep instead.
// Assisted variations (assisted pull-up, dip or push-up, band-assisted…) log the help, so less weight
// is harder and more weight is never the progression. Reps rise to the top of the range, then the
// help drops a loadable step (two for newer lifters) and reps start again at the bottom; once no help is
// left, the next step is the unassisted lift. Below the range twice, or a stall (no less help and no
// more reps), adds about 10% more help.
import { LB_PER_KG } from './metabolism.js';

const keyOf = name => String(name || '').trim().toLowerCase();
const LOWER = /squat|deadlift|\brdl\b|leg press|hip thrust|lunge|split squat|good morning|hack/;
// Machine, band or partner help: the weight logged is assistance (Gravitron is a common machine).
const ASSISTED = /assist|gravitron/;
export const isAssisted = name => ASSISTED.test(keyOf(name));

// Load steps (lower body, everything else, plate steps of help taken away on assisted lifts) and the
// stall window. The note explains a step that differs from the intermediate one.
const LEVELS = {
  new: { lower: 0.075, upper: 0.05, help: 2, stall: 3, days: 14, note: ' In your first 6 months strength climbs fastest, so the step is bigger.' },
  mid: { lower: 0.05, upper: 0.025, help: 1, stall: 3, days: 14, note: '' },
  adv: { lower: 0.025, upper: 0.0125, help: 1, stall: 4, days: 28, note: ' After 2 years of lifting, gains come slower, so the step is small.' },
};
// Under 6 months is new, under 2 years intermediate, then advanced; null when not set.
export const levelOf = years => (typeof years !== 'number' || !(years >= 0) ? null : years < 0.5 ? 'new' : years < 2 ? 'mid' : 'adv');

// "5–8", "8-12", "10" → [lo, hi]; anything else → null.
export function repRange(s) {
  const m = String(s || '').match(/^\s*(\d{1,2})\s*(?:[–—-]\s*(\d{1,2}))?\s*$/);
  if (!m) return null;
  const lo = Number(m[1]), hi = Number(m[2] || m[1]);
  return lo > 0 && hi >= lo ? [lo, hi] : null;
}

const e1 = (kg, reps) => (kg > 0 && reps > 0 && reps <= 12 ? (reps === 1 ? kg : kg * (1 + reps / 30)) : null);

// One session's figures for this exercise: the top load (the heaviest weight, or on an assisted lift
// the least help), the working sets at it, and the best e1RM (none on assisted lifts).
function summary(sets, assisted) {
  const s = sets.filter(x => x.reps > 0);
  if (!s.length) return null;
  const kgs = s.map(x => x.kg), top = assisted ? Math.min(...kgs) : Math.max(...kgs);
  const working = s.filter(x => Math.abs(x.kg - top) < 0.01);
  let best = null;
  if (!assisted) for (const x of s) { const e = e1(x.kg, x.reps); if (e != null && (best == null || e > best)) best = e; }
  return { top, working, sets: s.length, best, minReps: Math.min(...working.map(x => x.reps)), maxReps: Math.max(...working.map(x => x.reps)) };
}

// A loadable step in the display unit: 2.5 kg (1 kg under 20 kg), or 5 lb (2.5 lb under 45 lb).
function rounder(unit) {
  const lb = unit === 'lb', toU = kg => (lb ? kg * LB_PER_KG : kg), fromU = v => (lb ? v / LB_PER_KG : v);
  const step = kg => (lb ? (toU(kg) >= 45 ? 5 : 2.5) : kg >= 20 ? 2.5 : 1);
  return {
    // The next loadable weight at least `pct` (and one step) heavier, or about `pct` lighter.
    up: (kg, pct) => { const st = step(kg), u = toU(kg); return fromU(Math.ceil((u + Math.max(st, u * pct)) / st - 1e-6) * st); },
    down: (kg, pct) => { const st = step(kg), u = toU(kg); return fromU(Math.max(0, Math.min(Math.round(u * (1 - pct) / st), Math.ceil(u / st - 1e-6) - 1) * st)); },
  };
}

// `list`: sessions oldest first ({date, exercises:[{name, sets:[{kg, reps}]}]}); `plan`: this exercise
// in the split ({sets, reps}) or null. Returns {sets, reps, kg, kind, why} or null without history.
export function nextFor(list, name, date, plan, unit, opts = {}) {
  const key = keyOf(name), assisted = isAssisted(name);
  const hist = [];
  for (const s of list) {
    if (s.date >= date) continue;
    const st = summary(s.exercises.filter(x => keyOf(x.name) === key).flatMap(x => x.sets), assisted);
    if (st) hist.push({ date: s.date, ...st });
  }
  if (!hist.length) return null;
  const L = LEVELS[levelOf(opts.years) || 'mid'];
  const R = { ...rounder(unit), youth: !!opts.youth, assisted, L }, range = repRange(plan?.reps), planSets = plan?.sets || null;
  const last = hist.at(-1), prev = hist.at(-2);
  const loaded = last.top > 0;

  // A lighter session (less weight, or more help, and fewer sets) just done: aim from the session before it.
  const lighter = (h, ref) => ref && (assisted ? h.top > ref.top * 1.05 + 0.01 : h.top < ref.top * 0.95) && h.sets < ref.sets;
  if (loaded && lighter(last, prev)) {
    return { ...progress(prev, hist.at(-3), range, planSets, R, key), backFrom: last.date };
  }

  // Stalled: the last few sessions, far enough apart end to end, never beat the best before them.
  // On an assisted lift, beating it means less help, or more reps with the same help.
  const n = L.stall;
  if (loaded && hist.length > n) {
    const recent = hist.slice(-n), before = hist.slice(0, -n);
    const span = (Date.parse(recent.at(-1).date) - Date.parse(recent[0].date)) / 864e5;
    const rested = recent.some((h, i) => lighter(h, i ? recent[i - 1] : before.at(-1)));
    let stuck;
    if (assisted) {
      const better = (h, ref) => h.top < ref.top - 0.01 || (Math.abs(h.top - ref.top) < 0.01 && h.maxReps > ref.maxReps);
      const record = before.filter(h => h.top > 0).reduce((a, h) => (!a || better(h, a) ? h : a), null);
      stuck = !!record && recent.every(h => !better(h, record));
    } else {
      const record = Math.max(...before.map(h => h.best ?? 0));
      stuck = record > 0 && recent.every(h => (h.best ?? 0) <= record * 1.005);
    }
    if (span >= L.days && !rested && stuck) {
      const sets = Math.max(1, Math.ceil((planSets || last.sets) / 2));
      return { sets, reps: range ? range[0] : last.minReps, kg: assisted ? R.up(last.top, 0.1) : R.down(last.top, 0.1), kind: 'lighter', since: recent[0].date,
        why: assisted
          ? `No less assistance or more reps in your last ${n} sessions. A lighter session (half the sets, about 10% more assistance) lets fatigue clear, then build back up.`
          : `No new best est. 1RM in your last ${n} sessions. A lighter session (half the sets, about 10% less weight) lets fatigue clear, then build back up.` };
    }
  }
  return progress(last, prev, range, planSets, R, key);
}

function progress(last, prev, range, planSets, R, key) {
  if (R.assisted && last.top > 0) return lessHelp(last, prev, range, planSets, R);
  const sets = planSets || last.working.length, lower = LOWER.test(key);
  let heavier = R.up(last.top, lower ? R.L.lower : R.L.upper);
  if (R.youth && heavier > last.top * 1.1 + 1e-6) heavier = R.up(last.top, 0);
  const tooBig = R.youth && heavier > last.top * 1.1 + 1e-6;
  const note = Math.abs(heavier - R.up(last.top, lower ? LEVELS.mid.lower : LEVELS.mid.upper)) > 0.01 ? R.L.note : '';
  const hold = top => ({ sets, reps: Math.min(Math.max(top, last.minReps) + 1, 15), kg: last.top, kind: 'reps',
    why: 'The next plate step is over 10% heavier, more than the 5–10% advised under 19. Use smaller plates if you have them; otherwise one more rep at this weight.' });
  if (!(last.top > 0)) {
    if (range && last.minReps >= range[1] && last.working.length >= sets) {
      return { sets, reps: range[1], kg: 0, kind: 'harder', why: R.assisted ? `Every set reached ${range[1]} reps. Use a lighter band, or move on to the unassisted version.` : `Every set reached ${range[1]} reps. Add weight or a harder variation.` };
    }
    const reps = range ? Math.min(range[1], last.minReps + 1) : last.maxReps + 1;
    return { sets, reps, kg: 0, kind: 'reps', why: 'One more rep on each set than last time.' };
  }
  if (range) {
    const [lo, hi] = range;
    if (last.minReps >= hi && last.working.length >= sets) {
      if (tooBig) return hold(hi);
      return { sets, reps: lo, kg: heavier, kind: 'add', why: `Every set reached ${hi} reps last time, so add weight and start again at ${lo}.${note}` };
    }
    if (last.maxReps < lo && prev && Math.abs(prev.top - last.top) < 0.01 && prev.maxReps < lo) {
      return { sets, reps: lo, kg: R.down(last.top, 0.1), kind: 'reset', why: `Below ${lo} reps twice at this weight. About 10% lighter gets you back in the ${lo}–${hi} range.` };
    }
    return { sets, reps: Math.min(hi, Math.max(lo, last.minReps + 1)), kg: last.top, kind: 'reps', why: `Same weight, one more rep per set until every set reaches ${hi}.` };
  }
  // No planned range: beat last time, and add weight once sets pass 12 reps (beyond that the
  // estimated 1RM no longer applies).
  if (last.minReps >= 12 && tooBig) return hold(12);
  if (last.minReps >= 12) return { sets, reps: 8, kg: heavier, kind: 'add', why: `Every set passed 12 reps, so add weight.${note}` };
  return { sets, reps: last.minReps + 1, kg: last.top, kind: 'reps', why: 'Same weight, one more rep per set than last time.' };
}

// An assisted lift with help logged: the same steps as above, with less help in place of more weight.
function lessHelp(last, prev, range, planSets, R) {
  const sets = planSets || last.working.length;
  let less = last.top;
  for (let i = 0; i < R.L.help; i++) less = R.down(less, 0);
  const take = less > 0 ? 'take away some assistance' : 'try it with no assistance';
  const note = Math.abs(less - R.down(last.top, 0)) > 0.01 ? R.L.note : '';
  if (range) {
    const [lo, hi] = range;
    if (last.minReps >= hi && last.working.length >= sets) {
      return { sets, reps: lo, kg: less, kind: 'add', why: `Every set reached ${hi} reps last time, so ${take} and start again at ${lo}.${note}` };
    }
    if (last.maxReps < lo && prev && Math.abs(prev.top - last.top) < 0.01 && prev.maxReps < lo) {
      return { sets, reps: lo, kg: R.up(last.top, 0.1), kind: 'reset', why: `Below ${lo} reps twice with this assistance. About 10% more help gets you back in the ${lo}–${hi} range.` };
    }
    return { sets, reps: Math.min(hi, Math.max(lo, last.minReps + 1)), kg: last.top, kind: 'reps', why: `Same assistance, one more rep per set until every set reaches ${hi}, then less assistance.` };
  }
  if (last.minReps >= 12) return { sets, reps: 8, kg: less, kind: 'add', why: `Every set passed 12 reps, so ${take}.${note}` };
  return { sets, reps: last.minReps + 1, kg: last.top, kind: 'reps', why: 'Same assistance, one more rep per set than last time.' };
}
