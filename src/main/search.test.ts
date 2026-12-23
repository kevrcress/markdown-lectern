import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WikiSearch } from './search';
import { scanFolder } from './wiki';

const ROOT = path.resolve(__dirname, '../../fixtures/sample-wiki').replace(/\\/g, '/');

async function sampleIndex(): Promise<WikiSearch> {
  const search = new WikiSearch(ROOT, 'sample wiki');
  const { listing } = await scanFolder(ROOT);
  for (const e of listing) {
    if (e.kind === 'file' && e.path.endsWith('.md'))
      search.upsert(e.path, readFileSync(path.join(ROOT, e.path), 'utf8'));
  }
  return search;
}

describe('folder scan', () => {
  it('lists the wiki with its .order files and attachments', async () => {
    const { listing, orders, truncated } = await scanFolder(ROOT);
    const paths = listing.map((e) => e.path);
    expect(truncated).toBe(false);
    expect(paths).toContain('Runbooks/On%2Dcall-handbook.md');
    expect(paths).toContain('.attachments/release-calendar.png');
    expect(listing.find((e) => e.path === 'Decisions')?.kind).toBe('dir');
    expect(Object.keys(orders).sort()).toEqual(['', 'Architecture', 'Runbooks']);
    expect(orders['Runbooks']).toContain('On%2Dcall-handbook');
  });
});

describe('quick-open search', () => {
  it('ranks page titles, then headings, then text, with the match highlighted', async () => {
    const search = await sampleIndex();
    const results = search.query('deploy');
    const substring = results.filter((r) => !r.fuzzy);
    const kinds = substring.map((r) => r.kind);
    expect(kinds[0]).toBe('page');
    expect(results[0]?.title).toBe('Deploying a service');
    expect(results[0]?.where).toBe('Runbooks');
    expect(results[0]?.hit).toEqual([0, 6]);
    // Pages before headings before text; fuzzy fills come after all substring hits.
    expect(results.slice(substring.length).every((r) => r.fuzzy)).toBe(true);
    const order = kinds.map((k) => ({ page: 0, heading: 1, text: 2 })[k]);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const text = results.find((r) => r.kind === 'text');
    const hit = text?.hit;
    expect(hit && text?.text.slice(hit[0], hit[0] + hit[1]).toLowerCase()).toBe('deploy');
  });

  it('finds headings with their anchors and pages', async () => {
    const search = await sampleIndex();
    const heading = search.query('redeploying').find((r) => r.kind === 'heading');
    expect(heading).toMatchObject({
      text: 'Redeploying after a rollback',
      anchor: 'redeploying-after-a-rollback',
      title: 'Rolling back',
      path: `${ROOT}/Runbooks/Rolling-back.md`,
    });
  });

  it('matches decoded Azure DevOps titles case-insensitively', async () => {
    const search = await sampleIndex();
    const page = search.query('ON-CALL')[0];
    expect(page).toMatchObject({ kind: 'page', title: 'On-call handbook', hit: [0, 7] });
  });

  it('fills with fuzzy matches when substrings find little', async () => {
    const search = await sampleIndex();
    const results = search.query('glosary');
    expect(results.some((r) => r.title === 'Glossary' && r.fuzzy === true && r.hit === undefined)).toBe(true);
  });

  it('updates and removes pages', async () => {
    const search = await sampleIndex();
    search.upsert('Glossary.md', '# Glossary\n\n## Zebra crossings\n');
    expect(search.query('zebra')[0]?.kind).toBe('heading');
    search.remove('Glossary.md');
    expect(search.query('zebra')).toEqual([]);
    expect(search.query('   ')).toEqual([]);
  });
});

describe('folder scan safety', () => {
  it('skips .order files that are symlinks out of the wiki or too large', async () => {
    const { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const base = mkdtempSync(path.join(tmpdir(), 'lectern-scan-'));
    const wiki = path.join(base, 'wiki');
    mkdirSync(path.join(wiki, 'Big'), { recursive: true });
    mkdirSync(path.join(wiki, 'Linked'));
    writeFileSync(path.join(base, 'outside.txt'), 'secret\n');
    writeFileSync(path.join(wiki, '.order'), 'Big\nLinked\n');
    writeFileSync(path.join(wiki, 'Big', '.order'), 'x'.repeat(300 * 1024));
    symlinkSync(path.join(base, 'outside.txt'), path.join(wiki, 'Linked', '.order'));
    const { orders } = await scanFolder(wiki);
    expect(Object.keys(orders)).toEqual(['']);
  });
});

describe('folder scan of a folder of repositories', () => {
  // Writing 6,000 files takes several seconds on Windows (CI took 8 s), past Vitest's 5 s default.
  it('lists every project, skipping build output and hidden folders', { timeout: 30_000 }, async () => {
    const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const repos = mkdtempSync(path.join(tmpdir(), 'lectern-repos-'));
    const project = (rel: string): string => {
      const dir = path.join(repos, rel);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'README.md'), `# ${rel}\n`);
      return dir;
    };
    const api = project('API/Orders');
    // .NET build output: thousands of files, no docs of their own.
    for (const sub of ['bin/Debug', 'obj']) {
      mkdirSync(path.join(api, sub), { recursive: true });
      for (let i = 0; i < 3000; i++) writeFileSync(path.join(api, sub, `f${i}.dll`), '');
    }
    mkdirSync(path.join(api, '.git', 'objects'), { recursive: true });
    writeFileSync(path.join(api, '.git', 'objects', 'x'), '');
    project('API/Orders/.attachments');
    project('DB/Schema');
    project('Web/Portal/docs');

    try {
      const { listing, truncated } = await scanFolder(repos);
      const paths = listing.map((e) => e.path);
      expect(truncated).toBe(false);
      for (const page of ['API/Orders/README.md', 'DB/Schema/README.md', 'Web/Portal/docs/README.md']) {
        expect(paths).toContain(page);
      }
      expect(paths).toContain('API/Orders/.attachments/README.md');
      expect(paths.some((p) => p.includes('/bin') || p.includes('/obj') || p.includes('.git'))).toBe(false);
    } finally {
      rmSync(repos, { recursive: true, force: true });
    }
  });
});

describe('folder scan limits and hidden folders', () => {
  const make = async (): Promise<string> => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const root = mkdtempSync(path.join(tmpdir(), 'lectern-limits-'));
    const write = (rel: string, text = ''): void => {
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      writeFileSync(path.join(root, rel), text);
    };
    write('API/README.md', '# API\n');
    for (let i = 0; i < 30; i++) write(`API/assets/img${i}.png`);
    for (let i = 0; i < 30; i++) write(`API/src/m${i}/code.cs`);
    write('DB/README.md', '# DB\n');
    write('Web/README.md', '# Web\n');
    write('.claude/skills/review/SKILL.md', '# Review\n');
    write('API/.github/CONTRIBUTING.md', '# Contributing\n');
    write('API/.git/HEAD', 'ref: main\n');
    write('API/.git/notes.md', '# not docs\n');
    return root;
  };

  it('counts only Markdown files against the page limit', async () => {
    const root = await make();
    // Far more images, code files and folders than the page limit allows pages.
    const scan = await scanFolder(root, { limits: { pages: 3, folders: 1000, others: 1000 } });
    const pages = scan.listing.filter((e) => e.path.endsWith('.md')).map((e) => e.path);
    expect(pages.sort()).toEqual(['API/README.md', 'DB/README.md', 'Web/README.md']);
    expect(scan.truncated).toBe(false);
    expect(scan.filesTruncated).toBe(false);
  });

  it('running out of room for other files leaves pages complete', async () => {
    const root = await make();
    const scan = await scanFolder(root, { limits: { pages: 100, folders: 1000, others: 5 } });
    expect(scan.truncated).toBe(false);
    expect(scan.filesTruncated).toBe(true);
    expect(scan.listing.filter((e) => e.path.endsWith('.md'))).toHaveLength(3);
  });

  it('running out of pages or folders says pages may be missing', async () => {
    const root = await make();
    expect((await scanFolder(root, { limits: { pages: 2, folders: 1000, others: 1000 } })).truncated).toBe(true);
    expect((await scanFolder(root, { limits: { pages: 100, folders: 2, others: 1000 } })).truncated).toBe(true);
  });

  it('skips hidden folders unless asked, and version control always', async () => {
    const root = await make();
    const hidden = await scanFolder(root);
    expect(hidden.showHidden).toBe(false);
    expect(hidden.listing.some((e) => e.path.includes('/.') || e.path.startsWith('.'))).toBe(false);

    const shown = await scanFolder(root, { showHidden: true });
    const paths = shown.listing.map((e) => e.path);
    expect(shown.showHidden).toBe(true);
    expect(paths).toContain('.claude/skills/review/SKILL.md');
    expect(paths).toContain('API/.github/CONTRIBUTING.md');
    expect(paths.some((p) => p.includes('.git/'))).toBe(false);
  });
});

describe('quick-open titles with README as folder page', () => {
  it('titles a folder README by its folder, and follows the setting when it changes', () => {
    const search = new WikiSearch('/w', 'Docs', true);
    search.upsert('guides/README.md', '# Getting around\n\nHow the guides are organised.');
    search.upsert('README.md', '# Docs\n');
    const hit = (q: string): { title: string; where: string } | undefined =>
      search.query(q).find((r) => r.kind === 'page');
    expect(hit('guides')).toMatchObject({ title: 'guides', where: 'Docs' });
    expect(
      search
        .query('readme')
        .filter((r) => r.kind === 'page')
        .map((r) => r.title),
    ).toEqual(['README']);
    search.setReadmeAsPage(false);
    expect(hit('readme')).toBeDefined();
    expect(
      search
        .query('readme')
        .filter((r) => r.kind === 'page')
        .map((r) => [r.title, r.where]),
    ).toContainEqual(['README', 'guides']);
  });
});
