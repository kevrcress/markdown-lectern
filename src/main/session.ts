import { MARKDOWN_FILE, type SessionTab, type WindowSession } from '../shared/api';
import { grantedRealPath } from './grants';

/** The tabs a window has open, as its page reports them, so they can be brought back. */

const MAX_TABS = 200;
const MAX_TITLE = 300;

function parseTab(raw: unknown): SessionTab | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { path, wikiRoot, title } = raw as Record<string, unknown>;
  if (typeof path !== 'string' || path.length === 0 || path.length > 4096 || !MARKDOWN_FILE.test(path)) return null;
  if (wikiRoot !== null && (typeof wikiRoot !== 'string' || wikiRoot.length === 0 || wikiRoot.length > 4096))
    return null;
  return { path, wikiRoot, title: typeof title === 'string' ? title.slice(0, MAX_TITLE) : '' };
}

/** A well-formed session, or null. Malformed tabs are dropped and the active tab stays the same one. */
export function parseSession(raw: unknown): WindowSession | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { tabs, active } = raw as Record<string, unknown>;
  if (!Array.isArray(tabs)) return null;
  const kept: SessionTab[] = [];
  let index = -1;
  tabs.slice(0, MAX_TABS).forEach((entry: unknown, i) => {
    const tab = parseTab(entry);
    if (!tab) return;
    if (i === active) index = kept.length;
    kept.push(tab);
  });
  return { tabs: kept, active: index };
}

/**
 * Keep only tabs inside folders the user has opened. A page that has been deleted is dropped too: it has no
 * real path to check.
 */
export function grantedSession(session: WindowSession): WindowSession {
  const ok = (t: SessionTab): boolean =>
    grantedRealPath(t.path) !== null && (t.wikiRoot === null || grantedRealPath(t.wikiRoot) !== null);
  return parseSession({ ...session, tabs: session.tabs.map((t) => (ok(t) ? t : null)) }) ?? { tabs: [], active: -1 };
}
