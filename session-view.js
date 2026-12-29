// The HTML of a workout: the set rows being logged, the end of the session and its summary once done.
// lifting.js owns the data and the events; `v` carries what these need from it: unit(), toU(kg),
// wfmt(kg), wNum(kg), dateShort(iso) and rir (whether the reps-in-reserve box shows).
import { ICON } from './ui.js';
import { isAssisted } from './progression.js';
import { restLabel } from './rest-timer.js';
import { sessionVolume } from './improvements.js';
import { NOTE_MAX, isLogged, logged } from './workout.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// Sets in the shortest readable form, grouped by weight: "60 kg × 8, 8, 7 · 55 kg × 10".
export function setsShort(sets, v, assisted) {
  const groups = [];
  for (const s of sets.filter(isLogged)) {
    const g = groups[groups.length - 1];
    if (g && g.kg === s.kg) g.reps.push(s.reps); else groups.push({ kg: s.kg, reps: [s.reps] });
  }
  return groups.map(g => (g.kg > 0 ? `${v.wfmt(g.kg)}${assisted ? ' help' : ''} × ${g.reps.join(', ')}` : `${g.reps.join(', ')} reps`)).join(' · ');
}

// `ph`: the gray suggestion (the aim, or last time's set). The check logs the row: what's typed, or the
// suggestion as it stands. A row with reps typed but not checked yet (ok: false) is saved all the same.
function setHtml(s, j, ph, v, assisted) {
  const u = v.unit(), on = isLogged(s) && s.ok !== false, w = s.kg > 0 ? s.kg : ph?.kg, r = s.reps || ph?.reps;
  const what = r > 0 ? `${w > 0 ? `${v.wfmt(w)} × ` : ''}${r} reps` : '';
  return `<div class="set${on ? ' is-on' : ''}" data-s="${j}">
    <span class="set-n">${j + 1}</span>
    <span class="set-f"><input type="number" class="set-w" inputmode="decimal" enterkeyhint="next" step="any" min="0" value="${s.kg > 0 ? v.wNum(s.kg) : ''}" placeholder="${ph?.kg > 0 ? v.wNum(ph.kg) : '0'}"${ph?.kg > 0 ? ` data-kg="${ph.kg}"` : ''} aria-label="Set ${j + 1} ${assisted ? 'assistance' : 'weight'} in ${u}"><span class="u">${u}</span></span>
    <span class="set-f"><input type="number" class="set-r" inputmode="numeric" enterkeyhint="${v.rir ? 'next' : 'done'}" step="1" min="0" value="${s.reps > 0 ? s.reps : ''}" placeholder="${ph?.reps || ''}" aria-label="Set ${j + 1} reps"><span class="u">reps</span></span>
    ${v.rir ? `<span class="set-f"><input type="number" class="set-rir" inputmode="numeric" enterkeyhint="done" step="1" min="0" max="10" value="${s.rir ?? ''}" placeholder="–" aria-label="Set ${j + 1} reps in reserve"><span class="u">RIR</span></span>` : ''}
    <button type="button" class="set-ok" data-act="ok" aria-pressed="${on}" aria-label="${on ? `Set ${j + 1} logged${what ? `, ${what}` : ''}. Clear it` : `Log set ${j + 1}${what ? `, ${what}` : ''}`}">${ICON.check}</button>
  </div>`;
}

export const countHtml = ex => `${ex.sets.filter(isLogged).length}/${ex.sets.length}<span class="visually-hidden"> sets logged</span>`;

// One exercise. `m`: {last, aim, why, plan, hintFor(j), best, win, noteOpen}.
export function exHtml(ex, i, m, v) {
  const assisted = isAssisted(ex.name);
  const lastRir = v.rir && m.last?.ex.sets.some(s => s.rir != null) ? ` · RIR ${m.last.ex.sets.filter(isLogged).map(s => s.rir ?? '–').join(', ')}` : '';
  return `<section class="lx" data-x="${i}" aria-label="${esc(ex.name)}">
    <div class="lx-head">
      <input type="text" class="lx-name" list="lift-names" value="${esc(ex.name)}" maxlength="60" aria-label="Exercise name">
      <span class="lx-count">${countHtml(ex)}</span>
      <button type="button" class="remove-btn" data-act="rm-ex" aria-label="Remove ${esc(ex.name)}">${ICON.x}</button>
    </div>
    <div class="lx-refs">
      ${m.last ? `<p><span>Last, ${esc(v.dateShort(m.last.date))}</span> ${esc(setsShort(m.last.ex.sets, v, assisted))}${esc(lastRir)}</p>` : ''}
      ${m.aim ? `<details class="lx-next"><summary><span>Aim</span> <b>${esc(m.aim)}</b> <span class="lx-why">Why?</span></summary><p>${esc(m.why)}</p></details>` : ''}
      ${m.plan ? `<p><span>Plan</span> ${esc(m.plan)}</p>` : ''}
      ${m.last?.ex.note ? `<p><span>Last note</span> ${esc(m.last.ex.note)}</p>` : ''}
    </div>
    <div class="sets${v.rir ? ' has-rir' : ''}">${ex.sets.map((s, j) => setHtml(s, j, m.hintFor(j), v, assisted)).join('')}</div>
    <div class="lx-sum"><p class="lx-win" aria-live="polite">${esc(m.win)}</p><span class="lx-best">${esc(m.best)}</span></div>
    <div class="lx-foot">
      <button type="button" class="btn btn-plain btn-sm" data-act="add-set" aria-label="Add a set">+ Set</button>
      ${ex.sets.length > 1 ? '<button type="button" class="btn btn-plain btn-sm" data-act="rm-set" aria-label="Remove the last set">− Set</button>' : ''}
      ${ex.note || m.noteOpen ? '' : '<button type="button" class="btn btn-plain btn-sm" data-act="note">Note</button>'}
      <button type="button" class="btn btn-plain btn-sm" data-act="rest">${restLabel()}</button>
    </div>
    ${ex.note || m.noteOpen ? `<div class="field lx-note"><label for="lxn-${i}">Note for ${esc(ex.name)}</label><textarea id="lxn-${i}" class="ex-note" rows="2" maxlength="${NOTE_MAX}" placeholder="Seat 4, slower on the way down">${esc(ex.note || '')}</textarea></div>` : ''}
  </section>`;
}

export const dayChips = (days, id) => `<div class="day-chips" role="group" aria-label="Workout day">${days.map(d => `<button type="button" class="day-chip" data-act="switch-day" data-day="${esc(d.id)}" aria-pressed="${d.id === id}">${esc(d.name)}</button>`).join('')}</div>`;

// Under the exercises: how far along the workout is, its note, finishing it, and the rarer actions.
export function endHtml(draft, days, v, open) {
  const all = draft.exercises.reduce((a, x) => a + x.sets.length, 0), n = draft.exercises.reduce((a, x) => a + x.sets.filter(isLogged).length, 0);
  return `<div class="lift-end">
    <p class="lift-total" aria-live="polite">${totalLine(draft, v)}</p>
    <div class="field"><label for="lift-note">Workout note <span class="muted">(optional)</span></label><textarea id="lift-note" rows="2" maxlength="${NOTE_MAX}" placeholder="Slept badly, cut the last set">${esc(draft.note || '')}</textarea></div>
    <button type="button" class="btn ${n && n >= all ? 'btn-primary' : 'btn-tinted'} btn-block" data-act="finish" ${n ? '' : 'disabled'}>Finish workout</button>
    <details class="disclose" id="lift-more"${open ? ' open' : ''}>
      <summary>${ICON.chevron}Change or clear this workout</summary>
      <div class="lift-more">${days.length && n ? `<p class="fine">Switching day keeps the exercises you’ve logged.</p>${dayChips(days, draft.day?.id)}` : ''}
      <button type="button" class="btn btn-plain btn-sm danger" data-act="clear-session">Clear this workout</button></div>
    </details>
  </div>`;
}

export function totalLine(draft, v) {
  const all = draft.exercises.reduce((a, x) => a + x.sets.length, 0), n = draft.exercises.reduce((a, x) => a + x.sets.filter(isLogged).length, 0);
  const vol = sessionVolume(draft);
  return `<b>${n} of ${plural(all, 'set')}</b> logged${vol ? ` · ${fmt(v.toU(vol))} ${v.unit()} lifted in total` : ''}`;
}

// A finished workout, or an earlier day's: what was done, without the logging controls. `cmp` is
// compare() from improvements.js, or null when there's nothing earlier to compare with.
export function summaryHtml(s, cmp, v) {
  const done = s.exercises.filter(logged), skipped = s.exercises.filter(x => !logged(x)), sets = done.reduce((a, x) => a + x.sets.filter(isLogged).length, 0), vol = sessionVolume(s);
  const gain = name => { const w = cmp?.rows.find(r => r.name === name && r.win.kind !== 'new')?.win; return w && (w.kind === 'record' ? w.short : `${w.short} vs last time`); };
  return `<div class="ls">
    <p class="ls-top"><span class="ls-check">${ICON.check}</span><span><b>${plural(done.length, 'exercise')}, ${plural(sets, 'set')}</b>${vol ? `<span class="muted">${fmt(v.toU(vol))} ${v.unit()} lifted in total</span>` : ''}</span></p>
    <ul class="ls-list">${done.map(x => `<li><b>${esc(x.name)}</b><span class="num">${esc(setsShort(x.sets, v, isAssisted(x.name)))}</span>${gain(x.name) ? `<span class="ls-gain">${esc(gain(x.name))}</span>` : ''}${x.note ? `<span class="muted">${esc(x.note)}</span>` : ''}</li>`).join('')}</ul>
    ${s.note ? `<p class="ls-note">${esc(s.note)}</p>` : ''}
    ${skipped.length ? `<p class="fine">Not logged: ${esc(skipped.map(x => x.name).join(', '))}.</p>` : ''}
    ${cmp?.volume ? `<p class="fine">${esc(cmp.volume)}.</p>` : ''}
    <button type="button" class="btn btn-plain btn-sm" data-act="reopen">Edit workout</button>
  </div>`;
}
