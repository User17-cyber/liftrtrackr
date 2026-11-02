// Where the log lives. Signed in on claude.ai, each person's profile, settings, meals, weigh-ins, lifting and cardio go to their own
// private subtree of the artifact's database (data/users/<id>/...), which nobody else can read.
// Anywhere else the page falls back to this browser's localStorage.

const LS_KEY = 'plate-ledger-v1';
const WINDOW_DAYS = 60;

export async function openStore(onChange) {
  let db = null, uid = null;
  try {
    if (window.claude?.use) {
      const [d, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      uid = user ? await user.id() : null;
      db = d;
    }
  } catch { db = null; }
  return db && uid ? cloudStore(db, uid, onChange) : localStore(onChange);
}

function cloudStore(db, uid, onChange) {
  const base = `data/users/${uid}`;
  const profileRef = db.doc(`${base}/profile`);
  const daysCol = db.doc(`${base}/journal`).collection('days');
  // All weigh-ins live in one document: ~30 bytes each, so decades of daily entries fit.
  const weightsRef = db.doc(`${base}/weights`);
  // Cardio sessions likewise, about 80 bytes each.
  const cardioRef = db.doc(`${base}/cardio`);
  const prefsRef = db.doc(`${base}/prefs`);
  const favoritesRef = db.doc(`${base}/favorites`);
  const planRef = db.doc(`${base}/plan`);
  const liftsCol = db.doc(`${base}/training`).collection('sessions');
  const state = { profile: null, days: {}, weights: null, cardio: null, prefs: null, favorites: null, plan: null, lifts: {}, profileLoaded: false };
  const queues = new Map();
  // One write at a time per document.
  const enqueue = (key, fn) => {
    const p = (queues.get(key) || Promise.resolve()).catch(() => {}).then(fn);
    queues.set(key, p);
    return p;
  };
  const fail = error => onChange({ error });

  profileRef.onSnapshot(s => {
    state.profile = s.exists ? s.data() : null;
    state.profileLoaded = true;
    onChange({});
  }, fail);

  cardioRef.onSnapshot(s => { state.cardio = s.exists ? s.data() : null; onChange({}); }, fail);
  prefsRef.onSnapshot(s => { state.prefs = s.exists ? s.data() : null; onChange({}); }, fail);
  favoritesRef.onSnapshot(s => { state.favorites = s.exists ? s.data() : null; onChange({}); }, fail);
  planRef.onSnapshot(s => { state.plan = s.exists ? s.data() : null; onChange({}); }, fail);

  weightsRef.onSnapshot(s => {
    state.weights = s.exists ? s.data() : null;
    onChange({});
  }, fail);

  // Newest 1,000 sessions (about six years of training) feed the progress charts.
  liftsCol.orderBy('date', 'desc').limit(1000).onSnapshot(q => {
    for (const ch of q.docChanges()) {
      if (ch.type === 'removed') delete state.lifts[ch.doc.id];
      else state.lifts[ch.doc.id] = ch.doc.data();
    }
    onChange({});
  }, fail);

  daysCol.orderBy('date', 'desc').limit(WINDOW_DAYS).onSnapshot(q => {
    for (const ch of q.docChanges()) {
      if (ch.type === 'removed') delete state.days[ch.doc.id];
      else state.days[ch.doc.id] = ch.doc.data();
    }
    onChange({});
  }, fail);

  return {
    kind: 'cloud',
    get profile() { return state.profile; },
    get profileLoaded() { return state.profileLoaded; },
    get days() { return state.days; },
    get weights() { return state.weights; },
    get cardio() { return state.cardio; },
    get lifts() { return state.lifts; },
    get prefs() { return state.prefs; },
    get favorites() { return state.favorites; },
    get plan() { return state.plan; },
    async ensureDay(date) {
      if (state.days[date]) return;
      const s = await daysCol.doc(date).get();
      if (s.exists) { state.days[date] = s.data(); onChange({}); }
    },
    saveDay(date, doc) {
      const prev = state.days[date];
      state.days[date] = doc;
      onChange({});
      return enqueue(date, () => (doc.entries.length ? daysCol.doc(date).set(doc) : daysCol.doc(date).delete()))
        .catch(e => { if (prev) state.days[date] = prev; else delete state.days[date]; onChange({}); throw e; });
    },
    saveProfile(p) {
      const prev = state.profile;
      state.profile = p;
      onChange({});
      return enqueue('profile', () => profileRef.set(p))
        .catch(e => { state.profile = prev; onChange({}); throw e; });
    },
    saveLift(date, doc) {
      const prev = state.lifts[date];
      if (doc.exercises.length) state.lifts[date] = { ...doc, date }; else delete state.lifts[date];
      onChange({});
      return enqueue(`lift:${date}`, () => (doc.exercises.length ? liftsCol.doc(date).set({ ...doc, date }) : liftsCol.doc(date).delete()))
        .catch(e => { if (prev) state.lifts[date] = prev; else delete state.lifts[date]; onChange({}); throw e; });
    },
    savePrefs(p) {
      const prev = state.prefs;
      state.prefs = p;
      onChange({});
      return enqueue('prefs', () => prefsRef.set(p)).catch(e => { state.prefs = prev; onChange({}); throw e; });
    },
    saveFavorites(doc) {
      const prev = state.favorites;
      state.favorites = doc;
      onChange({});
      return enqueue('favorites', () => favoritesRef.set(doc)).catch(e => { state.favorites = prev; onChange({}); throw e; });
    },
    savePlan(doc) {
      const prev = state.plan;
      state.plan = doc;
      onChange({});
      return enqueue('plan', () => (doc ? planRef.set(doc) : planRef.delete())).catch(e => { state.plan = prev; onChange({}); throw e; });
    },
    saveWeights(doc) {
      const prev = state.weights;
      state.weights = doc;
      onChange({});
      return enqueue('weights', () => weightsRef.set(doc))
        .catch(e => { state.weights = prev; onChange({}); throw e; });
    },
    saveCardio(doc) {
      const prev = state.cardio;
      state.cardio = doc;
      onChange({});
      return enqueue('cardio', () => cardioRef.set(doc)).catch(e => { state.cardio = prev; onChange({}); throw e; });
    },
    // A backup in the installed app's format. The page only keeps recent days live, so every day and
    // session is read here, a page at a time.
    async exportData() {
      const all = async col => {
        const out = {};
        for (let last = ''; ;) {
          const q = await col.orderBy('date').where('date', '>', last).limit(500).get();
          for (const s of q.docs) out[s.id] = s.data();
          if (q.docs.length < 500) return out;
          last = q.docs[q.docs.length - 1].data().date;
        }
      };
      const [days, lifts] = await Promise.all([all(daysCol), all(liftsCol)]);
      return backup({ ...state, days, lifts });
    },
  };
}

const backup = s => ({ app: 'plate-ledger', version: 1, exportedAt: new Date().toISOString(), profile: s.profile || null, weights: s.weights || null, cardio: s.cardio || null, prefs: s.prefs || null, favorites: s.favorites || null, plan: s.plan || null, days: s.days || {}, lifts: s.lifts || {} });

function localStore(onChange) {
  let saved = { profile: null, days: {}, weights: null, cardio: null, prefs: null, favorites: null, plan: null, lifts: {} };
  try { saved = JSON.parse(localStorage.getItem(LS_KEY)) || saved; } catch { /* storage blocked */ }
  const persist = () => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(saved)); return true; } catch { return false; }
  };
  queueMicrotask(() => onChange({}));
  return {
    kind: 'local',
    get profile() { return saved.profile; },
    get profileLoaded() { return true; },
    get days() { return saved.days; },
    get weights() { return saved.weights; },
    get cardio() { return saved.cardio; },
    get lifts() { return (saved.lifts ||= {}); },
    get prefs() { return saved.prefs; },
    get favorites() { return saved.favorites; },
    get plan() { return saved.plan; },
    async ensureDay() {},
    async saveDay(date, doc) {
      if (doc.entries.length) saved.days[date] = doc; else delete saved.days[date];
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async saveProfile(p) {
      saved.profile = p;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async saveLift(date, doc) {
      saved.lifts ||= {};
      if (doc.exercises.length) saved.lifts[date] = doc; else delete saved.lifts[date];
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async savePrefs(p) {
      saved.prefs = p;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async saveWeights(doc) {
      saved.weights = doc;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async saveCardio(doc) {
      saved.cardio = doc;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async savePlan(doc) {
      saved.plan = doc;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async saveFavorites(doc) {
      saved.favorites = doc;
      onChange({});
      if (!persist()) throw { code: 'local_full', message: 'This browser refused to save.' };
    },
    async exportData() { return backup(saved); },
  };
}
