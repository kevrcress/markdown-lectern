import { describe, expect, it, vi } from 'vitest';
import { checkForUpdate, isNewer, updateFrom } from './update';

const PAGE = 'https://github.com/kevrcress/markdown-lectern/releases/tag/v1.2.0';

describe('comparing versions', () => {
  it.each([
    ['v1.2.0', '1.1.9', true],
    ['1.10.0', '1.9.0', true],
    ['v2.0.0', '1.99.99', true],
    ['v1.2.0', '1.2.0', false],
    ['v1.1.0', '1.2.0', false],
    ['v1.3.0-beta.1', '1.2.0', false],
    ['nightly', '1.2.0', false],
    [42, '1.2.0', false],
  ])('%s is newer than %s: %s', (latest, current, expected) => {
    expect(isNewer(latest, current)).toBe(expected);
  });
});

describe('reading the latest release', () => {
  it('offers a newer published release with its page', () => {
    expect(updateFrom({ tag_name: 'v1.2.0', html_url: PAGE }, '1.1.0')).toEqual({ version: '1.2.0', url: PAGE });
  });

  it('ignores drafts, pre-releases, older versions and pages elsewhere', () => {
    expect(updateFrom({ tag_name: 'v1.2.0', html_url: PAGE, draft: true }, '1.1.0')).toBeNull();
    expect(updateFrom({ tag_name: 'v1.2.0', html_url: PAGE, prerelease: true }, '1.1.0')).toBeNull();
    expect(updateFrom({ tag_name: 'v1.0.0', html_url: PAGE }, '1.1.0')).toBeNull();
    for (const url of [
      'https://evil.example/releases/x',
      'javascript:alert(1)',
      'http://github.com/kevrcress/markdown-lectern/releases/x',
    ]) {
      expect(updateFrom({ tag_name: 'v1.2.0', html_url: url }, '1.1.0')).toBeNull();
    }
    expect(updateFrom(null, '1.1.0')).toBeNull();
  });
});

describe('asking GitHub', () => {
  it('sends no cookies and nothing but a fixed User-Agent', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ tag_name: 'v1.2.0', html_url: PAGE }), { status: 200 })),
    );
    expect(await checkForUpdate('1.1.0', 'https://api.example/latest', fetchFn)).toEqual({
      version: '1.2.0',
      url: PAGE,
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example/latest');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ Accept: 'application/vnd.github+json', 'User-Agent': 'Markdown-Lectern' });
  });

  it('is silent when offline, rate limited or there is no release', async () => {
    const offline = vi.fn(() => Promise.reject(new TypeError('fetch failed')));
    const status = (code: number) => vi.fn(() => Promise.resolve(new Response('{}', { status: code })));
    const garbage = vi.fn(() => Promise.resolve(new Response('not json', { status: 200 })));
    for (const fetchFn of [offline, status(403), status(404), garbage]) {
      expect(await checkForUpdate('1.1.0', 'https://api.example/latest', fetchFn)).toBeNull();
    }
  });
});
