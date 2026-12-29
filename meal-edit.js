// Between the review editor's items and the foods saved in a logged meal. A saved food carries its
// nutrients for the amount eaten (`n`), not per 100 g. Editing a logged meal brings each food back
// into the editor: a database food still in the bundled tables is matched again by its id; anything
// else keeps its saved numbers, scaled per gram, and remembers the saved food (`logged`) so what the
// editor doesn't know about (its source link, servings) carries over when it is saved again.
import { getFood, nutrientsFor } from './usda.js';
import { customNutrients } from './food-ai.js';

const KEYS = ['kcal', 'protein', 'carb', 'fat', 'fiber', 'sugar', 'sodium', 'satfat'];
const ORIGINS = new Set(['web', 'label', 'knowledge', 'stated', 'typed', 'favorite']);
// A food saved without a weight (typed calories, a favorite) edits as a nominal 100 g "as logged".
const NOMINAL_G = 100;

// Where an amount came from, on foods Claude estimated: 'est' while it is still Claude's portion, 'ok'
// once the person confirmed or changed it. Null for foods they entered themselves, and for meals saved
// before this was kept.
export const amountState = it => (!it.est || it.custom?.origin === 'stated' ? null : it.manual ? 'ok' : 'est');
const amtOf = it => { const a = amountState(it); return a ? { amt: a } : {}; };
// Reads a saved food's `amt` back into the editor.
const fromAmt = it => (it.amt === 'est' ? { est: true } : it.amt === 'ok' ? { est: true, manual: true } : {});

export const roundN = n => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === 'kcal' || k === 'sodium' ? Math.round(v) : Math.round(v * 10) / 10]));

// A saved food → an editor item. A food saved at 0 (not eaten) has no nutrients to scale from, so it
// keeps its per-100 g numbers (`per100`) and can be set back to an amount later.
export function fromLogged(it) {
  const off = it.grams === 0 || it.servings === 0;
  const grams = it.grams > 0 ? Math.round(it.grams) : it.grams === 0 ? 0 : null;
  const f = grams != null && it.fdcId != null && (it.origin === 'database' || !it.origin) ? getFood(it.fdcId) : null;
  if (f) return { label: it.label || f.desc, fdcId: f.id, grams, basis: 'As logged', confidence: null, logged: it, ...fromAmt(it) };
  const g = grams || NOMINAL_G, n = it.n || {};
  // Only the nutrients it was saved with (plus energy and the three macros), so nothing unknown becomes 0.
  const per100 = off && it.per100 ? { ...it.per100 }
    : Object.fromEntries(KEYS.filter((k, i) => i < 4 || n[k] != null).map(k => [k, (Number(n[k]) || 0) * 100 / g]));
  const origin = ORIGINS.has(it.origin) ? it.origin : 'logged';
  return {
    label: it.label || 'Food', fdcId: null, grams: off ? 0 : g, basis: 'As logged', confidence: null, logged: it, ...fromAmt(it),
    custom: {
      origin, brand: '', url: it.url || null, urlTitle: it.desc || '', per100,
      serving: { label: grams ? `as logged (${g} g)` : 'as logged', g, nominal: grams == null },
      ...(origin === 'stated' && { stated: {}, base100: per100, statedGrams: g }),
    },
  };
}

// An editor item → the food saved with the meal.
export function toLogged(it) {
  const c = it.custom, keep = it.logged || null;
  if (!c) {
    const f = getFood(it.fdcId);
    return { label: (it.label || f.desc).trim().slice(0, 80), fdcId: f.id, origin: 'database', desc: f.desc, src: f.src, grams: it.grams, ...amtOf(it), n: roundN(nutrientsFor(f, it.grams)) };
  }
  const desc = `${c.brand ? `${c.brand} ` : ''}${it.label}`.trim().slice(0, 120);
  const out = c.origin === 'logged' && keep
    ? { ...keep, desc: keep.desc || desc }
    : { fdcId: null, origin: c.origin, url: c.url, desc: keep?.desc || desc };
  delete out.amt;
  Object.assign(out, amtOf(it));
  out.label = (it.label || desc).trim().slice(0, 80);
  out.n = roundN(customNutrients(c, it.grams));
  if (c.serving?.nominal) {
    // Still no real weight: the nominal 100 g becomes a number of servings.
    out.grams = null;
    const s = (keep?.servings > 0 ? keep.servings : 1) * it.grams / NOMINAL_G;
    if (Math.abs(s - 1) > 0.001) out.servings = Math.round(s * 100) / 100; else delete out.servings;
  } else {
    out.grams = it.grams;
    if (keep?.servings > 0 && keep.grams > 0) out.servings = Math.round(keep.servings * it.grams / keep.grams * 100) / 100;
  }
  if (it.grams === 0) out.per100 = roundN(c.per100); else delete out.per100;
  return out;
}
