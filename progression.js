// What to aim for next time, per exercise, from the sessions logged before it. Double progression:
// keep the weight and add reps until every working set reaches the top of the planned rep range,
// then add load and start again at the bottom. The ACSM position stand (Ratamess et al., Med Sci
// Sports Exerc 2009) advises a 2–10% load increase once the current load can be lifted for one or
// two reps more than the target; here 5% for lower-body compounds and 2.5% for everything else,
// rounded to a loadable step. Two sessions below the range at one weight take the load back ~10%.
// A stall (no new best estimated 1RM in three sessions over two or more weeks) suggests a lighter
// session, fewer sets and ~10% less weight, the volume-first deload expert coaches agree on (Bell
// et al., Sports Med Open 2023); after it, the aim returns to the weight before it.
// Under 19 (`opts.youth`), the American Academy of Pediatrics advises raising loads 5–10% at a time
// (Stricker et al., Pediatrics 2020): when the next loadable step is more than 10%, the aim stays
// at the same weight for one more rep instead.
import { LB_PER_KG } from './metabolism.js';

const keyOf = name => String(name || '').trim().toLowerCase();
const LOWER = /squat|deadlift|\brdl\b|leg press|hip thrust|lunge|split squat|good morning|hack/;

// "5–8", "8-12", "10" → [lo, hi]; anything else → null.
export function repRange(s) {
  const m = String(s || '').match(/^\s*(\d{1,2})\s*(?:[–—-]\s*(\d{1,2}))?\s*$/);
  if (!m) return null;
  const lo = Number(m[1]), hi = Number(m[2] || m[1]);
  return lo > 0 && hi >= lo ? [lo, hi] : null;
}

const e1 = (kg, reps) => (kg > 0 && reps > 0 && reps <= 12 ? (reps === 1 ? kg : kg * (1 + reps / 30)) : null);

// One session's figures for this exercise: the top weight, the working sets at it, the best e1RM.
function summary(sets) {
  const s = sets.filter(x => x.reps > 0);
  if (!s.length) return null;
  const top = Math.max(...s.map(x => x.kg));
  const working = s.filter(x => x.kg >= top - 0.01);
  let best = null;
  for (const x of s) { const e = e1(x.kg, x.reps); if (e != null && (best == null || e > best)) best = e; }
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
  const key = keyOf(name);
  const hist = [];
  for (const s of list) {
    if (s.date >= date) continue;
    const st = summary(s.exercises.filter(x => keyOf(x.name) === key).flatMap(x => x.sets));
    if (st) hist.push({ date: s.date, ...st });
  }
  if (!hist.length) return null;
  const R = { ...rounder(unit), youth: !!opts.youth }, range = repRange(plan?.reps), planSets = plan?.sets || null;
  let last = hist.at(-1), prev = hist.at(-2);
  const weighted = last.top > 0;

  // A lighter session (less weight and fewer sets) just done: aim from the session before it.
  const lighter = (h, ref) => ref && h.top < ref.top * 0.95 && h.sets < ref.sets;
  if (weighted && lighter(last, prev)) {
    return { ...progress(prev, hist.at(-3), range, planSets, R, key), backFrom: last.date };
  }

  // Stalled: the last three sessions, two or more weeks apart end to end, never beat the best before them.
  if (weighted && hist.length >= 4) {
    const recent = hist.slice(-3), before = hist.slice(0, -3);
    const record = Math.max(...before.map(h => h.best ?? 0));
    const span = (Date.parse(recent[2].date) - Date.parse(recent[0].date)) / 864e5;
    const rested = recent.some((h, i) => lighter(h, i ? recent[i - 1] : before.at(-1)));
    if (record > 0 && span >= 14 && !rested && recent.every(h => (h.best ?? 0) <= record * 1.005)) {
      const sets = Math.max(1, Math.ceil((planSets || last.sets) / 2));
      return { sets, reps: range ? range[0] : last.minReps, kg: R.down(last.top, 0.1), kind: 'lighter', since: recent[0].date,
        why: 'No new best est. 1RM in your last 3 sessions. A lighter session (half the sets, about 10% less weight) lets fatigue clear, then build back up.' };
    }
  }
  return progress(last, prev, range, planSets, R, key);
}

function progress(last, prev, range, planSets, R, key) {
  const sets = planSets || last.working.length;
  const lower = LOWER.test(key);
  const heavier = R.up(last.top, lower ? 0.05 : 0.025);
  const tooBig = R.youth && heavier > last.top * 1.1 + 1e-6;
  const hold = top => ({ sets, reps: Math.min(Math.max(top, last.minReps) + 1, 15), kg: last.top, kind: 'reps',
    why: 'The next plate step is over 10% heavier, more than the 5–10% advised under 19. Use smaller plates if you have them; otherwise one more rep at this weight.' });
  if (!(last.top > 0)) {
    if (range && last.minReps >= range[1] && last.working.length >= sets) return { sets, reps: range[1], kg: 0, kind: 'harder', why: `Every set reached ${range[1]} reps. Add weight or a harder variation.` };
    const reps = range ? Math.min(range[1], last.minReps + 1) : last.maxReps + 1;
    return { sets, reps, kg: 0, kind: 'reps', why: 'One more rep on each set than last time.' };
  }
  if (range) {
    const [lo, hi] = range;
    if (last.minReps >= hi && last.working.length >= sets) {
      if (tooBig) return hold(hi);
      return { sets, reps: lo, kg: heavier, kind: 'add', why: `Every set reached ${hi} reps last time, so add weight and start again at ${lo}.` };
    }
    if (last.maxReps < lo && prev && Math.abs(prev.top - last.top) < 0.01 && prev.maxReps < lo) {
      return { sets, reps: lo, kg: R.down(last.top, 0.1), kind: 'reset', why: `Below ${lo} reps twice at this weight. About 10% lighter gets you back in the ${lo}–${hi} range.` };
    }
    return { sets, reps: Math.min(hi, Math.max(lo, last.minReps + 1)), kg: last.top, kind: 'reps', why: `Same weight, one more rep per set until every set reaches ${hi}.` };
  }
  // No planned range: beat last time, and add weight once sets pass 12 reps (beyond that the
  // estimated 1RM no longer applies).
  if (last.minReps >= 12 && tooBig) return hold(12);
  if (last.minReps >= 12) return { sets, reps: 8, kg: heavier, kind: 'add', why: 'Every set passed 12 reps, so add weight.' };
  return { sets, reps: last.minReps + 1, kg: last.top, kind: 'reps', why: 'Same weight, one more rep per set than last time.' };
}
