// Energy needs. Resting energy uses the Mifflin-St Jeor equation (Mifflin et al., Am J Clin
// Nutr 1990), which the Academy of Nutrition and Dietetics review (Frankenfield et al., 2005)
// found the most accurate of the common equations. Revised Harris-Benedict (Roza & Shizgal,
// 1984) and Katch-McArdle (when body fat is known) are shown alongside as a range.
// For people who lift regularly the lean-mass equations take over: in recreational athletes
// (ten Haaf & Weijs, PLoS One 2014) Cunningham (1980) and ten Haaf's weight-based equation were
// within 10% of measured resting energy for about 80% of people, Mifflin-St Jeor for under 50%.
// Once the log measures maintenance (weight.js), it is combined with the equations, each weighted
// by how certain it is, so the target follows the person's own data as it accumulates.

export const ACTIVITY = [
  { id: 'sedentary', factor: 1.2, label: 'Sedentary', hint: 'Desk work, little or no exercise' },
  { id: 'light', factor: 1.375, label: 'Lightly active', hint: 'Light exercise 1–3 days a week' },
  { id: 'moderate', factor: 1.55, label: 'Moderately active', hint: 'Moderate exercise 3–5 days a week' },
  { id: 'very', factor: 1.725, label: 'Very active', hint: 'Hard exercise 6–7 days a week' },
  { id: 'extra', factor: 1.9, label: 'Extremely active', hint: 'Physical job plus daily training' },
];

// About 7,700 kcal per kg of body weight change, spread over 7 days.
export const GOALS = [
  { id: 'maintain', delta: 0, label: 'Maintain weight' },
  { id: 'lose-0.25', delta: -275, label: 'Lose 0.25 kg (½ lb) a week' },
  { id: 'lose-0.5', delta: -550, label: 'Lose 0.5 kg (1 lb) a week' },
  { id: 'gain-0.25', delta: 275, label: 'Gain 0.25 kg (½ lb) a week' },
];

// Acceptable Macronutrient Distribution Ranges, % of energy (Institute of Medicine DRI, 2005).
export const AMDR = {
  protein: { min: 0.10, max: 0.35, kcalPerG: 4 },
  carb: { min: 0.45, max: 0.65, kcalPerG: 4 },
  fat: { min: 0.20, max: 0.35, kcalPerG: 9 },
};

export const LB_PER_KG = 2.20462;
export const CM_PER_IN = 2.54;

export function validateProfile(raw) {
  const errors = {};
  const num = v => (v === '' || v == null ? NaN : Number(v));
  const age = num(raw.age), heightCm = num(raw.heightCm), weightKg = num(raw.weightKg);
  const bodyFat = raw.bodyFat === '' || raw.bodyFat == null ? null : num(raw.bodyFat);
  if (raw.sex !== 'male' && raw.sex !== 'female') errors.sex = 'Choose the sex the equations should use.';
  if (!(age >= 18 && age <= 100)) errors.age = 'Enter an age from 18 to 100. These equations are validated for adults.';
  if (!(heightCm >= 120 && heightCm <= 230)) errors.height = 'Enter a height between 120 and 230 cm (3′11″–7′6″).';
  if (!(weightKg >= 30 && weightKg <= 300)) errors.weight = 'Enter a weight between 30 and 300 kg (66–660 lb).';
  if (bodyFat !== null && !(bodyFat >= 3 && bodyFat <= 60)) errors.bodyFat = 'Body fat should be between 3% and 60%, or left blank.';
  if (!ACTIVITY.some(a => a.id === raw.activity)) errors.activity = 'Choose an activity level.';
  const goal = GOALS.some(g => g.id === raw.goal) ? raw.goal : 'maintain';
  const units = raw.units === 'us' ? 'us' : 'metric';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, profile: { sex: raw.sex, age, heightCm, weightKg, bodyFat, activity: raw.activity, goal, units } };
}

// Energy in a kilogram of body weight change. Forbes's relation as revised by Hall (Int J Obes 2008):
// the lean share of a small change is 10.4 / (10.4 + fat mass in kg); lean tissue change carries
// 7.6 MJ/kg (about 1,820 kcal) and fat 39.5 MJ/kg (about 9,440 kcal). The leaner the person, the
// more of each kilogram is lean tissue, so it holds less energy than the 7,700 kcal rule of thumb.
export function weightChangeEnergy(fatKg) {
  if (!(fatKg > 0)) return 7700;
  const lean = 10.4 / (10.4 + Math.max(2, fatKg));
  return lean * 1816 + (1 - lean) * 9441;
}

// `opt` adds what the profile alone doesn't know: `bodyFat`, a current % from tape measurements when
// none is set in Settings; `trains`, true when the lifting log shows regular training; `measured`,
// maintenance measured from meals and weigh-ins (weight.js measuredMaintenance).
export function estimate(p, opt = {}) {
  const { sex, age: a, heightCm: h, weightKg: w } = p;
  const bodyFat = p.bodyFat ?? opt.bodyFat ?? null;
  const male = sex === 'male';
  const act = ACTIVITY.find(x => x.id === p.activity) || ACTIVITY[0];
  const goal = GOALS.find(g => g.id === p.goal) || GOALS[0];
  const ffm = bodyFat != null ? w * (1 - bodyFat / 100) : null;
  const msj = 10 * w + 6.25 * h - 5 * a + (male ? 5 : -161);
  const hb = male ? 88.362 + 13.397 * w + 4.799 * h - 5.677 * a : 447.593 + 9.247 * w + 3.098 * h - 4.330 * a;
  const equations = [
    { id: 'msj', name: 'Mifflin-St Jeor', bmr: msj },
    { id: 'hb', name: 'Revised Harris-Benedict', bmr: hb },
  ];
  if (ffm != null) {
    equations.push({ id: 'km', name: 'Katch-McArdle', bmr: 370 + 21.6 * ffm });
    equations.push({ id: 'cun', name: 'Cunningham', bmr: 500 + 22 * ffm });
  }
  // ten Haaf & Weijs 2014, weight-based, kJ/day converted to kcal; developed in people aged 18–35.
  const athlete = opt.trains && a <= 35;
  if (athlete) equations.push({ id: 'th', name: 'ten Haaf (athletes)', bmr: (49.94 * w + 2459.053 * h / 100 - 34.014 * a + (male ? 799.257 : 0) + 122.502) / 4.184 });
  const usedId = opt.trains && ffm != null ? 'cun' : athlete ? 'th' : 'msj';
  const used = equations.find(e => e.id === usedId);
  used.primary = true;
  equations.forEach(e => { e.tdee = e.bmr * act.factor; });
  const tdees = equations.map(e => e.tdee);
  const formula = used.tdee;
  // Combine with the measured figure by inverse-variance weighting. Equation: about ±10% for one
  // person (Frankenfield 2005). Measured: its 95% interval, at least ±150 kcal for logging error.
  let maintenance = formula, blend = null;
  const m = opt.measured;
  if (m?.status === 'ok' && Number.isFinite(m.kcal)) {
    const vF = (0.1 * formula) ** 2, vM = Math.max(75, (m.hi - m.lo) / 3.92) ** 2;
    const share = vF / (vF + vM);
    maintenance = formula + share * (m.kcal - formula);
    blend = { formula, measured: m.kcal, share, days: m.n, span: m.span };
  }
  // Targets below ~1,200 kcal (women) / 1,500 kcal (men) are generally not advised without supervision.
  const floor = male ? 1500 : 1200;
  const target = Math.max(maintenance + goal.delta, goal.delta < 0 ? floor : 0);
  // Protein for lifters: gains in lean mass level off around 1.6 g/kg a day, upper 95% bound 2.2
  // (Morton et al., Br J Sports Med 2018); while dieting, 2.3–3.1 g/kg of lean mass (Helms et al.,
  // Int J Sport Nutr Exerc Metab 2014). Otherwise the general range applies.
  const protein = !opt.trains ? null
    : goal.delta < 0 && ffm != null ? { min: 2.3 * ffm, max: 3.1 * ffm, why: 'for lifting while losing weight, 2.3–3.1 g per kg of lean mass' }
    : { min: 1.6 * w, max: 2.2 * w, why: 'for lifting, 1.6–2.2 g per kg' };
  return {
    bmr: used.bmr, factor: act.factor, activity: act, goal, maintenance, formula, blend, target, used, bodyFat, trains: !!opt.trains,
    floored: goal.delta < 0 && maintenance + goal.delta < floor,
    equations, low: Math.min(...tdees), high: Math.max(...tdees),
    proteinRda: 0.8 * w, protein,
  };
}

// Gram ranges for each macronutrient at a given calorie level; `protein` ({min, max} grams, from
// estimate()) replaces the general protein range for people who lift.
export function macroRanges(kcal, protein = null) {
  const out = {};
  for (const [k, r] of Object.entries(AMDR)) out[k] = { min: kcal * r.min / r.kcalPerG, max: kcal * r.max / r.kcalPerG };
  if (protein) out.protein = { min: protein.min, max: protein.max };
  return out;
}
