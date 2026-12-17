// @vitest-environment jsdom
import type { WikiNode } from '@lectern/renderer-core/wiki';
import { describe, expect, it } from 'vitest';
import { assembleBook, bookEntries, findNode } from './book';

const node = (title: string, page: string | null, children: WikiNode[] = [], dir?: string): WikiNode => ({
  id: page ?? dir ?? title,
  title,
  ...(page !== null ? { page } : {}),
  ...(dir !== undefined ? { dir } : {}),
  children,
});

const tree: WikiNode[] = [
  node('Home', 'Home.md'),
  node(
    'Runbooks',
    'Runbooks.md',
    [node('Deploying', 'Runbooks/Deploying.md'), node('Rollback', 'Runbooks/Rollback.md')],
    'Runbooks',
  ),
  node(
    'Decisions',
    null,
    [
      node('ADR 1', 'Decisions/ADR-1.md', [
        node('Deep', 'Decisions/ADR-1/Deep.md', [node('Deeper', 'Decisions/ADR-1/Deep/Deeper.md')]),
      ]),
    ],
    'Decisions',
  ),
];

describe('bookEntries', () => {
  it('lists pages depth-first with a level per folder, capped at 3', () => {
    expect(bookEntries(tree).map((e) => [e.title, e.level])).toEqual([
      ['Home', 1],
      ['Runbooks', 1],
      ['Deploying', 2],
      ['Rollback', 2],
      ['Decisions', 1],
      ['ADR 1', 2],
      ['Deep', 3],
      ['Deeper', 3],
    ]);
  });

  it('starts every entry on a new sheet except the first page under a folder without a page', () => {
    const sheets = bookEntries(tree).map((e) => [e.title, e.newSheet]);
    expect(sheets).toContainEqual(['Decisions', true]);
    expect(sheets).toContainEqual(['ADR 1', false]);
    expect(sheets).toContainEqual(['Deploying', true]);
  });

  it('finds the node to export', () => {
    expect(findNode(tree, (n) => n.dir === 'Decisions')?.title).toBe('Decisions');
    expect(findNode(tree, (n) => n.page === 'Decisions/ADR-1/Deep.md')?.children).toHaveLength(1);
  });
});

describe('assembleBook', () => {
  const entries = bookEntries([tree[1] as WikiNode]);
  const abs = (rel: string): string => `/w/${rel}`;
  const html = new Map([
    [
      'Runbooks.md',
      '<h1 id="runbooks">Runbooks</h1><p data-line="3">See <a href="/w/Runbooks/Rollback.md" data-link="internal" data-target="/w/Runbooks/Rollback.md" data-anchor="undo">undo</a>, <a href="#steps">steps</a> and <a data-link="internal" data-target="/w/Home.md" href="/w/Home.md">home</a>.</p><h2 id="steps">Steps</h2>',
    ],
    [
      'Runbooks/Deploying.md',
      '<h2 id="before">Before you start</h2><p><a data-link="broken" data-target="/x.md">gone</a></p>',
    ],
  ]);
  const book = assembleBook(document, { title: 'Runbooks', subtitle: 'Platform Wiki', entries, html, abs });

  it('opens with a title block and a contents list linking every entry', () => {
    expect(book.querySelector('.book-cover .book-title')?.textContent).toBe('Runbooks');
    expect(book.querySelector('.book-cover .book-sub')?.textContent).toBe('Platform Wiki');
    expect([...book.querySelectorAll('.book-toc a')].map((a) => a.getAttribute('href'))).toEqual([
      '#book-0',
      '#book-1',
      '#book-2',
    ]);
  });

  it('keeps a page’s own h1 as its title and nests the rest under it', () => {
    const first = book.querySelector('#book-0');
    expect(first?.querySelector('h1')?.textContent).toBe('Runbooks');
    expect(first?.querySelector('h2#b0-steps')).not.toBeNull();
    const second = book.querySelector('#book-1');
    expect(second?.querySelector('h2.book-page-title')?.textContent).toBe('Deploying');
    expect(second?.querySelector('h3#b1-before')).not.toBeNull();
  });

  it('points links at sections in the export and unlinks the rest', () => {
    const links = [...book.querySelectorAll('#book-0 a')].map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['undo', '#b2-undo'],
      ['steps', '#b0-steps'],
      ['home', null],
    ]);
    expect(book.querySelector('#book-1 a.book-outside')?.textContent).toBe('gone');
  });

  it('prints a notice for a page that could not be read, and each section knows if it starts a sheet', () => {
    expect(book.querySelector('#book-2 .book-missing')?.textContent).toBe('This page could not be read.');
    expect(book.querySelector('#book-0')?.classList.contains('sheet')).toBe(true);
  });
});
