import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const PAGE = 'https://github.com/kevrcress/markdown-lectern/releases/tag/v99.0.0';

/** A stand-in for GitHub's "latest release" API that records each request. */
async function fakeGitHub(): Promise<{ server: Server; url: string; requests: IncomingHttpHeaders[] }> {
  const requests: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => {
    requests.push(req.headers);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ tag_name: 'v99.0.0', html_url: PAGE, draft: false, prerelease: false }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}/latest`, requests };
}

async function launch(work: string, updateUrl: string) {
  return electron.launch({
    args: ['.'],
    cwd: ROOT,
    env: {
      ...process.env,
      LECTERN_USER_DATA: path.join(work, 'profile'),
      LECTERN_NO_SAMPLE: '1',
      LECTERN_UPDATE_URL: updateUrl,
      LECTERN_UPDATE_DELAY: '200',
    },
  });
}

test('a newer release is announced, sending nothing about the user, and the setting turns it off', async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-update-'));
  const gh = await fakeGitHub();
  try {
    const app = await launch(work, gh.url);
    try {
      const page = await app.firstWindow();
      await expect(page.locator('.toast')).toContainText('Markdown Lectern 99.0.0 is available.');
      const notice = page.locator('.update-notice');
      await expect(notice).toContainText('Version 99.0.0 is available.');

      // Download opens the release page from main's own check, in the browser.
      await app.evaluate(({ shell }) => {
        const opened: string[] = [];
        (globalThis as { opened?: string[] }).opened = opened;
        shell.openExternal = (url: string) => {
          opened.push(url);
          return Promise.resolve();
        };
      });
      await notice.getByRole('button', { name: 'Download' }).click();
      await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened)).toEqual([PAGE]);

      // One request, with only the fixed headers: no cookies, no app version.
      expect(gh.requests).toHaveLength(1);
      const headers = gh.requests[0] ?? {};
      expect(headers['user-agent']).toBe('Markdown-Lectern');
      expect(headers['cookie']).toBeUndefined();
      const version = await app.evaluate(({ app: electronApp }) => electronApp.getVersion());
      expect(JSON.stringify(headers)).not.toContain(version);

      // Help › Check for New Versions off: the notice goes away.
      await app.evaluate(({ Menu }) => {
        const item = Menu.getApplicationMenu()
          ?.items.flatMap((m) => m.submenu?.items ?? [])
          .find((i) => i.label === 'Check for New Versions');
        item?.click();
      });
      await expect(notice).toHaveCount(0);
    } finally {
      await app.close();
    }

    // Turned off, the next launch asks nothing.
    const again = await launch(work, gh.url);
    try {
      const page = await again.firstWindow();
      await expect(page.getByRole('heading', { name: 'Open a file or folder' })).toBeVisible();
      await page.waitForTimeout(1500);
      expect(gh.requests).toHaveLength(1);
      await expect(page.locator('.update-notice')).toHaveCount(0);
    } finally {
      await again.close();
    }

    // Offline (nothing listening): no notice and no error.
    writeFileSync(path.join(work, 'profile', 'settings.json'), JSON.stringify({ checkForUpdates: true }));
    const offline = await launch(work, 'http://127.0.0.1:9/latest');
    try {
      const page = await offline.firstWindow();
      await expect(page.getByRole('heading', { name: 'Open a file or folder' })).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page.locator('.update-notice')).toHaveCount(0);
      await expect(page.locator('.toast')).toHaveCount(0);
    } finally {
      await offline.close();
    }
  } finally {
    gh.server.close();
    rmSync(work, { recursive: true, force: true });
  }
});
