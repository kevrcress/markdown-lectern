<script lang="ts">
  import { readerClasses, type ReaderPrefs, type TokenName } from '@lectern/renderer-core/themes';
  import { onMount, tick } from 'svelte';
  import { MARKDOWN_FILE } from '../shared/api';
  import type {
    BookmarkHeading,
    ContextMenuItem,
    MenuCommand,
    OpenTarget,
    SearchResult,
    ThemeEntry,
    UpdateInfo,
  } from '../shared/api';
  import DocView from './components/DocView.svelte';
  import FindBar from './components/FindBar.svelte';
  import LinkMap from './components/LinkMap.svelte';
  import WikiHealth from './components/WikiHealth.svelte';
  import QuickOpen from './components/QuickOpen.svelte';
  import Rail from './components/Rail.svelte';
  import SplitPanes from './components/SplitPanes.svelte';
  import StartView from './components/StartView.svelte';
  import ThemePanel from './components/ThemePanel.svelte';
  import TopBar from './components/TopBar.svelte';
  import type { WikiNode } from '@lectern/renderer-core/wiki';
  import { assembleBook, bookEntries, findNode, loadBookPages, MAX_BOOK_PAGES } from './book';
  import { renderWikiPage } from './doc';
  import type { Where } from './links';
  import { drawAllDiagrams } from './mermaid';
  import { tabs, type DocViewHooks, type PageAnchor, type Tab } from './state/tabs.svelte';
  import { dismissToast, showToast, ui } from './state/ui.svelte';
  import { wikis, type WikiView } from './state/wikis.svelte';
  import { matchFileLink, matchLink, sectionLink, type LinkMatch } from './section-link';
  import { applyThemeTokens, printTheme, readerForTheme, stepSize } from './theme';

  const platform = window.lectern.platform;
  const mac = platform === 'darwin';
  const shortcut = (macKeys: string, other: string): string => (mac ? macKeys : other);
  const revealLabel = mac ? 'Reveal in Finder' : platform === 'win32' ? 'Show in File Explorer' : 'Show in Folder';

  let rail: ReturnType<typeof Rail> | undefined = $state();

  /** The document views on screen, the second one only in split view, and where each is scrolled to. */
  type PaneKey = 'main' | 'side';
  const views = $state<Partial<Record<PaneKey, ReturnType<typeof DocView>>>>({});
  const scrolled = $state({
    main: { activeHeading: 0, progress: 0, long: false, pastFirstScreen: false },
    side: { activeHeading: 0, progress: 0, long: false, pastFirstScreen: false },
  });

  /** The tab picked in the tab bar, and the page being read in it (one of two in split view). */
  const current = $derived(tabs.current);
  const active = $derived(tabs.active);
  const reading = $derived<PaneKey>(current?.side && current.sideFocused ? 'side' : 'main');
  const docView = $derived(views[reading]);
  const activeWiki = $derived(wikis.get(active?.wikiRoot ?? null));
  /** Quick open: null when closed, else the query it opened with. */
  let quickQuery = $state<string | null>(null);
  let finding = $state(false);
  /** The whole-wiki view that is up. */
  let overview = $state<'map' | 'health' | null>(null);
  /** Colour being dragged in the theme panel's picker, shown live before it is saved. */
  let preview = $state<Partial<Record<TokenName, string>>>({});
  /** Focus mode hides the rail and fades the top bar; `peek` reveals the bar when the pointer nears the top. */
  let focusMode = $state(false);
  let peek = $state(false);
  /** Tabs from last time are back, so the main process may be told what is open. */
  let restored = $state(false);

  /** A wiki can carry its own theme; otherwise the global choice applies. In split view the first page's wiki decides. */
  const themeRoot = $derived(current?.wikiRoot ?? null);
  const wikiThemeId = $derived(themeRoot ? ui.persisted.wikiTheme[themeRoot] : undefined);
  /** The system is in dark mode (from the main process: the page's own media query does not follow it). */
  let systemDark = $state(false);
  const matchSystem = $derived(ui.persisted.darkTheme !== null);
  const globalThemeId = $derived(
    matchSystem && systemDark ? (ui.persisted.darkTheme ?? ui.persisted.theme) : ui.persisted.theme,
  );
  const baseTheme = $derived<ThemeEntry | undefined>(
    ui.themes.find((t) => t.id === (wikiThemeId ?? globalThemeId)) ?? ui.themes.find((t) => t.id === 'paper'),
  );
  const theme = $derived<ThemeEntry | undefined>(
    baseTheme && Object.keys(preview).length > 0
      ? { ...baseTheme, tokens: { ...baseTheme.tokens, ...preview } }
      : baseTheme,
  );
  const reader = $derived<ReaderPrefs | null>(theme ? readerForTheme(theme, ui.persisted.reader[theme.id]) : null);
  const outline = $derived(active?.doc ? active.doc.result.toc.filter((h) => h.level >= 2 && h.level <= 4) : []);
  const rootClass = $derived(
    [
      'mdv',
      theme ? `t-${theme.source === 'preset' ? theme.id : 'custom'}` : '',
      mac ? 'os-mac' : 'os-win',
      `rail-${current?.path && !focusMode ? ui.rail : 'off'}`,
      focusMode ? 'focus' : '',
      focusMode && peek ? 'bar-peek' : '',
      ...(reader ? readerClasses(reader) : []),
    ]
      .filter(Boolean)
      .join(' '),
  );

  $effect(() => {
    if (theme) applyThemeTokens(theme);
  });

  $effect(() => {
    if (restored) window.lectern.reportSession(tabs.session());
  });

  // Remember the reading position once scrolling settles.
  $effect(() => {
    void [scrolled.main.progress, scrolled.side.progress];
    if (!restored) return;
    const id = tabs.activeId;
    const timer = window.setTimeout(() => {
      if (tabs.activeId === id) tabs.notePlace();
    }, 250);
    return () => window.clearTimeout(timer);
  });

  $effect(() => {
    const t = active?.doc?.result.title ?? active?.path?.split('/').pop();
    document.title = t ? `${t} — Markdown Lectern` : 'Markdown Lectern';
  });

  function setReader(patch: Partial<ReaderPrefs>): void {
    if (!theme || !reader) return;
    void window.lectern.setReader(theme.id, { ...reader, ...patch });
  }

  /** A newer version: listed on the start screen, and announced once in a toast. */
  function noteUpdate(update: UpdateInfo | null): void {
    ui.update = update;
    if (update) {
      showToast(
        `Markdown Lectern ${update.version} is available.`,
        'Download',
        () => window.lectern.openUpdate(),
        12_000,
      );
    }
  }

  function toggleRail(): void {
    const width = document.querySelector('.mdv')?.clientWidth ?? window.innerWidth;
    const shown = ui.rail === 'on' || (ui.rail === 'auto' && width > 820);
    ui.rail = shown ? 'off' : 'on';
  }

  function toggleThemePanel(): void {
    ui.overlay = ui.overlay === 'theme' ? 'none' : 'theme';
  }

  /** Pick a theme: for this wiki only when its override is on, else for everything. */
  function pickTheme(id: string): void {
    preview = {};
    const root = themeRoot;
    if (root && wikiThemeId !== undefined) void window.lectern.setWikiTheme(root, id);
    else if (matchSystem && systemDark) void window.lectern.setDarkTheme(id);
    else void window.lectern.setTheme(id);
  }

  /** Follow the system's light or dark mode, starting from the theme in use: it keeps its slot, the other gets a sensible preset. */
  async function setMatchSystem(on: boolean): Promise<void> {
    if (!on) {
      // Keep whatever is showing now.
      if (systemDark && ui.persisted.darkTheme) await window.lectern.setTheme(ui.persisted.darkTheme);
      await window.lectern.setDarkTheme(null);
      return;
    }
    const current = ui.themes.find((t) => t.id === ui.persisted.theme);
    const firstLight = ui.themes.find((t) => !t.dark)?.id ?? 'paper';
    const firstDark = ui.themes.find((t) => t.dark)?.id ?? 'night';
    if (current?.dark) {
      await window.lectern.setDarkTheme(current.id);
      await window.lectern.setTheme(firstLight);
    } else {
      await window.lectern.setDarkTheme(firstDark);
    }
  }

  /** Save a colour. A preset is copied to an editable user theme first, so presets never change. */
  async function editToken(token: TokenName, value: string): Promise<void> {
    if (!theme) return;
    let id = theme.id;
    if (theme.source === 'preset') {
      const copy = await window.lectern.duplicateTheme(theme.id);
      if (!copy) return;
      id = copy;
      pickTheme(copy);
      showToast(`Saved as “${theme.name} copy” so the ${theme.name} preset stays unchanged.`);
    }
    const result = await window.lectern.setThemeToken(id, token, value);
    if (!result.ok) {
      preview = {};
      showToast(result.error ?? 'Could not save the colour.');
    }
  }

  async function duplicateTheme(): Promise<void> {
    if (!theme) return;
    const copy = await window.lectern.duplicateTheme(theme.id);
    if (copy) pickTheme(copy);
  }

  function toggleWikiOverride(on: boolean): void {
    const root = themeRoot;
    if (!root || !theme) return;
    void window.lectern.setWikiTheme(root, on ? theme.id : null);
  }

  function toggleFocus(): void {
    focusMode = !focusMode;
    peek = false;
    if (mac) window.lectern.setWindowButtonsVisible(!focusMode);
  }

  // In focus mode the bar comes back while the pointer is near the top edge (or focus is inside it).
  function onPointerMove(event: PointerEvent): void {
    if (!focusMode) return;
    const near = event.clientY < 56;
    if (near !== peek) {
      peek = near;
      if (mac) window.lectern.setWindowButtonsVisible(near);
    }
  }

  function isNarrow(): boolean {
    return (document.querySelector('.mdv')?.clientWidth ?? window.innerWidth) <= 820;
  }

  // Below 820px the rail is an overlay drawer: a click outside it closes it.
  function onPointerDown(event: PointerEvent): void {
    // Alt with a click opens a page to the side; it is not a lone Alt.
    altAlone = false;
    if (ui.rail !== 'on' || !isNarrow()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && !target.closest('.rail') && !target.closest('[aria-label="Toggle sidebar"]')) ui.rail = 'auto';
  }

  /** Open a start-screen item. Main re-grants it because it is on the recent or pinned list. */
  async function openTarget(target: OpenTarget, headingId?: string): Promise<void> {
    const accepted = await window.lectern.openKnown(target.path);
    if (accepted.length === 0) {
      showToast(`“${target.path.split('/').pop() ?? target.path}” is no longer there.`, 'Remove', () => {
        window.lectern.unpin(target.path);
        window.lectern.forgetRecent(target.path);
        for (const b of ui.persisted.bookmarks) {
          if (b.path === target.path) window.lectern.unbookmark(b.path, b.heading?.id);
        }
      });
      return;
    }
    await tabs.open(accepted, { anchor: headingId ?? null });
  }

  const isBookmarked = (path: string, headingId?: string): boolean =>
    ui.persisted.bookmarks.some((b) => b.path === path && b.heading?.id === headingId);
  const bookmarked = $derived(Boolean(active?.path && isBookmarked(active.path)));

  /** This wiki's bookmarks for the sidebar, titled as the tree titles them now. */
  const wikiBookmarks = $derived(
    activeWiki
      ? ui.persisted.bookmarks
          .filter((b) => b.wikiRoot === activeWiki.root && activeWiki.index.rel(b.path) !== null)
          .map((b) => ({ ...b, title: wikis.pageTitle(activeWiki, b.path) }))
      : [],
  );

  /** Bookmark the active page, or remove its bookmark. */
  function toggleBookmark(): void {
    const tab = tabs.active;
    if (!tab?.path || !tab.doc) return;
    toggleBookmarkFor(tab.path, tab.wikiRoot);
  }

  /** Bookmark the section being read, or remove its bookmark. */
  function toggleSectionBookmark(): void {
    const tab = tabs.active;
    const heading = outline[scrolled[reading].activeHeading];
    if (!tab?.path || !tab.doc || !heading) showToast('There is no section heading here to bookmark.');
    else toggleBookmarkFor(tab.path, tab.wikiRoot, heading);
  }

  /** Copy a Markdown link to a section: from the wiki's top folder, so it holds no path of this computer. */
  function copySectionLink(tab: Tab | undefined, heading: BookmarkHeading | undefined): void {
    if (!tab?.path || !tab.doc || !heading) {
      showToast('There is no section heading here to link to.');
      return;
    }
    const view = wikis.get(tab.wikiRoot);
    const title = view ? wikis.pageTitle(view, tab.path) : null;
    window.lectern.copyText(sectionLink({ path: relativePath(tab.path, tab.wikiRoot), title, heading }));
    showToast(`Link copied. Paste it into a page of this folder, or into Quick Open (${shortcut('⌘K', 'Ctrl+K')}).`);
  }

  /** A link pasted into Quick Open leads only to pages of the open wiki, or to the open file. */
  function matchPastedLink(query: string): LinkMatch | null {
    return activeWiki
      ? matchLink(query, activeWiki.index, (path) => wikis.pageTitle(activeWiki, path))
      : matchFileLink(query, active?.path ?? null);
  }

  /** The right-click menu for a heading, on the page or in the sidebar. */
  async function showHeadingMenu(tab: Tab | undefined, heading: BookmarkHeading, event: MouseEvent): Promise<void> {
    const path = tab?.path;
    if (!tab || !path) return;
    const marked = isBookmarked(path, heading.id);
    const items: ContextMenuItem[] = [
      { id: 'bookmark', label: marked ? 'Remove Section Bookmark' : 'Bookmark This Section', enabled: !tab.gone },
      { id: 'copy-link', label: 'Copy Link to Section' },
    ];
    const wikiRoot = tab.wikiRoot;
    const choice = await window.lectern.contextMenu(items, event.clientX, event.clientY);
    if (choice === 'bookmark') toggleBookmarkFor(path, wikiRoot, heading);
    else if (choice === 'copy-link') copySectionLink(tab, heading);
  }

  /** Bookmark a page (of the wiki at `wikiRoot`, or a single file) or a section of it, or remove its bookmark. */
  function toggleBookmarkFor(path: string, wikiRoot: string | null, heading?: BookmarkHeading): void {
    if (isBookmarked(path, heading?.id)) {
      window.lectern.unbookmark(path, heading?.id);
      showToast('Bookmark removed.');
      return;
    }
    const view = wikis.get(wikiRoot);
    const dir = path.slice(0, path.lastIndexOf('/'));
    window.lectern.bookmark({
      path,
      title: view ? wikis.pageTitle(view, path) : (path.split('/').pop() ?? path),
      wikiRoot: view?.root ?? null,
      folderTitle: view?.title ?? dir.slice(dir.lastIndexOf('/') + 1),
      ...(heading ? { heading: { id: heading.id, text: heading.text } } : {}),
    });
    const what = heading ? 'Section bookmarked.' : 'Bookmarked.';
    showToast(`${what} It is on the start screen${view ? ' and in this folder’s sidebar' : ''}.`);
  }

  /** "Copy Path" uses the platform's separators, so it pastes into a terminal or Explorer as is. */
  function nativePath(path: string): string {
    return platform === 'win32' ? path.replace(/\//g, '\\') : path;
  }

  /** "Copy Relative Path": relative to the wiki root inside a wiki, else the file's own name. */
  function relativePath(path: string, wikiRoot: string | null): string {
    return wikis.get(wikiRoot)?.index.rel(path) ?? path.slice(path.lastIndexOf('/') + 1);
  }

  interface PathMenuTarget {
    /** Absolute path, forward slashes; null for an empty tab. */
    readonly path: string | null;
    readonly kind: 'file' | 'folder';
    readonly wikiRoot: string | null;
    /** Set when the menu is for a tab rather than a row in the sidebar. */
    readonly tab?: Tab;
    /** Set for a section's bookmark in the sidebar. */
    readonly heading?: BookmarkHeading;
  }

  /** The right-click menu for a tab, or a page or folder in the sidebar. */
  async function showPathMenu(event: MouseEvent, target: PathMenuTarget): Promise<void> {
    const { path, tab, heading } = target;
    const items: ContextMenuItem[] = [];
    if (path) {
      if (!tab && target.kind === 'file') items.push({ id: 'open-new-tab', label: 'Open in New Tab' });
      if (target.kind === 'file') items.push({ id: 'open-side', label: 'Open to the Side' }, { separator: true });
      if (target.kind === 'file') {
        const marked = isBookmarked(path, heading?.id);
        const loaded = !tab || (tab.doc !== null && !tab.gone);
        items.push(
          { id: 'bookmark', label: marked ? 'Remove Bookmark' : 'Bookmark Page', enabled: marked || loaded },
          { separator: true },
        );
      }
      items.push(
        { id: 'copy-path', label: 'Copy Path' },
        { id: 'copy-relative', label: 'Copy Relative Path' },
        { separator: true },
        { id: 'reveal', label: revealLabel },
      );
    }
    const exportable = exportableNode(target);
    if (exportable) {
      items.push(
        { separator: true },
        {
          id: 'export-book',
          // A folder, or a page that stands for its folder (a README inside it), exports as a folder.
          label:
            target.kind === 'folder' ||
            (exportable.node.dir && exportable.node.page?.startsWith(`${exportable.node.dir}/`))
              ? 'Export Folder as PDF…'
              : 'Export with Sub-pages as PDF…',
        },
      );
    }
    if (tab) {
      items.push(
        { separator: true },
        { id: 'close', label: 'Close Tab' },
        { id: 'close-others', label: 'Close Other Tabs', enabled: tabs.tabs.length > 1 },
      );
    }
    const choice = await window.lectern.contextMenu(items, event.clientX, event.clientY);
    switch (choice) {
      case 'open-new-tab':
        if (path) void tabs.open([{ path, kind: 'file' }], { background: true, anchor: heading?.id ?? null });
        break;
      case 'open-side':
        if (path) void tabs.openBeside(path, heading?.id ?? null);
        break;
      case 'bookmark':
        if (path) toggleBookmarkFor(path, target.wikiRoot, heading);
        break;
      case 'copy-path':
        if (path) {
          window.lectern.copyText(nativePath(path));
          showToast('Path copied.');
        }
        break;
      case 'copy-relative':
        if (path) {
          window.lectern.copyText(relativePath(path, target.wikiRoot));
          showToast('Relative path copied.');
        }
        break;
      case 'reveal':
        if (path && !(await window.lectern.revealPath(path))) showToast('That file is no longer there.');
        break;
      case 'export-book':
        if (exportable) void exportBook(exportable.view, [exportable.node], exportable.node.title);
        break;
      case 'close':
        if (tab) void tabs.close(tab.id);
        break;
      case 'close-others':
        if (tab) await closeOtherTabs(tab);
        break;
    }
  }

  /** The right-click menu for a link to another page. */
  async function showLinkMenu(from: Tab, target: string, anchor: string | null, event: MouseEvent): Promise<void> {
    const items: ContextMenuItem[] = [
      { id: 'here', label: 'Open Link' },
      { id: 'tab', label: 'Open Link in New Tab' },
      { id: 'side', label: 'Open Link to the Side' },
    ];
    const choice = await window.lectern.contextMenu(items, event.clientX, event.clientY);
    if (choice === 'here' || choice === 'tab' || choice === 'side') openLink(from, target, anchor, choice);
  }

  async function closeOtherTabs(keep: Tab): Promise<void> {
    await tabs.activate(keep.id);
    for (const t of [...tabs.tabs]) if (t.id !== keep.id) await tabs.close(t.id);
  }

  let printing = false;

  /**
   * Print the active document, or save it as a PDF. The print stylesheet shows only the document; first
   * every diagram and image is made ready, since off-screen ones are drawn lazily.
   */
  async function printDocument(mode: 'print' | 'pdf'): Promise<void> {
    const tab = tabs.active;
    if (!tab?.doc || !theme || !docView) {
      showToast('Open a document to print it.');
      return;
    }
    if (printing) return;
    printing = true;
    const view = docView;
    try {
      const restore = await view.preparePrint(printTheme(theme));
      try {
        if (mode === 'print') {
          await window.lectern.print();
        } else {
          const title = tab.doc.result.title || tabs.title(tab).replace(/\.[^.]+$/, '');
          const result = await window.lectern.exportPdf(title);
          if (result.ok) {
            const saved = result.path;
            showToast(`Saved “${saved.split('/').pop() ?? saved}”.`, revealLabel, () =>
              window.lectern.showExported(saved),
            );
          } else if (!result.canceled) {
            showToast(result.error ?? 'Could not save the PDF.');
          }
        }
      } finally {
        await restore();
      }
    } finally {
      printing = false;
    }
  }

  /**
   * Save a folder (or a page and its sub-pages, or the whole wiki) as one PDF: every page in tree order, with a
   * title block and contents, assembled into a hidden `.doc` that the print stylesheet prints on its own.
   */
  async function exportBook(view: WikiView, nodes: readonly WikiNode[], title: string): Promise<void> {
    if (printing || !theme) return;
    const entries = bookEntries(nodes);
    const pages = entries.flatMap((e) => (e.page === null ? [] : [e.page]));
    if (pages.length === 0) {
      showToast('There are no pages to export there.');
      return;
    }
    if (pages.length > MAX_BOOK_PAGES) {
      showToast(
        `“${title}” has ${pages.length} pages, more than the ${MAX_BOOK_PAGES} one PDF can take. Export one of its folders instead.`,
      );
      return;
    }
    const host = document.querySelector('.mdv');
    if (!host) return;
    printing = true;
    let book: HTMLElement | null = null;
    try {
      showToast(pages.length > 20 ? `Preparing ${pages.length} pages…` : 'Preparing the PDF…');
      const html = await loadBookPages(pages, async (rel) => {
        const abs = view.index.abs(rel);
        const read = await window.lectern.readDocument(abs);
        return read.ok ? (await renderWikiPage(read.file.text, abs, view, ui.settings.loadRemoteImages)).html : null;
      });
      book = assembleBook(document, {
        title,
        subtitle: title === view.title ? '' : view.title,
        note: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
        entries,
        html,
        abs: (rel) => view.index.abs(rel),
      });
      book.classList.add('book-print');
      host.append(book);
      document.documentElement.classList.add('printing-book');
      // Laid out off screen, so diagrams can be measured; images load eagerly.
      const images = [...book.querySelectorAll('img')].map((img) => {
        img.loading = 'eager';
        return img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
              window.setTimeout(resolve, 5000);
            });
      });
      await Promise.all([drawAllDiagrams(book, printTheme(theme)), document.fonts.ready, ...images]);
      const result = await window.lectern.exportPdf(title);
      if (result.ok) {
        const saved = result.path;
        showToast(`Saved “${saved.split('/').pop() ?? saved}”.`, revealLabel, () => window.lectern.showExported(saved));
      } else if (!result.canceled) {
        showToast(result.error ?? 'Could not save the PDF.');
      }
    } finally {
      book?.remove();
      document.documentElement.classList.remove('printing-book');
      printing = false;
    }
  }

  /** The tree nodes a right-click export covers: a folder, or a page with sub-pages. */
  function exportableNode(target: PathMenuTarget): { view: WikiView; node: WikiNode } | null {
    if (!target.path || target.tab) return null;
    const view = wikis.get(target.wikiRoot);
    const rel = view?.index.rel(target.path);
    if (!view || rel === null || rel === undefined) return null;
    const node = findNode(view.tree, (n) => (target.kind === 'folder' ? n.dir === rel : n.page === rel));
    return node && node.children.length > 0 ? { view, node } : null;
  }

  /** The mouse's own Back and Forward buttons. */
  function onMouseUp(event: MouseEvent): void {
    if (event.button !== 3 && event.button !== 4) return;
    const tab = tabs.active;
    if (!tab) return;
    event.preventDefault();
    void (event.button === 3 ? tabs.goBack(tab) : tabs.goForward(tab));
  }

  /** A tab dragged out of the window becomes its own window. */
  function detach(tab: Tab, x: number, y: number): void {
    if (!tab.path) return;
    const target: OpenTarget = tab.wikiRoot
      ? { path: tab.wikiRoot, kind: 'folder', page: tab.path }
      : { path: tab.path, kind: 'file' };
    window.lectern.detachTab(target, x, y);
    // The other half of a split tab stays here.
    void tabs.closePane(tab);
  }

  /** Open a linked PDF, image or document in its own app, or say why not. */
  async function openAttachment(target: string): Promise<void> {
    const name = target.split('/').pop() ?? target;
    switch (await window.lectern.openAttachment(target)) {
      case 'opened':
        break;
      case 'refused':
        showToast(`For safety, “${name}” is not opened from a document.`, revealLabel, () => {
          void window.lectern.revealPath(target);
        });
        break;
      case 'missing':
        showToast(`“${name}” was not found. It may have been renamed or moved.`);
        break;
      case 'outside':
        showToast(`“${name}” is outside the folder you opened.`);
        break;
      case 'failed':
        showToast(`No app could open “${name}”.`, revealLabel, () => void window.lectern.revealPath(target));
        break;
    }
  }

  /** Show a page in place, in a background tab, or beside the one being read. */
  function openPage(path: string, where: Where, anchor: PageAnchor | null = null, from = tabs.active): void {
    if (where === 'side') void tabs.openBeside(path, anchor);
    else if (where === 'tab' || !from)
      void tabs.open([{ path, kind: 'file' }], { background: where === 'tab', anchor });
    else void tabs.navigate(from, path, anchor);
  }

  function openLink(from: Tab, target: string, anchor: string | null, where: Where): void {
    // A link that could not be checked beforehand (outside the listed folder) may name any kind of file.
    if (/\.[a-z0-9]{1,8}$/i.test(target) && !MARKDOWN_FILE.test(target)) {
      void openAttachment(target);
      return;
    }
    openPage(target, where, anchor, from);
  }

  function loadImages(): void {
    const tab = tabs.active;
    if (!tab) return;
    void window.lectern.allowRemoteImages().then(() => tabs.allowRemoteImages());
  }

  async function openFile(): Promise<void> {
    const paths = await window.lectern.openFileDialog();
    await tabs.open(paths.map((path) => ({ path, kind: 'file' as const })));
  }

  async function openFolder(): Promise<void> {
    await tabs.open(await window.lectern.openFolderDialog());
  }

  function openQuick(query = ''): void {
    ui.overlay = 'none';
    quickQuery = query;
  }

  function closeQuick(): void {
    quickQuery = null;
    docView?.focus();
  }

  function onQuickResult(result: SearchResult, where: Where): void {
    closeQuick();
    openPage(result.path, where, result.anchor ?? null);
  }

  /** Split view: move to the other pane. */
  async function otherPane(): Promise<void> {
    if (!current?.side) return;
    tabs.focusPane(!current.sideFocused);
    await tick();
    docView?.focus();
  }

  async function closePane(tab: Tab): Promise<void> {
    const wasSplit = current?.side !== null;
    await tabs.closePane(tab);
    if (wasSplit) docView?.focus();
  }

  function tabLabel(tab: Tab): string {
    return tab.side ? `${tabs.title(tab)} | ${tabs.title(tab.side)}` : tabs.title(tab);
  }

  function toggleOverview(which: 'map' | 'health'): void {
    if (activeWiki) overview = overview === which ? null : which;
    else if (which === 'map') showToast('Open a folder or wiki to see how its pages link.');
    else showToast('Open a folder or wiki to check its pages.');
  }

  function closeOverview(): void {
    overview = null;
    docView?.focus();
  }

  // The view belongs to one wiki: it closes when that is no longer the one being read.
  // Its root is compared by value, since every change to the wiki's files makes a new view of it.
  const overviewRoot = $derived(activeWiki?.root ?? null);
  $effect(() => {
    void overviewRoot;
    overview = null;
  });

  async function openInEditor(): Promise<void> {
    const path = tabs.active?.path;
    if (!path) return;
    const result = await window.lectern.openInEditor(path);
    if (!result.ok) showToast(result.error ?? 'Could not open the editor.');
  }

  async function locate(tab: Tab): Promise<void> {
    if (!tab.path) return;
    const picked = await window.lectern.locateFile(tab.path);
    if (picked) await tabs.relocate(tab, picked);
  }

  function onMenu(command: MenuCommand): void {
    const tab = tabs.active;
    switch (command) {
      case 'open-file':
        void openFile();
        break;
      case 'new-tab':
        tabs.newTab();
        break;
      case 'close-tab':
        // In split view this closes the pane being read, and the tab with its last one.
        if (tab) void closePane(tab);
        break;
      case 'next-tab':
        void tabs.cycle(1);
        break;
      case 'prev-tab':
        void tabs.cycle(-1);
        break;
      case 'back':
        if (tab) void tabs.goBack(tab);
        break;
      case 'forward':
        if (tab) void tabs.goForward(tab);
        break;
      case 'next-heading':
        docView?.stepHeading(1);
        break;
      case 'prev-heading':
        docView?.stepHeading(-1);
        break;
      case 'toggle-sidebar':
        toggleRail();
        break;
      case 'theme-panel':
        toggleThemePanel();
        break;
      case 'text-bigger':
        if (reader) setReader({ size: stepSize(reader.size, 1) });
        break;
      case 'text-smaller':
        if (reader) setReader({ size: stepSize(reader.size, -1) });
        break;
      case 'text-reset':
        setReader({ size: 'm' });
        break;
      case 'reload':
        if (tab?.path) void tabs.reload(tab, { notify: false });
        break;
      case 'open-in-editor':
        void openInEditor();
        break;
      case 'toggle-bookmark':
        toggleBookmark();
        break;
      case 'toggle-bookmark-section':
        toggleSectionBookmark();
        break;
      case 'copy-section-link':
        copySectionLink(tabs.active, outline[scrolled[reading].activeHeading]);
        break;
      case 'open-folder':
        void openFolder();
        break;
      case 'quick-open':
        if (quickQuery === null) openQuick();
        else closeQuick();
        break;
      case 'focus-mode':
        toggleFocus();
        break;
      case 'split-view':
        void tabs.toggleSplit().then(() => docView?.focus());
        break;
      case 'other-pane':
        void otherPane();
        break;
      case 'link-map':
        toggleOverview('map');
        break;
      case 'wiki-health':
        toggleOverview('health');
        break;
      case 'find':
        finding = !finding;
        break;
      case 'print':
        void printDocument('print');
        break;
      case 'export-pdf':
        void printDocument('pdf');
        break;
      case 'export-wiki-pdf':
        if (activeWiki) void exportBook(activeWiki, activeWiki.tree, activeWiki.title);
        else showToast('Open a folder or wiki to export it as one PDF.');
        break;
    }
  }

  // Windows: a lone Alt press opens the application menu from the rail's menu button.
  let altAlone = false;
  function onKeydown(event: KeyboardEvent): void {
    altAlone = event.key === 'Alt' && !event.repeat;
    if (event.key === 'Escape') {
      if (ui.overlay !== 'none') ui.overlay = 'none';
      else if (ui.rail === 'on' && isNarrow()) ui.rail = 'auto';
    }
  }
  function onKeyup(event: KeyboardEvent): void {
    if (!mac && event.key === 'Alt' && altAlone) rail?.openMenu();
    altAlone = false;
  }

  function onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }

  async function onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    const targets = await window.lectern.openDropped(files);
    if (targets.length === 0) showToast('Drop Markdown files (.md, .markdown) or a folder.');
    else await tabs.open(targets);
  }

  onMount(() => {
    const hooks = (key: PaneKey): DocViewHooks => ({
      scrollTop: () => views[key]?.scrollTop() ?? 0,
      captureAnchor: () => views[key]?.captureAnchor() ?? null,
      afterRender: (opts) => views[key]?.afterRender(opts),
    });
    tabs.views = { main: hooks('main'), side: hooks('side') };
    const offs = [
      window.lectern.onMenu(onMenu),
      window.lectern.onOpenPaths((targets) => void tabs.open(targets)),
      window.lectern.onWikiUpdate((snapshot) => void tabs.handleWikiUpdate(snapshot)),
      window.lectern.onWikiRecent((recent) => wikis.setRecent(recent)),
      window.lectern.onWikiLinks(() => wikis.linksVersion++),
      window.lectern.onFsEvent((e) => void tabs.handleFsEvent(e)),
      window.lectern.onThemes((themes) => {
        ui.themes = themes;
        preview = {};
      }),
      window.lectern.onSystemDark((dark) => (systemDark = dark)),
      window.lectern.onUpdate(noteUpdate),
      window.lectern.onState((state) => {
        ui.persisted = state;
      }),
      window.lectern.onSettings((settings) => {
        const remoteChanged = settings.loadRemoteImages !== ui.settings.loadRemoteImages;
        const readmeChanged = settings.folderReadmeAsPage !== ui.settings.folderReadmeAsPage;
        ui.settings = settings;
        // README as folder page changes the tree, titles and where folder links lead: rebuild, then re-render.
        if (readmeChanged) wikis.rebuildAll();
        if (remoteChanged || readmeChanged) void tabs.rerenderAll();
      }),
      window.lectern.win.onMaximized((m) => {
        ui.maximized = m;
      }),
    ];
    void (async () => {
      const [info, settings, persisted, themes, dark] = await Promise.all([
        window.lectern.appInfo(),
        window.lectern.getSettings(),
        window.lectern.getState(),
        window.lectern.listThemes(),
        window.lectern.systemDark(),
      ]);
      systemDark = dark;
      ui.update = await window.lectern.getUpdate();
      ui.info = info;
      ui.settings = settings;
      ui.persisted = persisted;
      ui.themes = themes;
      const session = await window.lectern.takeSession();
      if (session) tabs.restore(session);
      restored = true;
      // Files waiting to open come to the front; otherwise the tab that was active does.
      await tabs.open(await window.lectern.takePendingPaths());
      await tabs.wakeActive();
    })();
    return () => offs.forEach((off) => off());
  });
</script>

<svelte:window
  onkeydown={onKeydown}
  onkeyup={onKeyup}
  ondragover={onDragOver}
  ondrop={onDrop}
  onpointermove={onPointerMove}
  onpointerdown={onPointerDown}
  onmouseup={onMouseUp}
/>

{#snippet docPane(tab: Tab, side: boolean)}
  {@const key = side ? 'side' : 'main'}
  {@const at = scrolled[key]}
  {#if tab.gone}
    <div class="banner" role="status">
      <span class="msg">
        <strong>{tab.path?.split('/').pop()}</strong> was moved or deleted on disk. You are reading the last copy that loaded.
      </span>
      <button class="btn" onclick={() => void locate(tab)}>Locate file…</button>
      <button class="btn" onclick={() => void closePane(tab)}>{current?.side ? 'Close pane' : 'Close tab'}</button>
    </div>
  {/if}
  {#if theme}
    <DocView
      bind:this={views[key]}
      {tab}
      name={current?.side ? `Document: ${tabs.title(tab)}` : 'Document'}
      {theme}
      homeDir={ui.info?.homeDir}
      wiki={wikis.get(tab.wikiRoot)}
      onInternal={(target, anchor, where) => openLink(tab, target, anchor, where)}
      onAttachment={(target) => void openAttachment(target)}
      onOpenPage={(path, where) => openPage(path, where, null, tab)}
      onLinkMenu={(target, anchor, event) => void showLinkMenu(tab, target, anchor, event)}
      onHeadingMenu={(heading, event) => void showHeadingMenu(tab, heading, event)}
      onLoadImages={loadImages}
      onSearch={(q) => openQuick(q)}
      bind:activeHeading={scrolled[key].activeHeading}
      bind:progress={scrolled[key].progress}
      bind:long={scrolled[key].long}
      bind:pastFirstScreen={scrolled[key].pastFirstScreen}
    />
  {/if}
  {#if at.pastFirstScreen && at.long && tab.doc}
    <button class="btn totop" onclick={() => views[key]?.toTop()}>
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" />
      </svg>Back to top
    </button>
  {/if}
{/snippet}

<div class={rootClass}>
  {#if current?.path}
    <Rail
      bind:this={rail}
      {outline}
      active={scrolled[reading].activeHeading}
      hasDocument={Boolean(active?.doc)}
      wiki={activeWiki}
      currentPath={active?.path ?? current.path}
      {platform}
      {shortcut}
      onGo={(i) => docView?.goToHeading(i)}
      onJump={() => openQuick()}
      onOpenPage={openPage}
      onAttachment={(target) => void openAttachment(target)}
      onToggleNode={(id) => activeWiki && wikis.toggle(activeWiki, id)}
      pinned={Boolean(activeWiki && ui.persisted.pinned.some((p) => p.path === activeWiki.root))}
      onTogglePin={() => {
        if (!activeWiki) return;
        if (ui.persisted.pinned.some((p) => p.path === activeWiki.root)) window.lectern.unpin(activeWiki.root);
        else window.lectern.pin({ path: activeWiki.root, title: activeWiki.title });
      }}
      onLinkMap={() => toggleOverview('map')}
      onHealth={() => toggleOverview('health')}
      bookmarks={wikiBookmarks}
      onPathMenu={(path, kind, event, heading) =>
        void showPathMenu(event, { path, kind, wikiRoot: activeWiki?.root ?? null, ...(heading ? { heading } : {}) })}
      onHeadingMenu={(heading, event) => void showHeadingMenu(active, heading, event)}
    />
  {/if}

  <div class="col">
    <TopBar
      tabs={tabs.tabs}
      activeId={tabs.activeId}
      label={tabLabel}
      {platform}
      themeName={theme?.name ?? 'Paper'}
      maximized={ui.maximized}
      canOpenInEditor={Boolean(active?.path && !active.gone)}
      onActivate={(id) => void tabs.activate(id)}
      onClose={(id) => void tabs.close(id)}
      onNewTab={() => tabs.newTab()}
      onToggleRail={toggleRail}
      onToggleTheme={toggleThemePanel}
      onSearch={() => openQuick()}
      onDetach={detach}
      onOpenInEditor={() => void openInEditor()}
      {bookmarked}
      canBookmark={Boolean(active?.path && active.doc && !active.gone)}
      onToggleBookmark={toggleBookmark}
      canBack={Boolean(active && active.back.length > 0)}
      canForward={Boolean(active && active.forward.length > 0)}
      onBack={() => active && void tabs.goBack(active)}
      onForward={() => active && void tabs.goForward(active)}
      onTabMenu={(tab, event) =>
        void showPathMenu(event, { path: tab.path, kind: 'file', wikiRoot: tab.wikiRoot, tab })}
    />
    {#if scrolled[reading].long && active?.doc}
      <div class="progress" aria-hidden="true">
        <span style:width="{Math.round(scrolled[reading].progress * 100)}%"></span>
      </div>
    {/if}
    {#if finding && active?.doc}
      <FindBar
        root={docView?.content() ?? null}
        docKey={active.doc.result.html}
        onClose={() => {
          finding = false;
          docView?.focus();
        }}
      />
    {/if}

    <div class="work">
      {#if current?.path && theme}
        <SplitPanes
          tab={current}
          label={(t) => tabs.title(t)}
          page={docPane}
          onFocusPane={(side) => tabs.focusPane(side)}
          onClosePane={(t) => void closePane(t)}
          onShare={(share) => (current.share = share)}
        />
      {:else}
        <StartView
          pinned={ui.persisted.pinned}
          bookmarks={ui.persisted.bookmarks}
          recent={ui.persisted.recent}
          homeDir={ui.info?.homeDir}
          version={ui.info?.version}
          releaseNotesSeen={ui.persisted.releaseNotesSeen}
          firstVersion={ui.persisted.firstVersion}
          update={ui.update}
          {shortcut}
          onOpenFile={() => void openFile()}
          onOpenFolder={() => void openFolder()}
          onOpen={(t, headingId) => void openTarget(t, headingId)}
        />
      {/if}
      {#if ui.overlay === 'theme' && theme && reader}
        <ThemePanel
          themes={ui.themes}
          current={theme}
          {reader}
          wikiTitle={wikis.get(themeRoot)?.title ?? null}
          wikiOverride={wikiThemeId !== undefined}
          onPick={pickTheme}
          {matchSystem}
          {systemDark}
          lightId={ui.persisted.theme}
          darkId={ui.persisted.darkTheme}
          onMatchSystem={(on) => void setMatchSystem(on)}
          onPickFor={(slot, id) =>
            void (slot === 'dark' ? window.lectern.setDarkTheme(id) : window.lectern.setTheme(id))}
          onReader={setReader}
          onPreviewToken={(token, value) => {
            preview = { ...preview, [token]: value };
          }}
          onEditToken={(token, value) => void editToken(token, value)}
          onDuplicate={() => void duplicateTheme()}
          onToggleWikiOverride={toggleWikiOverride}
          onClose={() => {
            ui.overlay = 'none';
          }}
        />
      {/if}
    </div>

    {#if quickQuery !== null}
      <QuickOpen
        wikiRoot={activeWiki?.root ?? null}
        wikiTitle={activeWiki?.title ?? null}
        headings={active?.doc?.result.toc.filter((h) => h.level <= 4) ?? []}
        currentPath={active?.path ?? null}
        recentPages={tabs.recentPages}
        recentFiles={ui.persisted.recent}
        initialQuery={quickQuery}
        matchLink={matchPastedLink}
        {shortcut}
        onOpen={onQuickResult}
        onClose={closeQuick}
      />
    {/if}

    {#if overview === 'map' && activeWiki && theme}
      <LinkMap wiki={activeWiki} currentPath={active?.path ?? null} {theme} onOpen={openPage} onClose={closeOverview} />
    {:else if overview === 'health' && activeWiki}
      <WikiHealth wiki={activeWiki} onOpen={openPage} onClose={closeOverview} />
    {/if}

    {#if ui.toast}
      <div class="toast" role="status">
        <span class="dot" aria-hidden="true"></span><span>{ui.toast.message}</span>
        {#if ui.toast.action}
          <button
            class="btn"
            onclick={() => {
              ui.toast?.action?.();
              dismissToast();
            }}
          >
            {ui.toast.actionLabel}
          </button>
        {/if}
      </div>
    {/if}
  </div>
</div>
