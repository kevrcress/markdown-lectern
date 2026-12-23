/**
 * The typed bridge between the renderer and the main process. The preload exposes exactly this object as
 * `window.lectern`; the renderer has no other way to reach the filesystem or Electron.
 */
import type { ReaderPrefs, Theme } from '@lectern/renderer-core/themes';
import type { WikiListingEntry } from '@lectern/renderer-core/wiki';

export interface DocumentFile {
  /** Absolute path with forward slashes. */
  readonly path: string;
  readonly text: string;
  readonly mtimeMs: number;
  /** Set when the file was not valid UTF-8 and was decoded as Windows-1252 instead. */
  readonly encoding?: 'windows-1252';
}

export type ReadResult =
  | { readonly ok: true; readonly file: DocumentFile }
  | { readonly ok: false; readonly error: string; readonly outside?: boolean };

export interface AppInfo {
  readonly platform: 'darwin' | 'win32' | 'linux';
  /** Home folder with forward slashes, for `~/…` breadcrumbs. */
  readonly homeDir: string;
  readonly version: string;
}

/** Files around a single open document, so links can be checked without a wiki. */
export interface FolderContext {
  /** The folder the listing is relative to (the document's folder), forward slashes. */
  readonly root: string;
  /** Relative paths, forward slashes. */
  readonly files: readonly string[];
  /** False when the listing hit its size or depth limit; unknown targets must not be called broken. */
  readonly complete: boolean;
}

/** Something to open: a Markdown file (single-file view) or a folder (wiki view). */
export interface OpenTarget {
  /** Absolute path, forward slashes. */
  readonly path: string;
  readonly kind: 'file' | 'folder';
  /** For a folder: the page to show instead of the wiki's first page (tab drag-out). */
  readonly page?: string;
}

/** Everything the renderer needs to show a wiki: its listing (for the tree and link checks) and `.order` files. */
/** A wiki's most recently changed pages, newest first. */
export interface WikiRecent {
  readonly root: string;
  readonly pages: readonly { readonly path: string; readonly mtimeMs: number }[];
}

export interface WikiSnapshot {
  /** Absolute root, forward slashes. */
  readonly root: string;
  readonly title: string;
  readonly listing: readonly WikiListingEntry[];
  /** Folder (root-relative, '' for the root) → `.order` file text. */
  readonly orders: Readonly<Record<string, string>>;
  /** True when pages may be missing: the scan hit its page or folder limit, or a folder was unreadable. */
  readonly truncated: boolean;
  /** True when non-Markdown files were left out, so links to them cannot be checked. Pages are complete. */
  readonly filesTruncated: boolean;
  /** Hidden folders were scanned ("Show Hidden Folders"); the tree shows them too. */
  readonly showHidden: boolean;
}

export interface SearchResult {
  readonly kind: 'page' | 'heading' | 'text';
  /** Absolute path of the page. */
  readonly path: string;
  /** Title of the page the result belongs to. */
  readonly title: string;
  /** The row's text: the page title, the heading, or a snippet of body text. */
  readonly text: string;
  /** Heading id to scroll to, for heading results. */
  readonly anchor?: string;
  /** Where the result lives: the folder for a page, the page for a heading or text. */
  readonly where: string;
  /** Start and length of the match within `text`, for highlighting. Absent for fuzzy matches. */
  readonly hit?: readonly [number, number];
  readonly fuzzy?: boolean;
}

export interface SearchResponse {
  readonly results: readonly SearchResult[];
  /** The index is still being built, so results may be missing pages. */
  readonly indexing: boolean;
  /** The wiki is larger than the scan or index budgets, so search does not cover every page. */
  readonly incomplete: boolean;
}

/** The pages that link to one page. */
export interface Backlinks {
  /** By path; each page's links in the order they appear on it. */
  readonly pages: readonly {
    readonly path: string;
    /** Each link's own text and the text around it. */
    readonly links: readonly { readonly text: string; readonly before: string; readonly after: string }[];
  }[];
  /** Pages are still being read, so some may be missing. */
  readonly indexing: boolean;
}

/** A wiki's pages and the links between them. */
export interface WikiGraph {
  /** Absolute paths of every page, linked or not. */
  readonly pages: readonly string[];
  /** Pairs of indexes into `pages`: from, to. One pair however many times a page links to another. */
  readonly links: readonly (readonly [number, number])[];
  readonly indexing: boolean;
  /** The wiki is larger than the scan or index budgets, so some links may be missing. */
  readonly incomplete: boolean;
}

/** A link or image on a page that leads nowhere. */
export interface PageProblem {
  readonly kind: 'link' | 'image';
  /** The link's `href` as written, or the image's path as the page shows it. */
  readonly ref: string;
  /** Where it points. */
  readonly target: string;
  /** The link's own text and the text around it; empty for an image. */
  readonly text: string;
  readonly before: string;
  readonly after: string;
}

export interface PageHealth {
  readonly path: string;
  /** When the file last changed; null until it has been read. */
  readonly mtimeMs: number | null;
  /** Another page links to this one. */
  readonly linked: boolean;
  readonly problems: readonly PageProblem[];
}

/** What needs fixing in a wiki. */
export interface WikiHealth {
  readonly pages: readonly PageHealth[];
  /** Pages are still being read. */
  readonly indexing: boolean;
  /** The wiki is larger than the scan or index budgets, so not every link was read. */
  readonly incomplete: boolean;
  /** Some files could not be listed, so links to them are not called broken. */
  readonly unchecked: boolean;
}

export interface RecentItem {
  readonly path: string;
  readonly kind: 'file' | 'folder';
  readonly title: string;
  readonly at: number;
}

export type FsEventKind = 'change' | 'unlink' | 'add';

export interface FsEvent {
  /** Absolute path, forward slashes. */
  readonly path: string;
  readonly kind: FsEventKind;
}

/** A theme the user can pick, with any problems found while parsing it. */
export interface ThemeEntry extends Theme {
  readonly warnings: readonly string[];
  /** Absolute path of the theme file, for user themes. */
  readonly file?: string;
}

/** User-editable settings, stored as `settings.json` in the app's user-data folder. */
export interface Settings {
  /** Command for "Open in editor", for example `code` or `subl -w`. Null uses the system's default text editor. */
  readonly editorCommand: string | null;
  /** Load http(s) images in documents. Off by default. */
  readonly loadRemoteImages: boolean;
  /** Scan and show hidden folders (`.github`, `.claude`…) in opened folders. Off by default. */
  readonly showHiddenFolders: boolean;
  /** A folder's `README.md` (or `index.md`) is the folder's own page in the tree. On by default. */
  readonly folderReadmeAsPage: boolean;
  /** Bring back the windows and tabs from last time when the app starts. On by default. */
  readonly reopenTabs: boolean;
  /** Ask GitHub once per launch whether a newer version has been released. Off until the user turns it on. */
  readonly checkForUpdates: boolean;
  /** Wiki Health marks pages not changed for this many months. 0 marks none. */
  readonly staleAfterMonths: number;
}

/** A newer version of the app, found by the new-version check. */
export interface UpdateInfo {
  readonly version: string;
  /** The release's page on GitHub. */
  readonly url: string;
}

/** App state the user does not edit by hand: the chosen theme and reader overrides per theme. */
export interface PersistedState {
  /** The chosen theme; with `darkTheme` set, the theme for light mode. */
  readonly theme: string;
  /** Follow the system's light or dark mode: the theme for dark mode. Null uses `theme` always. */
  readonly darkTheme: string | null;
  readonly reader: Readonly<Record<string, ReaderPrefs>>;
  /** Most recent first. Files are pages or single files; folders are wikis. */
  readonly recent: readonly RecentItem[];
  /** Wikis pinned to the start screen, in the order they were pinned. */
  readonly pinned: readonly PinnedItem[];
  /** Bookmarked pages, in the order they were bookmarked. */
  readonly bookmarks: readonly BookmarkItem[];
  /** Per-wiki theme overrides: wiki root → theme id. */
  readonly wikiTheme: Readonly<Record<string, string>>;
  /** The newest release whose notes were dismissed on the start screen; null before the first dismissal. */
  readonly releaseNotesSeen: string | null;
  /** The version the app was first run at; null when that was before this was recorded. */
  readonly firstVersion: string | null;
}

export interface PinnedItem {
  readonly path: string;
  readonly title: string;
}

/** A heading as a bookmark remembers it. */
export interface BookmarkHeading {
  readonly id: string;
  readonly text: string;
}

/** A bookmarked page (a page of a wiki, or a single file), or one section of it. */
export interface BookmarkItem {
  readonly path: string;
  readonly title: string;
  /** The wiki the page belongs to; null for a single file. Reopening opens the wiki at this page. */
  readonly wikiRoot: string | null;
  /** The group heading on the start screen: the wiki's title, or the file's folder name. */
  readonly folderTitle: string;
  /** Set when the bookmark is for a section: the page opens at this heading. */
  readonly heading?: BookmarkHeading;
}

export type MenuCommand =
  | 'open-file'
  | 'open-folder'
  | 'new-tab'
  | 'close-tab'
  | 'next-tab'
  | 'prev-tab'
  | 'back'
  | 'forward'
  | 'next-heading'
  | 'prev-heading'
  | 'toggle-sidebar'
  | 'theme-panel'
  | 'text-bigger'
  | 'text-smaller'
  | 'text-reset'
  | 'reload'
  | 'open-in-editor'
  | 'toggle-bookmark'
  | 'toggle-bookmark-section'
  | 'copy-section-link'
  | 'quick-open'
  | 'focus-mode'
  | 'link-map'
  | 'wiki-health'
  | 'split-view'
  | 'other-pane'
  | 'find'
  | 'print'
  | 'export-pdf'
  | 'export-wiki-pdf';

/** One row of a native context menu. The renderer describes the menu; main shows it. */
export type ContextMenuItem =
  { readonly id: string; readonly label: string; readonly enabled?: boolean } | { readonly separator: true };

export type ExportPdfResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly canceled?: boolean; readonly error?: string };

/** A position in a document that survives a re-render: a heading id and the offset below it. */
export interface ScrollAnchor {
  readonly id: string | null;
  readonly offset: number;
}

/** A page that was open, remembered so a window can be brought back. */
export interface SessionPage {
  readonly path: string;
  /** The tab's wiki, or null for a single file. */
  readonly wikiRoot: string | null;
  readonly title: string;
  /** Where the reader was, or null for the top of the page. */
  readonly place: ScrollAnchor | null;
}

/** An open tab: a page, and in split view the one beside it. */
export interface SessionTab extends SessionPage {
  readonly side?: SessionPage & {
    /** The reader was in the side pane. */
    readonly focused: boolean;
    /** The first pane's share of the space, 0 to 1. */
    readonly share: number;
  };
}

export interface WindowSession {
  readonly tabs: readonly SessionTab[];
  /** Index of the active tab, or -1 when the start screen was showing. */
  readonly active: number;
}

/** What came of opening a file a document links to. `refused`: a type that is never launched from a document. */
export type AttachmentResult = 'opened' | 'refused' | 'missing' | 'outside' | 'failed';

export type Unsubscribe = () => void;

export interface LecternApi {
  /** Platform, for chrome differences (traffic lights vs. window buttons, shortcut labels). */
  readonly platform: 'darwin' | 'win32' | 'linux';
  appInfo(): Promise<AppInfo>;

  /** Files and folders waiting to open in this window (command line, Finder, a second launch, the menu). */
  takePendingPaths(): Promise<OpenTarget[]>;
  onOpenPaths(cb: (targets: OpenTarget[]) => void): Unsubscribe;
  /** Tabs to bring back in this window, from last time or because its page was reloaded, or null. */
  takeSession(): Promise<WindowSession | null>;
  /** Tell the main process which tabs this window has open. */
  reportSession(session: WindowSession): void;
  /** Show the Open dialog. Returns the chosen Markdown files, already granted. */
  openFileDialog(): Promise<string[]>;
  /** Show the Open Folder dialog. Returns the chosen folder, already granted, or nothing. */
  openFolderDialog(): Promise<OpenTarget[]>;
  /** Show the Open dialog to find a moved file. Returns its path, or null. */
  locateFile(previousPath: string): Promise<string | null>;
  /** Targets for files and folders dropped on the window. Only Markdown files and folders are accepted. */
  openDropped(files: readonly File[]): Promise<OpenTarget[]>;

  /** Scan a granted folder as a wiki and start watching it for this window. */
  wikiOpen(root: string): Promise<WikiSnapshot | null>;
  /** Stop watching a wiki for this window (when its last tab closes). */
  wikiClose(root: string): void;
  /** The wiki's tree changed on disk (pages or `.order` files added, removed or renamed). */
  onWikiUpdate(cb: (snapshot: WikiSnapshot) => void): Unsubscribe;
  /** A wiki's most recently changed pages, sent as pages change. */
  onWikiRecent(cb: (recent: WikiRecent) => void): Unsubscribe;
  /** Quick-open search across a wiki's pages, headings and text. */
  search(root: string, query: string): Promise<SearchResponse>;
  /** The pages of an open wiki that link to `path`. */
  backlinks(root: string, path: string): Promise<Backlinks>;
  /** Every page of an open wiki and the links between them. */
  wikiGraph(root: string): Promise<WikiGraph>;
  /** Every page of an open wiki with its broken links, missing images and last change. */
  wikiHealth(root: string): Promise<WikiHealth>;
  /** The links of the wiki at `root` changed: ask again. */
  onWikiLinks(cb: (root: string) => void): Unsubscribe;
  /** Remember an opened file or wiki for the start screen and quick open. */
  noteRecent(item: Omit<RecentItem, 'at'>): void;
  forgetRecent(path: string): void;
  /** Reopen an item from the recent, pinned or bookmarks list (grants it again in a new session). */
  openKnown(path: string): Promise<OpenTarget[]>;
  pin(item: PinnedItem): void;
  unpin(path: string): void;
  /** Bookmark a page that is open in this session. */
  bookmark(item: BookmarkItem): void;
  /** Remove a page's bookmark, or with `headingId` the bookmark of that section. */
  unbookmark(path: string, headingId?: string): void;

  /** Copy a theme into a new user JSON theme. Returns the new theme's id. */
  duplicateTheme(id: string): Promise<string | null>;
  /** Change one token of a user theme on disk (JSON rewritten, CSS edited in place). */
  setThemeToken(id: string, token: string, value: string): Promise<{ ok: boolean; error?: string }>;
  /** Open a user theme's file in the editor. */
  openThemeFile(id: string): Promise<void>;
  /** Use a theme for one wiki only, or clear the override with null. */
  setWikiTheme(root: string, id: string | null): Promise<void>;
  /** Hide the start screen's release notes until a release newer than `version`. */
  dismissReleaseNotes(version: string): void;

  /** Move a tab into a new window at a screen position (tab drag-out). */
  detachTab(target: OpenTarget, screenX: number, screenY: number): void;
  /** Focus mode on macOS hides the traffic lights until the top bar is revealed. */
  setWindowButtonsVisible(visible: boolean): void;

  /** Read a Markdown document. Only paths under folders the user opened are allowed. */
  readDocument(path: string): Promise<ReadResult>;
  /** List the files around a document, for link checking. */
  folderContext(path: string): Promise<FolderContext>;
  watch(path: string): void;
  unwatch(path: string): void;
  onFsEvent(cb: (event: FsEvent) => void): Unsubscribe;
  /** URL the renderer may use to load a local image under a granted folder. */
  assetUrl(path: string): string;
  /** Let this window load http(s) images (the document's "Load images" action). */
  allowRemoteImages(): Promise<void>;

  /** Open an http(s) URL in the default browser. Any other scheme is refused. */
  openExternal(url: string): Promise<boolean>;
  openInEditor(path: string): Promise<{ ok: boolean; error?: string }>;
  /** Open a linked local file (a PDF, an image, a document) in the system's default app for it. */
  openAttachment(path: string): Promise<AttachmentResult>;

  getSettings(): Promise<Settings>;
  onSettings(cb: (settings: Settings) => void): Unsubscribe;
  openSettingsFile(): Promise<void>;
  getState(): Promise<PersistedState>;
  onState(cb: (state: PersistedState) => void): Unsubscribe;
  setTheme(id: string): Promise<void>;
  /** Follow the system's light or dark mode with this theme for dark mode, or stop following it with null. */
  setDarkTheme(id: string | null): Promise<void>;
  setReader(themeId: string, prefs: ReaderPrefs): Promise<void>;
  listThemes(): Promise<ThemeEntry[]>;
  onThemes(cb: (themes: ThemeEntry[]) => void): Unsubscribe;
  /** Whether the system is in dark mode, and changes to it. */
  systemDark(): Promise<boolean>;
  onSystemDark(cb: (dark: boolean) => void): Unsubscribe;
  /** A newer version found by the new-version check, or null; and changes to it. */
  getUpdate(): Promise<UpdateInfo | null>;
  onUpdate(cb: (update: UpdateInfo | null) => void): Unsubscribe;
  /** Open the newer version's release page in the browser. */
  openUpdate(): void;
  openThemesFolder(): Promise<void>;

  /**
   * Show a native context menu at (x, y) in the window. Resolves to the id of the chosen item, or null
   * when the menu closes without a choice.
   */
  contextMenu(items: readonly ContextMenuItem[], x: number, y: number): Promise<string | null>;
  /** Put text on the clipboard. */
  copyText(text: string): void;
  /** Show a file or folder under a granted folder in Finder or File Explorer. False if it is not there. */
  revealPath(path: string): Promise<boolean>;
  /** Save this window's document as a PDF where the user chooses. `name` is the suggested file name. */
  exportPdf(name: string): Promise<ExportPdfResult>;
  /** Show the system print dialog for this window's document. */
  print(): Promise<void>;
  /** Show a PDF saved by exportPdf in Finder or File Explorer. */
  showExported(path: string): void;

  onMenu(cb: (command: MenuCommand) => void): Unsubscribe;
  readonly win: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    /** Show the application menu (Windows menu button). */
    popupMenu(x: number, y: number): void;
    onMaximized(cb: (maximized: boolean) => void): Unsubscribe;
  };
}

/** IPC channel names, shared by main and preload so they cannot drift. */
export const IPC = {
  appInfo: 'lectern:app-info',
  takePendingPaths: 'lectern:take-pending-paths',
  openPaths: 'lectern:open-paths',
  takeSession: 'lectern:take-session',
  reportSession: 'lectern:report-session',
  openFileDialog: 'lectern:open-file-dialog',
  openFolderDialog: 'lectern:open-folder-dialog',
  wikiOpen: 'lectern:wiki-open',
  wikiClose: 'lectern:wiki-close',
  wikiUpdate: 'lectern:wiki-update',
  wikiRecent: 'lectern:wiki-recent',
  search: 'lectern:search',
  backlinks: 'lectern:backlinks',
  wikiGraph: 'lectern:wiki-graph',
  wikiHealth: 'lectern:wiki-health',
  wikiLinks: 'lectern:wiki-links',
  noteRecent: 'lectern:note-recent',
  forgetRecent: 'lectern:forget-recent',
  openKnown: 'lectern:open-known',
  pin: 'lectern:pin',
  unpin: 'lectern:unpin',
  bookmark: 'lectern:bookmark',
  unbookmark: 'lectern:unbookmark',
  duplicateTheme: 'lectern:duplicate-theme',
  setThemeToken: 'lectern:set-theme-token',
  openThemeFile: 'lectern:open-theme-file',
  setWikiTheme: 'lectern:set-wiki-theme',
  dismissReleaseNotes: 'lectern:dismiss-release-notes',
  detachTab: 'lectern:detach-tab',
  setWindowButtons: 'lectern:set-window-buttons',
  locateFile: 'lectern:locate-file',
  openDropped: 'lectern:open-dropped',
  readDocument: 'lectern:read-document',
  folderContext: 'lectern:folder-context',
  watch: 'lectern:watch',
  unwatch: 'lectern:unwatch',
  fsEvent: 'lectern:fs-event',
  allowRemoteImages: 'lectern:allow-remote-images',
  openExternal: 'lectern:open-external',
  openInEditor: 'lectern:open-in-editor',
  openAttachment: 'lectern:open-attachment',
  getSettings: 'lectern:get-settings',
  settings: 'lectern:settings',
  openSettingsFile: 'lectern:open-settings-file',
  getState: 'lectern:get-state',
  state: 'lectern:state',
  setTheme: 'lectern:set-theme',
  setDarkTheme: 'lectern:set-dark-theme',
  setReader: 'lectern:set-reader',
  listThemes: 'lectern:list-themes',
  getSystemDark: 'lectern:get-system-dark',
  systemDark: 'lectern:system-dark',
  getUpdate: 'lectern:get-update',
  update: 'lectern:update',
  openUpdate: 'lectern:open-update',
  themes: 'lectern:themes',
  openThemesFolder: 'lectern:open-themes-folder',
  menu: 'lectern:menu',
  contextMenu: 'lectern:context-menu',
  copyText: 'lectern:copy-text',
  revealPath: 'lectern:reveal-path',
  exportPdf: 'lectern:export-pdf',
  print: 'lectern:print',
  showExported: 'lectern:show-exported',
  winMinimize: 'lectern:win-minimize',
  winToggleMaximize: 'lectern:win-toggle-maximize',
  winClose: 'lectern:win-close',
  winPopupMenu: 'lectern:win-popup-menu',
  winMaximized: 'lectern:win-maximized',
} as const;

/** Custom scheme serving the app's own renderer files in production. */
export const APP_SCHEME = 'lectern';
/** Custom scheme serving local images and attachments from granted folders. */
export const ASSET_SCHEME = 'lectern-asset';

/**
 * Build a `lectern-asset:` URL for an absolute path (forward slashes). Shared by preload and main so the
 * encoding and decoding always agree. Windows `C:/x` becomes `lectern-asset://local/C:/x`.
 */
export function toAssetUrl(absPath: string): string {
  const p = absPath.replace(/\\/g, '/');
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  return `${ASSET_SCHEME}://local${withSlash.split('/').map(encodeURIComponent).join('/').replace(/%3A/g, ':')}`;
}

/** One list of Markdown extensions, shared with renderer-core's wiki logic. */
export { MARKDOWN_FILE } from '@lectern/renderer-core/wiki';
