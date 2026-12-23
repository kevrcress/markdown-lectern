import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  IPC,
  MARKDOWN_FILE,
  type AppInfo,
  type ExportPdfResult,
  type OpenTarget,
  type ReadResult,
} from '../shared/api';
import { openAttachment } from './attachments';
import { parseMenuItems } from './context-items';
import { openInEditor } from './editor';
import { PDF_FOOTER, pageSizeFor, pdfFileName } from './pdf';
import { acceptMarkdownPaths, acceptTargets, folderContext } from './files';
import { canonical, grantedRealPath, onDiskPath } from './grants';
import { decodeText } from './text';
import { allowRemoteImagesFor, openExternalSafely } from './security';
import {
  forgetRecent,
  getSettings,
  getState,
  noteRecent,
  addBookmark,
  dismissReleaseNotes,
  parseBookmark,
  pin,
  removeBookmark,
  setReader,
  setWikiTheme,
  settingsPath,
  unpin,
  updateState,
} from './store';
import { duplicateTheme, listThemes, setThemeToken, themeFile, themesDir } from './themes';
import { currentUpdate } from './update';
import { unwatchFile, watchFile } from './watch';
import { backlinks, closeWiki, openWiki, searchWiki, wikiGraph, wikiHealth } from './wiki';
import { grantedSession, parseSession } from './session';
import { createWindow, popupAppMenu, setSession, takePending, takeSession } from './windows';

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function windowOf(event: IpcMainInvokeEvent | Electron.IpcMainEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

/** Read a Markdown document if it sits under a granted folder. Never throws across IPC. */
export async function readDocument(raw: unknown): Promise<ReadResult> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return { ok: false, error: 'Invalid path.' };
  const requested = path.resolve(raw);
  if (!MARKDOWN_FILE.test(requested)) return { ok: false, error: 'Not a Markdown file.' };
  try {
    // The canonical target (symlinks resolved) must be inside a granted folder; a symlink inside a wiki
    // that points elsewhere is refused.
    if (canonical(requested) === null) return { ok: false, error: 'File not found.' };
    const real = grantedRealPath(requested);
    if (real === null) return { ok: false, error: 'This file is outside the folders you opened.', outside: true };
    const info = await stat(real);
    if (!info.isFile()) return { ok: false, error: 'Not a file.' };
    if (info.size > MAX_DOCUMENT_BYTES) return { ok: false, error: 'File is too large to display.' };
    const { text, encoding } = decodeText(await readFile(real));
    return {
      ok: true,
      file: { path: toPosix(onDiskPath(requested)), text, mtimeMs: info.mtimeMs, ...(encoding ? { encoding } : {}) },
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { ok: false, error: code === 'ENOENT' ? 'File not found.' : 'Could not read the file.' };
  }
}

/** Show the Open dialog and accept what the user picks. */
export async function showOpenDialog(win: BrowserWindow | null, defaultPath?: string, multi = true): Promise<string[]> {
  const options: Electron.OpenDialogOptions = {
    properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
      { name: 'All files', extensions: ['*'] },
    ],
    ...(defaultPath ? { defaultPath } : {}),
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : acceptMarkdownPaths(result.filePaths);
}

/** Show the Open Folder dialog and accept the folder as a wiki. */
export async function showOpenFolderDialog(win: BrowserWindow | null): Promise<OpenTarget[]> {
  const options: Electron.OpenDialogOptions = { properties: ['openDirectory'] };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : acceptTargets(result.filePaths);
}

/** PDFs saved this session, which "Show in Finder" may reveal although they are outside granted folders. */
const exportedPdfs = new Set<string>();
let lastPdfDir: string | null = null;

/** Show a context menu the renderer described. Resolves to the chosen item's id, or null. */
function popupContextMenu(win: BrowserWindow | null, raw: unknown, x: unknown, y: unknown): Promise<string | null> {
  const items = parseMenuItems(raw);
  if (!win || items.length === 0) return Promise.resolve(null);
  const at =
    typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
      ? { x: Math.round(x), y: Math.round(y) }
      : {};
  return new Promise((resolve) => {
    const menu = Menu.buildFromTemplate(
      items.map((item) =>
        'separator' in item
          ? { type: 'separator' as const }
          : { label: item.label, enabled: item.enabled !== false, click: () => resolve(item.id) },
      ),
    );
    // On macOS the close callback can run before the chosen item's click, so the "nothing chosen"
    // answer waits a moment; whichever resolves first wins.
    menu.popup({ window: win, ...at, callback: () => setTimeout(() => resolve(null), 150) });
  });
}

/** Ask where to save, then print the window's document (styled by its print CSS) to a PDF file there. */
async function exportPdf(event: IpcMainInvokeEvent, name: unknown): Promise<ExportPdfResult> {
  const win = windowOf(event);
  if (!win) return { ok: false, error: 'No window to export.' };
  const result = await dialog.showSaveDialog(win, {
    title: 'Export as PDF',
    defaultPath: path.join(lastPdfDir ?? app.getPath('documents'), pdfFileName(name)),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    const data = await event.sender.printToPDF({
      printBackground: true,
      pageSize: pageSizeFor(app.getLocaleCountryCode()),
      margins: { top: 0.6, bottom: 0.7, left: 0.65, right: 0.65 },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: PDF_FOOTER,
      // Chromium builds the outline (PDF bookmarks) from the headings of a tagged PDF only.
      generateTaggedPDF: true,
      generateDocumentOutline: true,
    });
    await writeFile(result.filePath, data);
  } catch {
    return { ok: false, error: 'Could not save the PDF there.' };
  }
  lastPdfDir = path.dirname(result.filePath);
  const saved = toPosix(result.filePath);
  exportedPdfs.add(saved);
  return { ok: true, path: saved };
}

function isString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 4096;
}

export function registerIpc(): void {
  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    platform: process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux',
    homeDir: toPosix(os.homedir()),
    version: app.getVersion(),
  }));
  ipcMain.handle(IPC.takePendingPaths, (event) => takePending(event.sender.id));
  ipcMain.handle(IPC.takeSession, (event) => {
    const session = takeSession(event.sender.id);
    return session && grantedSession(session);
  });
  ipcMain.on(IPC.reportSession, (event, raw: unknown) => {
    const session = parseSession(raw);
    if (session) setSession(event.sender.id, session);
  });
  ipcMain.handle(IPC.openFileDialog, (event) => showOpenDialog(windowOf(event)));
  ipcMain.handle(IPC.openFolderDialog, (event) => showOpenFolderDialog(windowOf(event)));
  ipcMain.handle(IPC.locateFile, async (event, previous: unknown) => {
    const dir = isString(previous) ? path.dirname(previous) : undefined;
    const [picked] = await showOpenDialog(windowOf(event), dir, false);
    return picked ?? null;
  });
  // Paths come from webUtils.getPathForFile in the preload, for files the user dropped.
  ipcMain.handle(IPC.openDropped, (_event, paths: unknown) => acceptTargets(Array.isArray(paths) ? paths : []));
  ipcMain.handle(IPC.wikiOpen, (event, root: unknown) => openWiki(event.sender, root));
  ipcMain.on(IPC.wikiClose, (event, root: unknown) => closeWiki(event.sender, root));
  ipcMain.handle(IPC.search, (_event, root: unknown, q: unknown) => searchWiki(root, q));
  ipcMain.handle(IPC.backlinks, (_event, root: unknown, page: unknown) => backlinks(root, page));
  ipcMain.handle(IPC.wikiGraph, (_event, root: unknown) => wikiGraph(root));
  ipcMain.handle(IPC.wikiHealth, (_event, root: unknown) => wikiHealth(root));
  // Recent and pinned entries let a later session reopen a path without a dialog, so they are only
  // accepted for paths the user has already granted in this session.
  const grantedItem = (item: unknown): boolean =>
    item !== null && typeof item === 'object' && grantedRealPath((item as { path?: unknown }).path) !== null;
  ipcMain.on(IPC.noteRecent, (_event, item: unknown) => {
    if (grantedItem(item)) noteRecent(item);
  });
  ipcMain.on(IPC.forgetRecent, (_event, p: unknown) => forgetRecent(p));
  ipcMain.on(IPC.pin, (_event, item: unknown) => {
    if (grantedItem(item)) pin(item);
  });
  // A bookmark is accepted only for a page granted in this session, and for a wiki page only together
  // with its (granted) wiki.
  ipcMain.on(IPC.bookmark, (_event, raw: unknown) => {
    const item = parseBookmark(raw);
    if (!item || grantedRealPath(item.path) === null) return;
    if (item.wikiRoot !== null && grantedRealPath(item.wikiRoot) === null) return;
    addBookmark(item);
  });
  ipcMain.on(IPC.unbookmark, (_event, p: unknown, headingId: unknown) => removeBookmark(p, headingId));
  ipcMain.handle(IPC.openKnown, async (_event, p: unknown) => {
    if (!isString(p)) return [];
    const state = getState();
    // A bookmarked wiki page reopens its wiki at that page; a bookmarked single file opens on its own.
    const mark = state.bookmarks.find((b) => b.path === p);
    if (mark?.wikiRoot) {
      const [wiki] = await acceptTargets([mark.wikiRoot]);
      return wiki?.kind === 'folder' && wiki.path === mark.wikiRoot ? [{ ...wiki, page: mark.path }] : [];
    }
    const known =
      mark !== undefined || state.recent.some((r) => r.path === p) || state.pinned.some((r) => r.path === p);
    return known ? acceptTargets([p]) : [];
  });
  ipcMain.on(IPC.unpin, (_event, p: unknown) => unpin(p));
  ipcMain.on(IPC.dismissReleaseNotes, (_event, version: unknown) => dismissReleaseNotes(version));

  ipcMain.handle(IPC.duplicateTheme, (_event, id: unknown) => duplicateTheme(id));
  ipcMain.handle(IPC.setThemeToken, (_event, id: unknown, token: unknown, value: unknown) =>
    setThemeToken(id, token, value),
  );
  ipcMain.handle(IPC.openThemeFile, async (_event, id: unknown) => {
    const file = themeFile(id);
    if (file) await openInEditor(file, getSettings().editorCommand);
  });
  ipcMain.handle(IPC.setWikiTheme, (_event, root: unknown, id: unknown) => {
    if (id === null || (typeof id === 'string' && listThemes().some((t) => t.id === id))) setWikiTheme(root, id);
  });

  // Tab drag-out: re-accept the path (it must already be granted) and open it in a new window there.
  ipcMain.on(IPC.detachTab, (_event, target: unknown, x: unknown, y: unknown) => {
    if (target === null || typeof target !== 'object') return;
    const t = target as Record<string, unknown>;
    if (typeof t['path'] !== 'string' || grantedRealPath(t['path']) === null) return;
    void acceptTargets([t['path']]).then((accepted) => {
      const [first] = accepted;
      if (!first) return;
      const at =
        typeof x === 'number' && typeof y === 'number' ? { x: Math.round(x - 120), y: Math.round(y - 20) } : undefined;
      const page = typeof t['page'] === 'string' && grantedRealPath(t['page']) !== null ? t['page'] : undefined;
      createWindow([page ? { ...first, page } : first], at);
    });
  });
  ipcMain.on(IPC.setWindowButtons, (event, visible: unknown) => {
    const win = windowOf(event);
    if (win && process.platform === 'darwin') win.setWindowButtonVisibility(visible !== false);
  });

  ipcMain.handle(IPC.readDocument, (_event, p: unknown) => readDocument(p));
  ipcMain.handle(IPC.folderContext, (_event, p: unknown) => folderContext(p));
  ipcMain.on(IPC.watch, (event, p: unknown) => {
    if (isString(p) && grantedRealPath(p) !== null) watchFile(event.sender, p);
  });
  ipcMain.on(IPC.unwatch, (event, p: unknown) => {
    if (isString(p)) unwatchFile(event.sender, p);
  });
  ipcMain.handle(IPC.allowRemoteImages, (event) => allowRemoteImagesFor(event.sender));

  ipcMain.handle(IPC.openExternal, (_event, url: unknown) => openExternalSafely(url));
  ipcMain.handle(IPC.openInEditor, async (_event, p: unknown) => {
    const real = grantedRealPath(p);
    if (real === null) return { ok: false, error: 'This file is outside the folders you opened.' };
    return openInEditor(real, getSettings().editorCommand);
  });

  ipcMain.handle(IPC.getSettings, () => getSettings());
  ipcMain.handle(IPC.openSettingsFile, async () => {
    await shell.openPath(settingsPath());
  });
  ipcMain.handle(IPC.getState, () => getState());
  ipcMain.handle(IPC.setTheme, (_event, id: unknown) => {
    if (typeof id === 'string' && listThemes().some((t) => t.id === id)) updateState({ theme: id });
  });
  ipcMain.handle(IPC.setDarkTheme, (_event, id: unknown) => {
    if (id === null || (typeof id === 'string' && listThemes().some((t) => t.id === id)))
      updateState({ darkTheme: id });
  });
  ipcMain.handle(IPC.setReader, (_event, themeId: unknown, prefs: unknown) => {
    if (typeof themeId === 'string') setReader(themeId, prefs);
  });
  ipcMain.handle(IPC.listThemes, () => listThemes());
  ipcMain.handle(IPC.getSystemDark, () => nativeTheme.shouldUseDarkColors);
  ipcMain.handle(IPC.getUpdate, () => currentUpdate());
  // The page asks to open "the update"; the URL is the one main checked, never one from the renderer.
  ipcMain.on(IPC.openUpdate, () => {
    const update = currentUpdate();
    if (update) void openExternalSafely(update.url);
  });
  ipcMain.handle(IPC.openThemesFolder, async () => {
    await shell.openPath(themesDir());
  });

  ipcMain.handle(IPC.contextMenu, (event, items: unknown, x: unknown, y: unknown) =>
    popupContextMenu(windowOf(event), items, x, y),
  );
  ipcMain.on(IPC.copyText, (_event, text: unknown) => {
    if (typeof text === 'string' && text.length <= 32768) clipboard.writeText(text);
  });
  // Only paths under granted folders, so a page cannot probe or reveal arbitrary locations.
  ipcMain.handle(IPC.openAttachment, (_event, p: unknown) => openAttachment(p));
  ipcMain.handle(IPC.revealPath, (_event, p: unknown) => {
    const real = grantedRealPath(p);
    if (real === null) return false;
    shell.showItemInFolder(real);
    return true;
  });
  ipcMain.handle(IPC.exportPdf, (event, name: unknown) => exportPdf(event, name));
  ipcMain.handle(
    IPC.print,
    (event) =>
      new Promise<void>((resolve) => {
        event.sender.print({ printBackground: true }, () => resolve());
      }),
  );
  ipcMain.on(IPC.showExported, (_event, p: unknown) => {
    if (isString(p) && exportedPdfs.has(p)) shell.showItemInFolder(path.resolve(p));
  });

  ipcMain.on(IPC.winMinimize, (event) => windowOf(event)?.minimize());
  ipcMain.on(IPC.winToggleMaximize, (event) => {
    const win = windowOf(event);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on(IPC.winClose, (event) => windowOf(event)?.close());
  ipcMain.on(IPC.winPopupMenu, (event, x: unknown, y: unknown) => {
    const win = windowOf(event);
    if (win && typeof x === 'number' && typeof y === 'number') popupAppMenu(win, x, y);
  });
}
