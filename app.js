// App shell: tabs, the shared date, the bottom dock, messages with undo, and render scheduling. Five
// tabs are in the navigation; body weight and the calendar sit under Progress, and Settings has its own
// button. Only the visible tab is rendered, and store updates that arrive while a field has focus wait until it loses focus, so the
// page never shifts under the person typing.
import { loadFoods } from './usda.js';
import { initAnalyzer } from './analyze.js';
import { initToday } from './today.js';
import { initTrends } from './trends.js';
import { initWeight } from './weight.js';
import { initBodyFat, currentBodyFat } from './bodyfat.js';
import { initLifting } from './lifting.js';
import { initMonthCalendar } from './month-calendar.js';
import { initCalories, dayDoc, dayTotals } from './calories.js';
import { initWeekly } from './weekly.js';
import { initCardio } from './cardio.js';
import { initCoach } from './coach.js';
import { initProfile } from './profile.js';
import { initExperience } from './experience.js';
import { initTargets } from './targets.js';
import { initAccuracySettings } from './accuracy.js';
import { initAppearance, currentPrefs, render as renderAppearance } from './appearance.js';
import { openStore, initPlatformSettings, kind } from './platform.js';

const $ = id => document.getElementById(id);
const TABS = ['today', 'calories', 'lifting', 'progress', 'weight', 'calendar', 'coach', 'settings'];
// The views under Progress: the main navigation shows Progress as current for all three.
const PROGRESS = ['progress', 'weight', 'calendar'];
const TAB_KEY = 'liftrtrackr-tab';
const RESUME_MS = 3 * 36e5;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
const todayISO = () => iso(new Date());

const state = { date: todayISO(), store: null, tab: initialTab() };
let today = null, trends = null, monthCal = null, cardio = null, coach = null, weekly = null, analyzer = null, weight = null, bodyfat = null, lifting = null, calories = null, profile = null, experience = null, targets = null, accuracy = null, toastTimer = null, toasts = 0;
let renderQueued = false, pendingRender = false, knownToday = todayISO();

// A phone often drops the app between sets, so a recent visit picks up where it was; otherwise Today.
function initialTab() {
  const h = location.hash.slice(1);
  if (TABS.includes(h)) return h;
  try {
    const [t, at] = String(localStorage.getItem(TAB_KEY)).split('|');
    if (TABS.includes(t) && Date.now() - Number(at) < RESUME_MS) return t;
  } catch { /* ignore */ }
  return 'today';
}

/* ---------- helpers ---------- */

// A short message, with an optional action such as {label: 'Undo', run}. One with an action stays
// longer, and doesn't leave while its button has focus or the pointer is on it.
function toast(msg, action = null) {
  const el = $('toast'), btn = $('toast-act');
  toasts++;
  el.hidden = true;
  $('toast-text').textContent = msg;
  btn.hidden = !action;
  btn.textContent = action?.label || '';
  // Says it was undone, unless undoing had something to say itself (it failed).
  btn.onclick = action ? async () => { const n = toasts; await action.run(); if (toasts === n) toast('Undone'); } : null;
  setTimeout(() => { el.hidden = false; }, 20);
  const leave = () => {
    if (action && (el.contains(document.activeElement) || el.matches(':hover'))) toastTimer = setTimeout(leave, 1500);
    else el.hidden = true;
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(leave, action ? 7000 : 3800);
}

function saveError(e) {
  if (e?.code === 'not_ready') return 'Still opening your log. Try again in a moment.';
  if (e?.code === 'invalid_argument') return 'This page is view-only for you, so changes can’t be saved. Ask its owner for Contributor access.';
  if (e?.code === 'quota_exceeded') return 'Storage for this page is full. Delete some old entries, then try again.';
  if (e?.code === 'no_storage') return 'This browser isn’t letting LiftrTrackr save (private browsing?), so this change will be lost.';
  if (e?.code === 'local_full') return 'Your device refused to save. Free up some storage, then try again.';
  return 'Couldn’t save. Try again.';
}

const units = () => currentPrefs().units || state.store?.profile?.units || 'metric';
const isToday = () => state.date === todayISO();
const dateLabel = (short = false) => (isToday() ? 'today'
  : parseISO(state.date).toLocaleDateString(undefined, short ? { month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }));
const isTyping = el => !!el?.matches?.('input:not([type="radio"]):not([type="checkbox"]):not([type="file"]):not([type="button"]), textarea');

/* ---------- rendering ---------- */

function renderActive() {
  renderDate();
  renderAppearance();
  if (state.tab === 'today') today?.render();
  else if (state.tab === 'calories') calories?.render();
  else if (state.tab === 'progress') { trends?.render(); weekly?.render(); }
  else if (state.tab === 'weight') { weight?.render(); bodyfat?.render(); }
  else if (state.tab === 'lifting') { lifting?.render(); cardio?.render(); }
  else if (state.tab === 'calendar') monthCal?.render();
  else if (state.tab === 'coach') coach?.render();
  else { profile?.render(); experience?.render(); targets?.render(); accuracy?.render(); }
  analyzer?.refresh();
}

function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  // A timer, not requestAnimationFrame: rAF pauses in hidden or throttled frames and would strand the queue.
  setTimeout(() => {
    renderQueued = false;
    if (isTyping(document.activeElement)) { pendingRender = true; setTimeout(retryPending, 700); return; }
    renderActive();
  }, 30);
}

// Focus events don't fire in every embedding, so a held render also re-checks on a timer.
function retryPending() {
  if (!pendingRender) return;
  if (isTyping(document.activeElement)) { setTimeout(retryPending, 700); return; }
  pendingRender = false;
  document.body.classList.remove('typing');
  renderActive();
}

let syncTimer = null;
function onStoreChange({ error } = {}) {
  if (error) { toast('Your log stopped syncing. Reload the page to reconnect.'); return; }
  requestRender();
  // Weigh-ins that arrive from another device or a restored backup update the profile too (when on).
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncProfileWeight, 600);
}

/* ---------- tabs and date ---------- */

function setTab(tab, target) {
  if (!TABS.includes(tab)) return;
  if (state.tab === 'lifting' && tab !== 'lifting') lifting?.flush();
  state.tab = tab;
  document.body.dataset.tab = tab;
  for (const t of TABS) $(`view-${t}`).hidden = t !== tab;
  document.querySelectorAll('button[data-tab]').forEach(b => {
    const on = b.dataset.tab === tab || (b.dataset.tab === 'progress' && !b.closest('.subnav') && PROGRESS.includes(tab));
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  for (const [cls, id] of [['.date-slot', 'datebar'], ['.subnav-slot', 'progress-nav']]) {
    const slot = $(`view-${tab}`).querySelector(cls);
    if (slot) slot.append($(id));
    $(id).hidden = !slot;
  }
  try { localStorage.setItem(TAB_KEY, `${tab}|${Date.now()}`); } catch { /* ignore */ }
  renderActive();
  const el = target && $(target);
  if (el) el.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
}

function setDate(date) {
  if (state.tab === 'lifting') lifting?.flush();
  state.date = date > todayISO() ? todayISO() : date;
  analyzer?.refresh();
  renderActive();
}

function renderDate() {
  const d = parseISO(state.date);
  $('day-name').textContent = isToday() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'long' });
  $('day-date').textContent = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  $('day-next').disabled = isToday();
  $('day-today').setAttribute('aria-label', isToday() ? 'Today' : 'Back to today');
}

/* ---------- cross-module actions ---------- */

// A logged meal edited in the meal editor replaces the original, by id (re-added if it was deleted meanwhile).
async function onReplace(date, entry) {
  if (!state.store) throw { code: 'not_ready' };
  const day = dayDoc(state.store, date);
  const was = day.entries.find(e => e.id === entry.id);
  await state.store.saveDay(date, { date, entries: was ? day.entries.map(e => (e.id === entry.id ? entry : e)) : [...day.entries, entry] });
  return was && (() => onReplace(date, was).catch(e => toast(saveError(e))));
}

async function onLog(entry) {
  if (!state.store) throw { code: 'not_ready' };
  const date = state.date, day = dayDoc(state.store, date);
  await state.store.saveDay(date, { date, entries: [...day.entries, entry] });
  // Takes the meal back out: the undo in the message that confirms it.
  return () => state.store.saveDay(date, { date, entries: dayDoc(state.store, date).entries.filter(e => e.id !== entry.id) }).catch(e => toast(saveError(e)));
}

// Opens a tab on today's date (Today's buttons act on today, whatever day another tab was left on).
function openToday(tab, target) {
  if (state.date !== todayISO()) state.date = todayISO();
  setTab(tab, target);
}

// Left open past midnight, the app moves on to the new day if it was showing the old one.
function rollOver() {
  const now = todayISO();
  if (now === knownToday) return;
  const wasToday = state.date === knownToday;
  knownToday = now;
  if (wasToday) setDate(now); else renderActive();
}

// The most recent weigh-in by date, or null.
function latestWeighIn() {
  const list = (state.store?.weights?.entries || []).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.d) && x.kg > 0);
  return list.sort((a, b) => a.d.localeCompare(b.d)).at(-1) || null;
}

// With "Update from my weigh-ins" on (Settings → Your details; off by default), the profile weight, and
// so the maintenance estimate and calorie target, follow the most recent weigh-in. Returns that
// weigh-in when it changed the profile, else null.
async function syncProfileWeight() {
  const p = state.store?.profile, latest = latestWeighIn();
  if (!p?.autoWeight || !latest) return null;
  const kg = Math.round(latest.kg * 10) / 10;
  if (Math.abs((p.weightKg || 0) - kg) < 0.05) return null;
  try {
    const next = { ...p, weightKg: kg };
    await state.store.saveProfile(next);
    profile?.fill(next);
    return latest;
  } catch { return null; }
}

/* ---------- boot ---------- */

async function boot() {
  const store = () => state.store;
  const base = { store, toast, saveError, units, today: todayISO };
  initAppearance({ ...base, onUnits: () => { profile?.onUnits(); renderActive(); }, onLiftPrefs: renderActive });
  profile = initProfile({ ...base, syncWeight: syncProfileWeight });
  experience = initExperience(base);
  targets = initTargets({ ...base, measured: () => weight?.measured() });
  accuracy = initAccuracySettings(base);
  weight = initWeight({ ...base, onWeighIn: syncProfileWeight, intakeFor: d => dayTotals(dayDoc(state.store, d)).kcal, bodyFat: () => currentBodyFat(state.store, todayISO()) });
  bodyfat = initBodyFat(base);
  lifting = initLifting({ ...base, date: () => state.date, setDate });
  calories = initCalories({ ...base, date: () => state.date, setDate, measured: () => weight.measured(), goTo: setTab,
    editMeal: (d, e) => (analyzer ? analyzer.edit(d, e) : toast('The food tables are still loading. Try again in a moment.')) });
  weekly = initWeekly(base);
  trends = initTrends({ ...base, renderStrength: r => lifting.renderProgress(r) });
  today = initToday({ ...base, openToday, startWorkout: id => { openToday('lifting'); lifting.start(id); }, weighIn: kg => weight.save(todayISO(), kg) });
  cardio = initCardio({ ...base, date: () => state.date });
  coach = initCoach(base);
  monthCal = initMonthCalendar({ ...base, date: () => state.date, setDate, goTo: setTab });
  initPlatformSettings({ ...base, onRestore: () => { if (state.store?.profile) profile.fill(state.store.profile); renderActive(); } });

  // Folded cards remember being open on this device.
  document.querySelectorAll('details[data-fold]').forEach(d => {
    const key = `liftrtrackr-fold-${d.dataset.fold}`;
    try { if (localStorage.getItem(key) === '1') d.open = true; } catch { /* storage blocked */ }
    d.addEventListener('toggle', () => { try { localStorage.setItem(key, d.open ? '1' : '0'); } catch { /* storage blocked */ } });
  });
  document.addEventListener('click', e => {
    const tab = e.target.closest('button[data-tab]');
    if (tab) return setTab(tab.dataset.tab);
    const go = e.target.closest('[data-goto]');
    if (go) setTab(go.dataset.goto, go.dataset.anchor || (go.dataset.goto === 'settings' ? 'profile' : null));
  });
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TABS.includes(h) && h !== state.tab) setTab(h); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rollOver(); });
  $('day-prev').addEventListener('click', () => setDate(addDays(state.date, -1)));
  $('day-next').addEventListener('click', () => setDate(addDays(state.date, 1)));
  $('day-today').addEventListener('click', () => setDate(todayISO()));

  // A field stops being marked wrong as soon as it's edited.
  document.addEventListener('input', e => e.target.removeAttribute?.('aria-invalid'));
  // Keyboard up: hide the dock so it can't ride above the keyboard, and hold re-renders until done.
  document.addEventListener('focusin', e => { if (isTyping(e.target)) document.body.classList.add('typing'); });
  document.addEventListener('focusout', () => setTimeout(() => {
    if (isTyping(document.activeElement)) return;
    document.body.classList.remove('typing');
    if (pendingRender) { pendingRender = false; renderActive(); }
  }, 60));
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--dock-h', `${Math.round(e.borderBoxSize?.[0]?.blockSize ?? e.target.offsetHeight)}px`)).observe($('dock'));

  setTab(state.tab);
  // The log and the food tables load side by side; the log shows as soon as it's ready.
  const foodsP = loadFoods();
  foodsP.catch(() => { /* reported below */ });
  state.store = await openStore(onStoreChange);
  if (state.store.kind === 'memory' || (kind === 'claude' && state.store.kind === 'local')) {
    $('store-note-text').textContent = state.store.kind === 'memory'
      ? 'This browser isn’t letting LiftrTrackr save (private browsing?). Anything you log now is lost when you close it.'
      : 'Saved in this browser only. Open this page on claude.ai while signed in to keep your log with your account.';
    $('store-note').hidden = false;
  }
  renderActive();
  try {
    const n = await foodsP;
    $('food-count').textContent = `${n.toLocaleString()} foods are bundled with this app.`;
    analyzer = initAnalyzer({ onLog, onReplace, dateLabel, toast, saveError, store: () => state.store });
  } catch (e) {
    $('analyze-error-text').textContent = `${e.message || 'The food tables did not load.'} Reload to try again.`;
    $('analyze-error').hidden = false;
    $('capture').hidden = true;
  }
  renderActive();
}

boot();
