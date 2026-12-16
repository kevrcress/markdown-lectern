import type { ContextMenuItem } from '../shared/api';

/**
 * The renderer describes a context menu as plain data; this checks it before main shows it. Anything
 * malformed is dropped, so a bad item can never reach Electron's menu builder.
 */

const MAX_ITEMS = 32;
const MAX_ID = 64;
const MAX_LABEL = 200;

export function parseMenuItems(raw: unknown): ContextMenuItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ContextMenuItem[] = [];
  for (const item of raw.slice(0, MAX_ITEMS)) {
    if (item === null || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (r['separator'] === true) {
      // No leading or doubled separators.
      if (out.length > 0 && !('separator' in (out.at(-1) ?? {}))) out.push({ separator: true });
      continue;
    }
    const id = r['id'];
    const label = r['label'];
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID) continue;
    if (typeof label !== 'string' || label.length === 0 || label.length > MAX_LABEL) continue;
    out.push({ id, label, enabled: r['enabled'] !== false });
  }
  while (out.length > 0 && 'separator' in (out.at(-1) ?? {})) out.pop();
  return out;
}
