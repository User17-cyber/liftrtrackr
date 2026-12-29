// Small pieces several screens share: icons and the placeholder shown while the log opens.
const icon = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  x: icon('<path d="M18 6 6 18M6 6l12 12"/>', 2.2),
  check: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.6),
  chevron: icon('<path d="m9 18 6-6-6-6"/>', 2.4),
  note: icon('<path d="M5 4.5h14v10l-5 5H5z"/><path d="M14 19.5v-5h5M8.5 9h7"/>'),
};

// Shapes in place of content that is still loading. Screen readers get the words instead.
export const skeleton = (label = 'Opening your log', rows = 3) => `<div class="skel" role="status" aria-label="${label}">${'<i></i>'.repeat(rows)}</div>`;
