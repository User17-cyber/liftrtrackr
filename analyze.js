// Photo → foods. Claude identifies each food and searches the bundled food tables with a page tool;
// the page computes every nutrient value. platform.js decides how Claude is reached: the viewer's own
// Claude plan on claude.ai, or the API key saved on this device in the installed app.
import { getFood, getPortions, sumNutrients } from './usda.js';
import { finderList, openFinder, addPackaged } from './finder.js';
import { itemNutrients, itemHtml, macroLine, totalsHtml, addonsHtml, warningsHtml, statusHtml, basisText } from './meal-view.js';
import { promptContext, personalContext, accuracyPrefs, applyCalibration, recordCorrections, mergeEstimates } from './accuracy.js';
import { analyzeMeal, canSearchWeb, aiReady } from './platform.js';
import { SETTINGS_CODES, errorText } from './analyze-errors.js';
import { buildPrompt, buildLookupPrompt, buildRefinePrompt, searchTool, packagedTools, normalize, applyStated, statedCalories } from './food-ai.js';
import { describeMeal, mergeRefined } from './refine.js';
import { initQuickAdd } from './quick-add.js';
import { initPhotos, getPhotos, clearPhotos, renderPhotos, photosHtml, wirePhotoControls } from './photos.js';
import { fromLogged, toLogged, roundN, amountState } from './meal-edit.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
// 0 g is allowed: a food that was planned but not eaten.
const clampG = g => Math.min(3000, Math.max(0, Math.round(g)));
const stepFor = g => (g < 30 ? 5 : g < 200 ? 10 : 25);
export const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

// A refine with new photos and nothing typed.
const PHOTO_CORRECTION = 'I added photos of this meal. Use them to check each food and its amount, and change only what the photos show differently.';

let shownPhotos = -1;
let opts, result = null, ctl = null, timer = null, t0 = 0, running = false, describing = false, mealChoice = 'lunch';

export function defaultMeal(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 10.5 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : h < 22 ? 'dinner' : 'snack';
}

export function initAnalyzer(options) {
  opts = options;
  initPhotos({
    showError, hideError, active: () => !$('capture').hidden || !!result,
    onChange() {
      // Photos added while reviewing are for refining; the first is the meal's picture.
      if (result) { syncResultPhoto(); renderResultPhotos(); }
      renderCapture();
    },
  });
  $('meal-note').addEventListener('input', renderCapture);
  $('describe-btn').addEventListener('click', () => { describing = true; renderCapture(); $('meal-note').focus({ preventScroll: true }); });
  $('capture-back').addEventListener('click', () => { hideError(); resetIdle(); $('describe-btn').focus({ preventScroll: true }); });
  $('analyze-btn').addEventListener('click', analyze);
  $('stop-btn').addEventListener('click', () => ctl?.abort());
  $('manual-btn').addEventListener('click', startManual);
  $('actionbar').addEventListener('click', onBarClick);
  $('actionbar').addEventListener('change', e => { if (e.target.id === 'ab-meal') setMeal(e.target.value); });
  wireResult();
  wirePhotoControls($('result'));
  const quick = initQuickAdd({ ...options, meals: MEALS, defaultMeal, thumb: () => photo()?.thumb || null, done: resetIdle });
  $('capture').inert = false;
  renderCapture();
  return {
    refresh() { renderCapture(); quick.refresh(); const b = $('r-log'); if (b) b.textContent = logLabel(); },
    edit: editEntry,
  };
}

/* ---------- photos and description ---------- */

// The meal photo (the first one); extra photos are another angle or what was left (see photos.js).
const photo = () => getPhotos()[0] || null;

function renderCapture() {
  const n = getPhotos().length, composing = n > 0 || describing, note = $('meal-note'), first = composing && $('analyze-row').hidden;
  if (n !== shownPhotos) { shownPhotos = n; renderPhotos(); }
  $('ways').hidden = composing;
  $('fav-strip').classList.toggle('off', composing);
  $('note-wrap').hidden = $('analyze-row').hidden = !composing;
  $('meal-note-l').innerHTML = n ? 'Details the photo can’t show <span class="opt">(optional)</span>' : 'What did you eat?';
  note.placeholder = n ? 'Cooked in 1 tbsp olive oil, ate about half' : '2 eggs, 2 slices of sourdough with butter, a banana';
  $('meal-note-hint').textContent = n ? 'A slight angle with a fork or hand in view helps judge size.' : 'Amounts make the estimate closer. You check every food before it’s logged.';
  // Without a key, searching is the way in that works right now, so it leads instead.
  $('ai-key-note').hidden = aiReady();
  $('dropzone').classList.toggle('way-lead', aiReady());
  $('manual-btn').classList.toggle('way-lead', !aiReady());
  $('analyze-btn').disabled = !n && !note.value.trim();
  $('analyze-btn').textContent = n > 1 ? `Estimate from ${n} photos` : n ? 'Estimate from photo' : 'Estimate calories';
  if (first && n) $('analyze-row').scrollIntoView({ block: 'nearest' });
  renderBar();
}

/* ---------- action bar (phones and tablets) ---------- */

function renderBar() {
  const bar = $('actionbar');
  let html;
  if (running) {
    html = `<span class="ab-status"><span class="spinner" aria-hidden="true"></span><span>Analyzing <span id="ab-time" class="num muted">${$('progress-time').textContent}</span></span></span><button type="button" class="btn btn-plain btn-sm" data-ab="stop">Stop</button>`;
  } else if (result) {
    const kcal = sumNutrients(result.items.map(itemNutrients)).kcal;
    html = `<label class="visually-hidden" for="ab-meal">Meal</label><select id="ab-meal">${mealOptions()}</select>
      <button type="button" class="btn btn-primary ab-main" data-ab="log" ${result.items.length ? '' : 'disabled'}>${result.editing ? 'Save' : opts.dateLabel(true) === 'today' ? 'Add' : `Add to ${esc(opts.dateLabel(true))},`} ${fmt(kcal)} kcal</button>`;
  } else {
    html = '';
  }
  bar.hidden = !html;
  const key = running ? 'run' : html.replace(/ id="ab-time"[^<]*<\/span>/, '');
  if (bar.dataset.key === key) return;
  bar.dataset.key = key;
  bar.innerHTML = html ? `<div class="ab-inner">${html}</div>` : '';
}

async function onBarClick(e) {
  const b = e.target.closest('[data-ab]');
  if (!b) return;
  if (b.dataset.ab === 'stop') ctl?.abort();
  else if (b.dataset.ab === 'log') await logResult(b);
}

const mealOptions = () => Object.entries(MEALS).map(([k, v]) => `<option value="${k}" ${k === mealChoice ? 'selected' : ''}>${v}</option>`).join('');
function setMeal(v) {
  mealChoice = MEALS[v] ? v : mealChoice;
  for (const id of ['r-meal', 'ab-meal']) { const s = $(id); if (s) s.value = mealChoice; }
}

/* ---------- Claude ---------- */

async function analyze() {
  const note = $('meal-note').value.trim().slice(0, 600);
  const shots = getPhotos();
  if ((!shots.length && !note) || running) return;
  hideError();
  ctl = new AbortController();
  startProgress(shots.length ? `Claude is looking at your plate${shots.length > 1 ? ` (${shots.length} photos)` : ''}` : 'Claude is reading your description');
  try {
    const store = opts.store(), thorough = !!accuracyPrefs(store).thorough;
    const roles = shots.map(p => p.role), context = [promptContext(store), personalContext(store)].filter(Boolean).join('\n');
    const pass = (n, onStep) => analyzeMeal({
      buildPrompt: caps => buildPrompt(note, roles, caps, context), imageBlobs: shots.map(p => p.blob),
      search: searchTool(onStep), extraTools: packagedTools(onStep), signal: ctl.signal, onStep, thorough, pass: n,
    });
    // Thorough: two independent estimates, combined (see mergeEstimates).
    const outs = await Promise.all(thorough ? [pass(1, addStep), pass(2, step => addStep(`Second look: ${step}`))] : [pass(1, addStep)]);
    let r = normalize(outs[0].reply);
    if (outs[1]) r = mergeEstimates(r, normalize(outs[1].reply));
    r.items = applyCalibration(store, r.items).map(it => ({ ...it, est: true }));
    // Safety net: one calorie figure in the description and one food means that food has those calories.
    const fromNote = statedCalories(note);
    if (fromNote != null && r.items.length === 1 && r.items[0].custom?.origin !== 'stated') r.items[0] = applyStated(r.items[0], { kcal: fromNote });
    if (!r.items.length) {
      showError(`Claude didn't find food or drink to log.${r.notes ? ' ' + r.notes : ''} Try another photo, or add details in the text box.`);
      return;
    }
    mealChoice = defaultMeal();
    const usd = outs.reduce((a, o) => a + (o.usd || 0), 0) || undefined;
    result = { ...r, usd, webUnavailable: outs.some(o => o.webUnavailable), passes: outs.length, note, source: shots.length ? 'photo' : 'text', thumb: photo()?.thumb || null, photoUrl: photo()?.url || null };
    renderResult(true);
  } catch (e) {
    if (e?.code !== 'cancelled') showError(errorText(e) || `Something went wrong reaching Claude${e?.message ? ` (${e.message})` : ''}. Try again in a moment.`, SETTINGS_CODES.has(e?.code));
  } finally {
    stopProgress();
  }
}

// Sends the person's correction, with the meal as it stands and the photos, and swaps in Claude's
// updated estimate. Only what the correction concerns should change (see refine.js).
async function refine(correction) {
  if (running || !result) return;
  const store = opts.store(), shots = getPhotos(), before = sumNutrients(result.items.map(itemNutrients)).kcal;
  hideError();
  ctl = new AbortController();
  startProgress('Claude is refining the estimate');
  $('result').inert = true;
  try {
    const context = [promptContext(store), personalContext(store)].filter(Boolean).join('\n');
    const current = describeMeal(result.items, itemNutrients);
    const out = await analyzeMeal({
      buildPrompt: caps => buildRefinePrompt({ correction, note: result.note, roles: shots.map(p => p.role), current, context }, caps),
      imageBlobs: shots.map(p => p.blob), search: searchTool(addStep), extraTools: packagedTools(addStep), signal: ctl.signal, onStep: addStep,
      thorough: !!accuracyPrefs(store).thorough, pass: 2,
    });
    const r = mergeRefined(result.items, out.reply, store, correction);
    if (!r.items.length) { showError('Claude’s refined estimate came back empty, so nothing was changed. Try saying it another way.'); return; }
    r.items = r.items.map(it => (it.manual ? it : { ...it, est: true }));
    result = { ...result, ...r, title: result.title || r.title, usd: (result.usd || 0) + (out.usd || 0) || undefined, refined: (result.refined || 0) + 1 };
    renderResult();
    const after = sumNutrients(result.items.map(itemNutrients)).kcal;
    opts.toast(`Refined: ${fmt(before)} → ${fmt(after)} kcal`);
  } catch (e) {
    if (e?.code !== 'cancelled') showError(errorText(e) || `Something went wrong reaching Claude${e?.message ? ` (${e.message})` : ''}. Your estimate is unchanged.`, SETTINGS_CODES.has(e?.code));
  } finally {
    $('result').inert = false;
    stopProgress();
  }
}

function startProgress(title) {
  running = true;
  $('progress').hidden = false;
  $('progress-steps').innerHTML = '';
  $('capture').inert = true;
  setTitle(title);
  const n = getPhotos().length;
  addStep(n ? `Sent ${n > 1 ? `${n} photos` : 'the photo'} to Claude` : 'Sent the description to Claude');
  t0 = Date.now();
  const tick = () => {
    const s = Math.floor((Date.now() - t0) / 1000), txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('progress-time').textContent = txt;
    const ab = $('ab-time'); if (ab) ab.textContent = txt;
  };
  tick();
  timer = setInterval(tick, 1000);
  renderBar();
}
function stopProgress() { running = false; clearInterval(timer); $('progress').hidden = true; $('capture').inert = false; renderBar(); }
function setTitle(t) { $('progress-title').textContent = t; }
function addStep(t) { const li = document.createElement('li'); li.textContent = t; $('progress-steps').append(li); }
function showError(msg, settingsLink = false) {
  $('analyze-error-text').textContent = msg;
  $('analyze-error-link').hidden = !settingsLink;
  $('analyze-error').hidden = false;
}
function hideError() { $('analyze-error').hidden = true; }

/* ---------- result editor ---------- */

function startManual() {
  hideError();
  mealChoice = defaultMeal();
  result = { title: '', items: [], notes: '', source: 'manual', thumb: photo()?.thumb || null, photoUrl: photo()?.url || null };
  renderResult(true);
  openFinder($('r-add-finder'), '');
}

// A logged meal back in the editor, to change it or refine it with new photos; saving replaces it.
function editEntry(date, entry) {
  if (running) return opts.toast('Wait for Claude to finish first.');
  if (result && !result.editing && result.items.length) return opts.toast('Log or discard the meal you’re reviewing first.');
  hideError();
  clearPhotos();
  $('meal-note').value = '';
  describing = false;
  mealChoice = MEALS[entry.meal] ? entry.meal : defaultMeal();
  result = {
    title: entry.title || '', items: (entry.items || []).map(fromLogged), addons: [], notes: '', note: '',
    source: entry.source || 'manual', thumb: entry.thumb || null, photoUrl: null,
    editing: { id: entry.id, date, at: entry.at, thumb: entry.thumb || null },
  };
  renderResult(true);
  $('result').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

const logLabel = () => (result?.editing ? 'Save changes' : `Add to ${opts.dateLabel()}`);

function syncResultPhoto() {
  result.thumb = photo()?.thumb || result.editing?.thumb || null;
  result.photoUrl = photo()?.url || null;
}

const resultPhotosHtml = () => photosHtml('r-photo-input', result.editing
  ? 'Add photos of this meal, then tap Refine to update the estimate.'
  : result.source === 'manual' ? 'A photo becomes this meal’s picture.' : 'Another angle or a photo after eating, then tap Refine.');
const photosSlot = () => `<div id="r-photos" class="photo-preview">${resultPhotosHtml()}</div>`;
function renderResultPhotos() { const el = $('r-photos'); if (el) el.innerHTML = resultPhotosHtml(); }

// Back to the empty capture state after logging or discarding.
function resetIdle() {
  result = null;
  clearPhotos();
  $('meal-note').value = '';
  describing = false;
  renderCapture();
  renderResult();
}

function renderResult(reveal = false) {
  const el = $('result');
  $('capture').hidden = !!result;
  el.className = `result${reveal ? ' reveal' : ''}`;
  if (!result) { el.innerHTML = ''; renderBar(); return; }
  el.innerHTML = `<div class="result-grid">
      <div class="result-main">
        ${getPhotos().length ? photosSlot() : ''}
        <input type="file" id="r-photo-input" data-photos accept="image/*" multiple class="visually-hidden">
        <div><label class="field-label" for="r-title">Meal name</label>
          <input type="text" id="r-title" class="title-input" value="${esc(result.title)}" maxlength="80" placeholder="Salmon, rice and greens"></div>
        ${result.items.some(it => amountState(it) === 'est') && !result.editing ? '<p class="fine r-lead">Claude recognized these foods. Portions are estimates until you confirm or change them.</p>' : ''}
        <div class="items" id="r-items">${renderItems()}</div>
        <div id="r-addons">${addonsHtml(result)}</div>
        <button type="button" class="btn btn-tinted btn-sm add-food" id="r-add"><span class="af-add">Add a food</span><span class="af-close">Close search</span></button>
        <div id="r-add-finder"></div>
        ${result.source !== 'manual' || result.editing ? `<form class="refine" id="r-refine" novalidate>
          <label class="field-label" for="r-fix">Something off? Tell Claude what to fix</label>
          <div class="refine-row"><input type="text" id="r-fix" maxlength="300" autocomplete="off" placeholder="Brown rice, and less of it · no sauce" enterkeyhint="send"><button type="submit" class="btn btn-tinted btn-sm">Refine</button></div>
        </form>` : ''}
        ${getPhotos().length ? '' : photosSlot()}
        ${result.notes || result.usd || result.refined || result.passes > 1 ? `<p class="ai-notes">${esc(result.notes)}${result.webUnavailable ? ' Web search is turned off for your Anthropic organization, so brand-name foods came from labels or the food databases.' : ''}${result.passes > 1 ? ' Two independent estimates were combined.' : ''}${result.refined ? ` Refined ${result.refined === 1 ? 'once' : `${result.refined} times`} from your corrections.` : ''}${result.usd ? ` Analysis cost about ${result.usd < 0.01 ? 'under 1¢' : `${Math.round(result.usd * 100)}¢`} on your Anthropic account.` : ''}</p>` : ''}
      </div>
      <div id="r-totals">${totalsHtml(result)}</div>
      <div class="result-actions">
        <label class="visually-hidden" for="r-meal">Meal</label>
        <select id="r-meal" class="flow-primary">${mealOptions()}</select>
        <button type="button" class="btn btn-primary flow-primary" id="r-log">${esc(logLabel())}</button>
        <button type="button" class="btn btn-plain" id="r-discard">${result.editing ? 'Cancel' : 'Discard'}</button>
      </div>
    </div>`;
  renderBar();
  if (reveal) el.scrollIntoView({ block: 'nearest' });
}

function renderItems() {
  return result.items.length
    ? result.items.map(itemHtml).join('')
    : '<p class="empty">No foods yet. Search below to add one.</p>';
}

function refreshItems() {
  $('r-items').innerHTML = renderItems();
  $('r-addons').innerHTML = addonsHtml(result);
  $('r-totals').innerHTML = totalsHtml(result);
  renderBar();
}

// Redraws one food's figures in place. `typing`: its weight is being typed, so that field is left alone.
function refreshRow(row, typing = false) {
  const it = result.items[Number(row.dataset.i)], n = itemNutrients(it);
  if (!typing) row.querySelector('.grams').value = it.grams;
  const kIn = row.querySelector('.kcal-in');
  if (document.activeElement !== kIn) kIn.value = Math.round(n.kcal);
  row.querySelector('.macros-line').textContent = macroLine(n);
  row.querySelector('.item-warns').innerHTML = warningsHtml(it);
  row.querySelector('.item-status').innerHTML = statusHtml(it);
  row.querySelector('.item-basis').textContent = basisText(it);
  $('r-totals').innerHTML = totalsHtml(result);
  renderBar();
}

// A food the person typed that the tables may not carry: ask Claude (with USDA Branded Foods and web
// search in the installed app).
async function lookupFood(btn, row) {
  const q = btn.closest('.finder').querySelector('.finder-q').value.trim().slice(0, 120);
  const li = btn.closest('li');
  if (!q || !li) return;
  li.innerHTML = `<span class="lookup-wait"><span class="spinner" aria-hidden="true"></span>${canSearchWeb() ? 'Searching the web…' : 'Asking Claude…'}</span>`;
  try {
    const { reply } = await analyzeMeal({ buildPrompt: caps => buildLookupPrompt(q, caps), imageBlobs: [], search: searchTool(), extraTools: packagedTools(), signal: new AbortController().signal });
    let item = normalize({ title: q, items: Array.isArray(reply?.items) ? reply.items.slice(0, 1) : [] }).items[0];
    const fromQuery = statedCalories(q);
    if (item && fromQuery != null && item.custom?.origin !== 'stated') item = applyStated(item, { kcal: fromQuery });
    if (!item) throw { code: 'not_found' };
    if (row) {
      const cur = result.items[row.dataset.i];
      result.items[row.dataset.i] = { ...item, label: cur.label || item.label, grams: cur.grams };
    } else {
      result.items.push(item);
      $('r-add-finder').innerHTML = '';
    }
    refreshItems();
  } catch (e) {
    if (!li.isConnected) return;
    li.innerHTML = `<span class="muted">${esc(e?.code === 'not_found' ? 'Couldn’t find reliable nutrition facts for that. Try the exact product name, or pick a database match.' : errorText(e) || 'The lookup failed. Try again.')}</span>`;
  }
}

function wireResult() {
  const el = $('result');
  el.addEventListener('input', e => {
    const t = e.target, row = t.closest('.item');
    if (t.id === 'r-title') result.title = t.value;
    else if (t.classList.contains('item-name')) result.items[row.dataset.i].label = t.value;
    else if (t.classList.contains('grams')) {
      const g = Number(t.value);
      if (t.value !== '' && g >= 0) {
        // A typed weight is taken as measured: Claude's range no longer applies.
        const it = result.items[row.dataset.i];
        it.grams = clampG(g);
        it.range = null;
        it.manual = true;
        refreshRow(row, true);
      }
    } else if (t.classList.contains('finder-q')) {
      const list = t.closest('.finder').querySelector('.finder-list');
      list.innerHTML = finderList(t.value);
      addPackaged(list, t.value);
    }
  });
  el.addEventListener('submit', e => {
    if (e.target.id !== 'r-refine') return;
    e.preventDefault();
    const text = $('r-fix').value.trim().slice(0, 300) || (getPhotos().length ? PHOTO_CORRECTION : '');
    if (text) { $('r-fix').blur(); refine(text); } else $('r-fix').focus();
  });
  el.addEventListener('change', e => {
    const t = e.target, row = t.closest('.item');
    if (t.id === 'r-meal') setMeal(t.value);
    else if (t.classList.contains('kcal-in')) {
      // Typed calories win: the food keeps its proportions, scaled to the stated number.
      const v = Number(t.value);
      if (t.value !== '' && v >= 0 && v <= 20000) { result.items[row.dataset.i] = { ...applyStated(result.items[row.dataset.i], { kcal: v }), manual: true }; refreshItems(); }
      else t.value = Math.round(itemNutrients(result.items[row.dataset.i]).kcal);
    }
    else if (t.classList.contains('portion') && t.value) {
      result.items[row.dataset.i].grams = clampG(Number(t.value));
      result.items[row.dataset.i].range = null;
      result.items[row.dataset.i].manual = true;
      t.value = '';
      refreshRow(row);
    } else if (t.classList.contains('grams')) t.value = result.items[row.dataset.i].grams;
  });
  el.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    const row = t.closest('.item');
    if (t.classList.contains('step')) {
      const it = result.items[row.dataset.i], d = Number(t.dataset.dir);
      const s = stepFor(d > 0 ? it.grams : it.grams - 1);
      it.grams = clampG(d > 0 ? Math.floor(it.grams / s) * s + s : Math.ceil(it.grams / s) * s - s);
      it.manual = true;
      it.range = null;
      refreshRow(row);
    } else if ('confirm' in t.dataset) {
      Object.assign(result.items[row.dataset.i], { manual: true, range: null });
      refreshRow(row);
      row.querySelector('.grams').focus({ preventScroll: true });
    } else if (t.classList.contains('remove-btn')) {
      const r = result, i = Number(row.dataset.i), [gone] = r.items.splice(i, 1);
      refreshItems();
      opts.toast(`${gone.label || 'Food'} removed`, { label: 'Undo', run: () => { if (result === r) { r.items.splice(i, 0, gone); refreshItems(); } } });
    }
    else if (t.classList.contains('change')) {
      const open = row.querySelector('.finder-slot');
      if (open) open.remove(); else { row.insertAdjacentHTML('beforeend', '<div class="finder-slot"></div>'); openFinder(row.lastElementChild, result.items[row.dataset.i].label); }
    } else if (t.id === 'r-add') {
      const slot = $('r-add-finder');
      if (slot.firstChild) slot.innerHTML = ''; else openFinder(slot, '');
    } else if (t.dataset.lookup) {
      await lookupFood(t, row);
    } else if (t.dataset.fdc) {
      const food = getFood(t.dataset.fdc);
      if (row) {
        result.items[row.dataset.i] = { ...result.items[row.dataset.i], fdcId: food.id, custom: null, confidence: null, basis: '' };
      } else {
        const p = getPortions(food.id).find(x => x.label.startsWith('typical')) || getPortions(food.id)[0];
        result.items.push({ label: food.desc.slice(0, 80), fdcId: food.id, grams: clampG(p?.g || 100), basis: p ? `Started at ${p.label.startsWith('typical') ? 'the typical serving' : `the portion ${p.label}`}` : 'Started at 100 g', confidence: null });
        $('r-add-finder').innerHTML = '';
      }
      refreshItems();
    } else if (t.dataset.size) {
      // A size question answered: that amount, as stated by the person, replaces the estimate.
      const it = result.items[row.dataset.i];
      it.grams = clampG(Number(t.dataset.size));
      it.range = null;
      it.manual = true;
      it.confidence = 'high';
      it.basis = `You chose ${t.dataset.label} (${it.grams} g).`;
      refreshItems();
    } else if (t.dataset.addon != null) {
      // "Did you add…?" answered yes: the suggested food joins the meal.
      const [a] = result.addons.splice(Number(t.dataset.addon), 1);
      if (a) result.items.push({ label: a.label, fdcId: a.fdcId, grams: a.grams, basis: a.question.replace(/\?$/, ': yes'), confidence: 'medium', est: true });
      refreshItems();
    } else if (t.id === 'r-discard') {
      resetIdle();
    } else if (t.id === 'r-log') {
      await logResult(t);
    }
  });
}

async function logResult(btn) {
  if (!result?.items.length) return opts.toast('Add at least one food before logging.');
  const items = result.items.map(toLogged), ed = result.editing;
  const totals = roundN(sumNutrients(items.map(i => i.n)));
  const entry = {
    id: ed?.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    meal: mealChoice, at: ed?.at || new Date().toISOString(),
    title: (result.title || items.slice(0, 3).map(i => i.label).join(', ')).trim().slice(0, 80),
    thumb: result.thumb || null, source: result.source, items, totals,
  };
  const reviewed = result.items.slice();
  btn.disabled = true;
  try {
    const undo = await (ed ? opts.onReplace(ed.date, entry) : opts.onLog(entry));
    opts.toast(`${ed ? 'Updated' : 'Logged'} ${MEALS[entry.meal].toLowerCase()}: ${fmt(totals.kcal)} kcal`, undo && { label: 'Undo', run: undo });
    // How the weights were corrected teaches future estimates (see accuracy.js).
    recordCorrections(opts.store(), reviewed);
    resetIdle();
  } catch (e) {
    opts.toast(opts.saveError(e));
    btn.disabled = false;
  }
}
