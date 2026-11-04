// The food search box in the meal editor: database matches as you type, packaged products once
// their larger table has loaded, and a "look up" row for anything the tables may not carry.
import { search, searchPackaged, loadPackaged, datasetName, tokens } from './usda.js';
import { canSearchWeb, kind } from './platform.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

// Packaged products matching the box, filled in when the packaged table has loaded (see openFinder).
let packagedHits = { q: '', hits: [] };

export function finderList(q) {
  if (!q.trim()) return '<li><span class="muted">Type a food or a brand, such as “grilled salmon” or “Chobani vanilla yogurt”.</span></li>';
  const pk = packagedHits.q === q ? packagedHits.hits : [];
  // A query that leads with a brand ("clif bar …") lists that brand's products first.
  const hits = pk.length && tokens(pk[0].desc)[0] === tokens(q)[0] ? [...pk, ...search(q, 8)] : [...search(q, 12), ...pk];
  // Brand names and restaurant items are rarely in the food tables: offer a lookup either way.
  const lookup = `<li><button type="button" class="lookup-btn" data-lookup="1"><span>${canSearchWeb() ? 'Look up' : 'Ask Claude for'} “${esc(q.trim().slice(0, 60))}”${canSearchWeb() ? ' online' : ''}</span><span class="k">${canSearchWeb() ? 'web' : kind === 'claude' ? 'unverified' : 'no web'}</span></button></li>`;
  const rows = hits.map(f => `<li><button type="button" data-fdc="${esc(f.id)}"><span>${esc(f.desc)} <span class="src">${esc(datasetName(f))}</span></span><span class="k">${fmt(f.per100.kcal)} kcal/100 g</span></button></li>`).join('');
  return hits.length ? rows + lookup : `<li><span class="muted">No matches in the food databases.</span></li>${lookup}`;
}

export function openFinder(slot, q) {
  if (!slot) return;
  slot.innerHTML = `<div class="finder"><input type="search" class="finder-q" value="${esc(q)}" placeholder="Search foods" aria-label="Search foods" enterkeyhint="search"><ul class="finder-list">${finderList(q)}</ul></div>`;
  slot.querySelector('.finder-q').focus({ preventScroll: true });
  loadPackaged().catch(() => {});
  addPackaged(slot.querySelector('.finder-list'), q);
}

// Packaged products come from a larger table that loads on first use; their matches join the list
// when it's ready, a moment after typing pauses.
let packagedTimer = null;
export function addPackaged(list, q) {
  clearTimeout(packagedTimer);
  if (!q.trim()) return;
  packagedTimer = setTimeout(async () => {
    try {
      const hits = await searchPackaged(q, 5);
      if (list.isConnected && list.closest('.finder').querySelector('.finder-q').value === q) { packagedHits = { q, hits }; list.innerHTML = finderList(q); }
    } catch { /* the table didn't load: database matches only */ }
  }, 250);
}

