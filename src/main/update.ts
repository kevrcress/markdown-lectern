import type { UpdateInfo } from '../shared/api';

/**
 * The new-version check: one request to GitHub's "latest release" API for this app's public repository,
 * once per launch, only when turned on (Help › Check for New Versions; off by default). The request carries no cookies, no
 * app version and nothing about the user, only a fixed User-Agent that GitHub's API requires. Any failure
 * (offline, rate limited, no release published yet) is silent.
 */

export const RELEASES_API = 'https://api.github.com/repos/kevrcress/markdown-lectern/releases/latest';
const RELEASE_PAGE = /^https:\/\/github\.com\/kevrcress\/markdown-lectern\/releases\/[A-Za-z0-9._/-]+$/;

/** Parses "1.2.3" or "v1.2.3"; null for anything else, including pre-releases. */
export function parseRelease(tag: unknown): [number, number, number] | null {
  if (typeof tag !== 'string') return null;
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(tag.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether release tag `latest` is newer than version `current`. */
export function isNewer(latest: unknown, current: string): boolean {
  const a = parseRelease(latest);
  const b = parseRelease(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** The update a "latest release" API response offers over `current`, or null. */
export function updateFrom(body: unknown, current: string): UpdateInfo | null {
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;
  if (r['draft'] === true || r['prerelease'] === true) return null;
  const tag = r['tag_name'];
  const url = r['html_url'];
  if (!isNewer(tag, current) || typeof url !== 'string' || !RELEASE_PAGE.test(url)) return null;
  return { version: String(tag).trim().replace(/^v/, ''), url };
}

/** Asks GitHub for the latest release. Resolves to null on any failure. */
export async function checkForUpdate(
  current: string,
  api: string = RELEASES_API,
  fetchFn: typeof fetch = fetch,
): Promise<UpdateInfo | null> {
  try {
    const res = await fetchFn(api, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Markdown-Lectern' },
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return updateFrom(await res.json(), current);
  } catch {
    return null;
  }
}

let latest: UpdateInfo | null = null;

/** The update found at this launch, if any and the check is on. */
export function currentUpdate(): UpdateInfo | null {
  return latest;
}

export function setCurrentUpdate(update: UpdateInfo | null): void {
  latest = update;
}
