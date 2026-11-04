// Energy needs. Resting energy uses the Mifflin-St Jeor equation (Mifflin et al., Am J Clin
// Nutr 1990), which the Academy of Nutrition and Dietetics review (Frankenfield et al., 2005)
// found the most accurate of the common equations. Revised Harris-Benedict (Roza & Shizgal,
// 1984) and Katch-McArdle (when body fat is known) are shown alongside as a range.
// For people who lift regularly the lean-mass equations take over: in recreational athletes
// (ten Haaf & Weijs, PLoS One 2014) Cunningham (1980) and ten Haaf's weight-based equation were
// within 10% of measured resting energy for about 80% of people, Mifflin-St Jeor for under 50%.
// Once the log measures maintenance (weight.js), it is combined with the equations, each weighted
// by how certain it is, so the target follows the person's own data as it accumulates.
//
// Ages 16–18 (the DRI "14–18" life stage) use the National Academies' 2023 Dietary Reference Intakes
// for Energy instead: total energy equations fitted to doubly labelled water measurements in children
// and adolescents, plus the energy stored in growth (20 kcal/day at 14–18). Adult resting equations
// underestimate adolescents, by up to ~300 kcal/day (Desbrow, Sports Med 2021), so for teens who
// train, the adolescent-athlete equation of Reale et al. (Int J Sport Nutr Exerc Metab 2020) is shown
// alongside. Adults get the NASEM 2023 adult equation as a cross-check in the range.

// `pal` is the NASEM 2023 physical activity category each factor falls in (inactive PAL 1.0–1.53,
// low active 1.53–1.68, active 1.68–1.85, very active 1.85–2.5). Lightly active (1.375) sits in the
// inactive band but above sedentary, so it averages inactive and low active.
export const ACTIVITY = [
  { id: 'sedentary', factor: 1.2, pal: ['inactive'], label: 'Sedentary', hint: 'Desk work, little or no exercise' },
  { id: 'light', factor: 1.375, pal: ['inactive', 'low'], label: 'Lightly active', hint: 'Light exercise 1–3 days a week' },
  { id: 'moderate', factor: 1.55, pal: ['low'], label: 'Moderately active', hint: 'Moderate exercise 3–5 days a week' },
  { id: 'very', factor: 1.725, pal: ['active'], label: 'Very active', hint: 'Hard exercise 6–7 days a week' },
  { id: 'extra', factor: 1.9, pal: ['very'], label: 'Extremely active', hint: 'Physical job plus daily training' },
];

// Under this age the adolescent equations and ranges apply (DRI life stage 14–18 years).
export const ADULT_AGE = 19;
export const MIN_AGE = 16;
export const isYouth = age => age < ADULT_AGE;

// NASEM 2023 total energy expenditure, kcal/day = c0 + c1 × age (y) + c2 × height (cm) + c3 × weight (kg).
// National Academies of Sciences, Engineering, and Medicine. Dietary Reference Intakes for Energy, 2023.
const TEE = {
  boy: { inactive: [-447.51, 3.68, 13.01, 13.15], low: [19.12, 3.68, 8.62, 20.28], active: [-388.19, 3.68, 12.66, 20.46], very: [-671.75, 3.68, 15.38, 23.25] },
  girl: { inactive: [55.59, -22.25, 8.43, 17.07], low: [-297.54, -22.25, 12.77, 14.73], active: [-189.55, -22.25, 11.74, 18.34], very: [-709.59, -22.25, 18.22, 14.25] },
  man: { inactive: [753.07, -10.83, 6.50, 14.10], low: [581.47, -10.83, 8.30, 14.94], active: [1004.82, -10.83, 6.52, 15.91], very: [-517.88, -10.83, 15.61, 19.11] },
  woman: { inactive: [584.90, -7.01, 5.72, 11.71], low: [575.77, -7.01, 6.60, 12.14], active: [710.25, -7.01, 6.54, 12.34], very: [511.83, -7.01, 9.07, 12.56] },
};
const GROWTH_KCAL = 20; // energy deposited in growth, ages 14–18 (NASEM 2023)

export function nasemTee(male, a, h, w, pal) {
  const set = TEE[isYouth(a) ? (male ? 'boy' : 'girl') : (male ? 'man' : 'woman')];
  const one = k => { const [c0, c1, c2, c3] = set[k]; return c0 + c1 * a + c2 * h + c3 * w; };
  return pal.reduce((s, k) => s + one(k), 0) / pal.length + (isYouth(a) && a >= 14 ? GROWTH_KCAL : 0);
}

// About 7,700 kcal per kg of body weight change, spread over 7 days.
export const GOALS = [
  { id: 'maintain', delta: 0, label: 'Maintain weight' },
  { id: 'lose-0.25', delta: -275, label: 'Lose 0.25 kg (½ lb) a week' },
  { id: 'lose-0.5', delta: -550, label: 'Lose 0.5 kg (1 lb) a week' },
  { id: 'gain-0.25', delta: 275, label: 'Gain 0.25 kg (½ lb) a week' },
];

// Acceptable Macronutrient Distribution Ranges, % of energy (Institute of Medicine DRI, 2005):
// adults, and ages 4–18, whose fat range starts higher and protein range ends lower.
export const AMDR = {
  protein: { min: 0.10, max: 0.35, kcalPerG: 4 },
  carb: { min: 0.45, max: 0.65, kcalPerG: 4 },
  fat: { min: 0.20, max: 0.35, kcalPerG: 9 },
};
export const AMDR_YOUTH = {
  protein: { min: 0.10, max: 0.30, kcalPerG: 4 },
  carb: { min: 0.45, max: 0.65, kcalPerG: 4 },
  fat: { min: 0.25, max: 0.35, kcalPerG: 9 },
};
export const amdrFor = age => (isYouth(age) ? AMDR_YOUTH : AMDR);

const YOUTH_MAX_DEFICIT = -275;

export const LB_PER_KG = 2.20462;
export const CM_PER_IN = 2.54;

export function validateProfile(raw) {
  const errors = {};
  const num = v => (v === '' || v == null ? NaN : Number(v));
  const age = num(raw.age), heightCm = num(raw.heightCm), weightKg = num(raw.weightKg);
  const bodyFat = raw.bodyFat === '' || raw.bodyFat == null ? null : num(raw.bodyFat);
  if (raw.sex !== 'male' && raw.sex !== 'female') errors.sex = 'Choose the sex the equations should use.';
  if (!(age >= MIN_AGE && age <= 100)) errors.age = `Enter an age from ${MIN_AGE} to 100. The estimates here are for ages ${MIN_AGE} and up.`;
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
  const male = sex === 'male', youth = isYouth(a);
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
  const athlete = opt.trains && a >= 18 && a <= 35;
  if (athlete) equations.push({ id: 'th', name: 'ten Haaf (athletes)', bmr: (49.94 * w + 2459.053 * h / 100 - 34.014 * a + (male ? 799.257 : 0) + 122.502) / 4.184 });
  // Reale et al. 2020, resting energy measured in adolescent athletes.
  if (youth && opt.trains) equations.push({ id: 'reale', name: 'Reale (teen athletes)', bmr: 11.1 * w + 8.4 * h - (male ? 340 : 537) });
  // NASEM 2023 estimates total energy directly, so it has no resting figure.
  equations.push({ id: 'nasem', name: youth ? 'NASEM 2023 (ages 14–18)' : 'NASEM 2023', bmr: null, tdee: nasemTee(male, a, h, w, act.pal) });
  const usedId = youth ? 'nasem' : opt.trains && ffm != null ? 'cun' : athlete ? 'th' : 'msj';
  const used = equations.find(e => e.id === usedId);
  used.primary = true;
  equations.forEach(e => { if (e.tdee == null) e.tdee = e.bmr * act.factor; });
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
  // Under 19 a deficit is held to about 0.25 kg a week: in developing athletes, severe or prolonged
  // energy restriction is not recommended and maintenance is preferred (Desbrow, Sports Med 2021;
  // IOC consensus on REDs, Mountjoy et al., Br J Sports Med 2023).
  const youthCapped = youth && goal.delta < YOUTH_MAX_DEFICIT;
  const delta = youthCapped ? YOUTH_MAX_DEFICIT : goal.delta;
  // Targets below ~1,200 kcal (women) / 1,500 kcal (men) are generally not advised without supervision.
  const floor = male ? 1500 : 1200;
  const target = Math.max(maintenance + delta, delta < 0 ? floor : 0);
  // Protein for lifters: gains in lean mass level off around 1.6 g/kg a day, upper 95% bound 2.2
  // (Morton et al., Br J Sports Med 2018); while dieting, 2.3–3.1 g/kg of lean mass (Helms et al.,
  // Int J Sport Nutr Exerc Metab 2014). Adolescent athletes: about 1.5 g/kg (Desbrow 2021), with no
  // evidence for more; the adult lean-mass dieting range is not applied. Otherwise the AMDR applies.
  const protein = !opt.trains ? null
    : youth ? { min: 1.5 * w, max: 2.0 * w, why: 'for young lifters, about 1.5 g per kg (up to 2.0)' }
    : goal.delta < 0 && ffm != null ? { min: 2.3 * ffm, max: 3.1 * ffm, why: 'for lifting while losing weight, 2.3–3.1 g per kg of lean mass' }
    : { min: 1.6 * w, max: 2.2 * w, why: 'for lifting, 1.6–2.2 g per kg' };
  return {
    bmr: used.bmr, factor: act.factor, activity: act, goal, delta, maintenance, formula, blend, target, used, bodyFat, trains: !!opt.trains,
    youth, youthCapped, floored: delta < 0 && maintenance + delta < floor,
    equations, low: Math.min(...tdees), high: Math.max(...tdees),
    // Protein RDA: 0.85 g/kg at 14–18, 0.8 g/kg for adults (IOM 2005).
    proteinRda: (youth ? 0.85 : 0.8) * w, protein, amdr: amdrFor(a),
  };
}

// Gram ranges for each macronutrient at a given calorie level; `protein` ({min, max} grams, from
// estimate()) replaces the general protein range for people who lift; `amdr` is estimate().amdr.
export function macroRanges(kcal, protein = null, amdr = AMDR) {
  const out = {};
  for (const [k, r] of Object.entries(amdr)) out[k] = { min: kcal * r.min / r.kcalPerG, max: kcal * r.max / r.kcalPerG };
  if (protein) out.protein = { min: protein.min, max: protein.max };
  return out;
}
