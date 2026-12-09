/** Inline SVG icons used in rendered Markdown. Drawn from the design prototype; stroke icons use currentColor. */

const stroke =
  'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

export const ICONS = {
  note: `<svg viewBox="0 0 16 16" ${stroke}><circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.6M8 5v.4"/></svg>`,
  tip: `<svg viewBox="0 0 16 16" ${stroke}><path d="M6 12.5h4M6.5 14.5h3M8 1.75a4.25 4.25 0 0 0-2.4 7.76c.5.35.9.9.9 1.5v.49h3v-.49c0-.6.4-1.15.9-1.5A4.25 4.25 0 0 0 8 1.75z"/></svg>`,
  important: `<svg viewBox="0 0 16 16" ${stroke}><path d="M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.5a1 1 0 0 1-1-1z"/><path d="M8 4.8v3M8 9.6v.4"/></svg>`,
  warning: `<svg viewBox="0 0 16 16" ${stroke}><path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11v.4"/></svg>`,
  caution: `<svg viewBox="0 0 16 16" ${stroke}><path d="M5.5 1.75h5l3.75 3.75v5l-3.75 3.75h-5L1.75 10.5v-5z"/><path d="M8 5v3.5M8 10.6v.4"/></svg>`,
  copy: `<svg width="13" height="13" viewBox="0 0 16 16" ${stroke}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>`,
  image: `<svg width="20" height="20" viewBox="0 0 20 20" ${stroke}><rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="m2.5 13 4-4 3 3M12 9.5l2-2 3.5 3.5M4 18 17 2"/></svg>`,
  taskDone:
    '<svg class="task-box" viewBox="0 0 16 16" role="img" aria-label="Done"><rect class="task-fill" x="1" y="1" width="14" height="14" rx="3.5"/><path class="task-check" d="m4.5 8.2 2.3 2.3 4.7-5" fill="none" stroke-width="1.6"/></svg>',
  taskOpen:
    '<svg class="task-box" viewBox="0 0 16 16" role="img" aria-label="Not done"><rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
} as const;
