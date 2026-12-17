// Promo screenshots of Markdown Lectern, captured from the built app on real public docs, then framed for a blog
// post (16:9) and a Facebook link or post (1.91:1).
//
//   npx electron-forge package          # build .vite/ first
//   node scripts/promo-screenshots.mjs  # every shot, or name some: node scripts/promo-screenshots.mjs diagram
//
// Output goes to promo/ (gitignored): raw/ is the window as captured at 2x, blog/ and facebook/ are framed.
// The demo docs are fetched at pinned commits into a cache in the temp folder and copied per run, so a shot
// that edits a page (live reload) never touches the cache. Each shot runs on a throwaway profile, so the real
// settings, themes and recent list are never read or written.
import { _electron as electron, chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'promo');
const CACHE = path.join(tmpdir(), 'lectern-promo-cache');
const WIDTH = 1440;
const HEIGHT = 900;

/** Demo content: public docs with licences that allow reuse with credit. */
const SOURCES = {
  playbook: {
    repo: 'https://github.com/microsoft/code-with-engineering-playbook.git',
    sha: '0bf3f2ca72e4524238958a0c325bb4170642acad',
    dir: 'docs',
    folder: 'Engineering Playbook',
    credit: 'Microsoft Code-With Engineering Playbook, CC BY 4.0',
  },
  omz: {
    repo: 'https://github.com/ohmyzsh/ohmyzsh.wiki.git',
    sha: '18fb7be8f01272e5f4be75230613310cf49d6461',
    dir: '.',
    folder: 'Oh My Zsh Wiki',
    credit: 'Oh My Zsh wiki (github.com/ohmyzsh/ohmyzsh/wiki); theme screenshots by their contributors',
  },
};

/**
 * One screenshot. `open` is the path of tree labels to click; `scrollTo` a selector brought to `offset` px
 * (default 12) below the top of the view; `act` runs after the page is shown and before the capture.
 */
const SHOTS = [
  {
    name: 'diagram',
    source: 'playbook',
    theme: 'paper',
    open: ['code reviews', 'pull requests'],
    scrollTo: '.doc-body p:has-text("The following diagram")',
  },
  {
    name: 'code-late-night',
    source: 'playbook',
    theme: 'night',
    open: ['ml and ai projects', 'testing data science and mlops code'],
    scrollTo: '.doc-body h2',
  },
  {
    name: 'diagram-table-broadsheet',
    source: 'playbook',
    theme: 'broadsheet',
    open: ['security', 'threat modelling example'],
  },
  {
    name: 'quick-open',
    source: 'playbook',
    theme: 'paper',
    open: ['code reviews', 'pull requests'],
    act: async (page) => {
      // ⌘K is a menu accelerator, which synthetic key presses never reach; click the rail's search instead.
      await page.getByText('Jump to page or heading').click();
      await page.keyboard.type('review', { delay: 60 });
      await page.waitForTimeout(700);
    },
  },
  {
    name: 'live-reload',
    source: 'playbook',
    theme: 'paper',
    open: ['code reviews', 'pull requests'],
    act: async (page, wiki) => {
      const file = path.join(wiki, 'code-reviews', 'pull-requests.md');
      const text = readFileSync(file, 'utf8');
      const before = '  * Integration tests etc.';
      if (!text.includes(before)) throw new Error(`live-reload: "${before}" not found in ${file}`);
      writeFileSync(file, text.replace(before, `${before}\n  * Security and dependency scans`));
      // A reload keeps the reader's place and offers "Show change" in a toast; that button highlights the edit.
      await page.getByRole('button', { name: 'Show change' }).click({ timeout: 10_000 });
      await page.locator('.doc-body .changed').first().waitFor({ timeout: 5_000 });
      await page.mouse.move(WIDTH - 2, HEIGHT / 2);
      await page.waitForTimeout(700);
    },
  },
  {
    name: 'themes-gallery',
    source: 'omz',
    theme: 'night',
    remoteImages: true,
    open: ['Themes'],
    scrollTo: '.doc-body p:has-text("The rest of the themes")',
  },
];

/** Backdrops for the framed versions, by theme. */
const BACKDROPS = {
  paper: { bg: 'linear-gradient(135deg, #dfe8fb 0%, #eee6f8 55%, #f8e8ef 100%)', border: 'rgba(15, 23, 42, 0.14)' },
  night: { bg: 'linear-gradient(135deg, #141a33 0%, #2a1d47 60%, #3b1d3f 100%)', border: 'rgba(255, 255, 255, 0.14)' },
  broadsheet: {
    bg: 'linear-gradient(135deg, #efe6d6 0%, #e6d8c0 60%, #dcc7a6 100%)',
    border: 'rgba(60, 40, 20, 0.16)',
  },
};

/** Framed formats, in CSS pixels; rendered at 2x. `bleed` lets the window run off the bottom edge. */
const FORMATS = {
  blog: { width: 1200, height: 675, windowWidth: 920, top: null, bleed: false },
  facebook: { width: 1200, height: 630, windowWidth: 1000, top: 52, bleed: true },
};

function git(args, cwd) {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
}

/** The source at its pinned commit, fetched once into the cache. */
function fetchSource(key) {
  const src = SOURCES[key];
  const dir = path.join(CACHE, `${key}-${src.sha.slice(0, 12)}`);
  if (!existsSync(path.join(dir, '.git', 'HEAD')) || !existsSync(path.join(dir, src.dir))) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    git(['init', '-q'], dir);
    git(['fetch', '-q', '--depth', '1', src.repo, src.sha], dir);
    git(['checkout', '-q', 'FETCH_HEAD'], dir);
  }
  return path.join(dir, src.dir);
}

/** A fresh, writable copy of the source, in a folder named as the wiki should be titled. */
function workingCopy(key, runDir) {
  const dest = path.join(runDir, SOURCES[key].folder);
  rmSync(dest, { recursive: true, force: true });
  cpSync(fetchSource(key), dest, { recursive: true, filter: (p) => path.basename(p) !== '.git' });
  return dest;
}

/** Scroll `selector` to `offset` px below the top of the document view. */
async function scrollToTop(page, selector, offset) {
  const el = page.locator(selector).first();
  await el.waitFor({ timeout: 15_000 });
  await el.evaluate((node, gap) => {
    node.scrollIntoView({ block: 'start' });
    let s = node.parentElement;
    while (s && s.scrollHeight <= s.clientHeight) s = s.parentElement;
    s?.scrollBy(0, -gap);
  }, offset);
}

async function capture(shot, runDir) {
  const wiki = workingCopy(shot.source, runDir);
  const profile = mkdtempSync(path.join(tmpdir(), 'lectern-promo-profile-'));
  writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ loadRemoteImages: shot.remoteImages === true }));
  writeFileSync(path.join(profile, 'state.json'), JSON.stringify({ theme: shot.theme }));
  const app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(
      ({ BrowserWindow }, size) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.setContentSize(size.width, size.height);
        win.center();
      },
      { width: WIDTH, height: HEIGHT },
    );
    await page.locator('.doc-body > *').first().waitFor({ timeout: 20_000 });

    // Collapse what the first page expanded, then open the shot's page.
    const tree = page.getByRole('tree', { name: 'Pages' });
    for (const chev of await tree.locator('button.chev[aria-label^="Collapse "]').all()) {
      if (await chev.isVisible()) await chev.click();
    }
    for (const label of shot.open) {
      await tree.getByRole('button', { name: label, exact: true }).first().click();
      await page.waitForTimeout(300);
    }
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1200);
    if (shot.scrollTo) await scrollToTop(page, shot.scrollTo, shot.offset ?? 12);
    // Move the pointer off anything with a hover state.
    await page.mouse.move(WIDTH - 2, HEIGHT / 2);
    await page.waitForTimeout(1500);
    if (shot.act) await shot.act(page, wiki);

    const file = path.join(OUT, 'raw', `${shot.name}.png`);
    await page.screenshot({ path: file });
    return file;
  } finally {
    await app.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

function frameHtml(raw, theme, format) {
  const { bg, border } = BACKDROPS[theme];
  const ww = format.windowWidth;
  const wh = Math.round((ww * HEIGHT) / WIDTH);
  const left = Math.round((format.width - ww) / 2);
  const top = format.top ?? Math.round((format.height - wh) / 2);
  const scale = ww / WIDTH;
  // The macOS traffic lights sit outside the page (titleBarStyle hiddenInset, trafficLightPosition 16,14).
  const light = (i, color) =>
    `<span style="position:absolute;left:${(16 + i * 20) * scale}px;top:${14 * scale}px;width:${12 * scale}px;` +
    `height:${12 * scale}px;border-radius:50%;background:${color};box-shadow:inset 0 0 0 ${0.5 * scale}px rgba(0,0,0,.18)"></span>`;
  const radius = format.bleed ? '12px 12px 0 0' : '12px';
  return `<!doctype html><html><body style="margin:0;width:${format.width}px;height:${format.height}px;overflow:hidden;background:${bg}">
<div style="position:absolute;left:${left}px;top:${top}px;width:${ww}px;height:${wh}px;border-radius:${radius};overflow:hidden;
box-shadow:0 0 0 1px ${border},0 30px 80px rgba(0,0,0,.28),0 10px 24px rgba(0,0,0,.16)">
<img src="data:image/png;base64,${readFileSync(raw).toString('base64')}" style="display:block;width:100%;height:100%">
${light(0, '#ff5f57')}${light(1, '#febc2e')}${light(2, '#28c840')}
</div></body></html>`;
}

async function frame(browser, raw, shot) {
  for (const [kind, format] of Object.entries(FORMATS)) {
    const page = await browser.newPage({
      viewport: { width: format.width, height: format.height },
      deviceScaleFactor: 2,
    });
    await page.setContent(frameHtml(raw, shot.theme, format));
    await page.screenshot({ path: path.join(OUT, kind, `${shot.name}.png`) });
    await page.close();
  }
}

const wanted = process.argv.slice(2);
const shots = wanted.length > 0 ? SHOTS.filter((s) => wanted.includes(s.name)) : SHOTS;
if (shots.length === 0) {
  console.error(`No such shot. Shots: ${SHOTS.map((s) => s.name).join(', ')}`);
  process.exit(1);
}
if (!existsSync(path.join(ROOT, '.vite', 'build', 'main.cjs'))) {
  console.error('Build the app first: npx electron-forge package');
  process.exit(1);
}
for (const dir of ['raw', ...Object.keys(FORMATS)]) mkdirSync(path.join(OUT, dir), { recursive: true });

const runDir = mkdtempSync(path.join(tmpdir(), 'lectern-promo-run-'));
const browser = await chromium.launch();
try {
  for (const shot of shots) {
    const raw = await capture(shot, runDir);
    await frame(browser, raw, shot);
    console.log(`${shot.name}: done`);
  }
} finally {
  await browser.close();
  rmSync(runDir, { recursive: true, force: true });
}
writeFileSync(
  path.join(OUT, 'CREDITS.md'),
  `# Demo content in these screenshots\n\n${Object.values(SOURCES)
    .map((s) => `- ${s.credit}`)
    .join('\n')}\n`,
);
