import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  IPC,
  toAssetUrl,
  type FsEvent,
  type LecternApi,
  type MenuCommand,
  type OpenTarget,
  type PersistedState,
  type Settings,
  type ThemeEntry,
  type UpdateInfo,
  type WikiRecent,
  type WikiSnapshot,
  type Unsubscribe,
} from '../shared/api';

/**
 * The only surface the renderer gets. Each method forwards to one IPC channel with plain data; no Electron
 * objects, Node APIs or IPC `event` objects leak through.
 */

function subscribe<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: LecternApi = {
  platform: process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux',
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),

  takePendingPaths: () => ipcRenderer.invoke(IPC.takePendingPaths),
  onOpenPaths: (cb) => subscribe<OpenTarget[]>(IPC.openPaths, cb),
  takeSession: () => ipcRenderer.invoke(IPC.takeSession),
  reportSession: (session) => ipcRenderer.send(IPC.reportSession, session),
  openFileDialog: () => ipcRenderer.invoke(IPC.openFileDialog),
  openFolderDialog: () => ipcRenderer.invoke(IPC.openFolderDialog),
  locateFile: (previousPath) => ipcRenderer.invoke(IPC.locateFile, previousPath),
  openDropped: (files) =>
    ipcRenderer.invoke(
      IPC.openDropped,
      files.map((f) => webUtils.getPathForFile(f)),
    ),

  wikiOpen: (root) => ipcRenderer.invoke(IPC.wikiOpen, root),
  wikiClose: (root) => ipcRenderer.send(IPC.wikiClose, root),
  onWikiUpdate: (cb) => subscribe<WikiSnapshot>(IPC.wikiUpdate, cb),
  onWikiRecent: (cb) => subscribe<WikiRecent>(IPC.wikiRecent, cb),
  search: (root, query) => ipcRenderer.invoke(IPC.search, root, query),
  backlinks: (root, path) => ipcRenderer.invoke(IPC.backlinks, root, path),
  wikiGraph: (root) => ipcRenderer.invoke(IPC.wikiGraph, root),
  wikiHealth: (root) => ipcRenderer.invoke(IPC.wikiHealth, root),
  onWikiLinks: (cb) => subscribe<string>(IPC.wikiLinks, cb),
  noteRecent: (item) => ipcRenderer.send(IPC.noteRecent, item),
  forgetRecent: (path) => ipcRenderer.send(IPC.forgetRecent, path),
  openKnown: (path) => ipcRenderer.invoke(IPC.openKnown, path),
  pin: (item) => ipcRenderer.send(IPC.pin, item),
  unpin: (path) => ipcRenderer.send(IPC.unpin, path),
  bookmark: (item) => ipcRenderer.send(IPC.bookmark, item),
  unbookmark: (path, headingId) => ipcRenderer.send(IPC.unbookmark, path, headingId),
  duplicateTheme: (id) => ipcRenderer.invoke(IPC.duplicateTheme, id),
  setThemeToken: (id, token, value) => ipcRenderer.invoke(IPC.setThemeToken, id, token, value),
  openThemeFile: (id) => ipcRenderer.invoke(IPC.openThemeFile, id),
  setWikiTheme: (root, id) => ipcRenderer.invoke(IPC.setWikiTheme, root, id),
  dismissReleaseNotes: (version) => ipcRenderer.send(IPC.dismissReleaseNotes, version),
  detachTab: (target, x, y) => ipcRenderer.send(IPC.detachTab, target, x, y),
  setWindowButtonsVisible: (visible) => ipcRenderer.send(IPC.setWindowButtons, visible),

  readDocument: (path) => ipcRenderer.invoke(IPC.readDocument, path),
  folderContext: (path) => ipcRenderer.invoke(IPC.folderContext, path),
  watch: (path) => ipcRenderer.send(IPC.watch, path),
  unwatch: (path) => ipcRenderer.send(IPC.unwatch, path),
  onFsEvent: (cb) => subscribe<FsEvent>(IPC.fsEvent, cb),
  assetUrl: (path) => toAssetUrl(path),
  allowRemoteImages: () => ipcRenderer.invoke(IPC.allowRemoteImages),

  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  openInEditor: (path) => ipcRenderer.invoke(IPC.openInEditor, path),
  openAttachment: (path) => ipcRenderer.invoke(IPC.openAttachment, path),

  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  onSettings: (cb) => subscribe<Settings>(IPC.settings, cb),
  openSettingsFile: () => ipcRenderer.invoke(IPC.openSettingsFile),
  getState: () => ipcRenderer.invoke(IPC.getState),
  onState: (cb) => subscribe<PersistedState>(IPC.state, cb),
  setTheme: (id) => ipcRenderer.invoke(IPC.setTheme, id),
  setDarkTheme: (id) => ipcRenderer.invoke(IPC.setDarkTheme, id),
  setReader: (themeId, prefs) => ipcRenderer.invoke(IPC.setReader, themeId, prefs),
  listThemes: () => ipcRenderer.invoke(IPC.listThemes),
  onThemes: (cb) => subscribe<ThemeEntry[]>(IPC.themes, cb),
  systemDark: () => ipcRenderer.invoke(IPC.getSystemDark),
  onSystemDark: (cb) => subscribe<boolean>(IPC.systemDark, cb),
  getUpdate: () => ipcRenderer.invoke(IPC.getUpdate),
  onUpdate: (cb) => subscribe<UpdateInfo | null>(IPC.update, cb),
  openUpdate: () => ipcRenderer.send(IPC.openUpdate),
  openThemesFolder: () => ipcRenderer.invoke(IPC.openThemesFolder),

  contextMenu: (items, x, y) => ipcRenderer.invoke(IPC.contextMenu, items, x, y),
  copyText: (text) => ipcRenderer.send(IPC.copyText, text),
  revealPath: (path) => ipcRenderer.invoke(IPC.revealPath, path),
  exportPdf: (name) => ipcRenderer.invoke(IPC.exportPdf, name),
  print: () => ipcRenderer.invoke(IPC.print),
  showExported: (path) => ipcRenderer.send(IPC.showExported, path),

  onMenu: (cb) => subscribe<MenuCommand>(IPC.menu, cb),
  win: {
    minimize: () => ipcRenderer.send(IPC.winMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.winToggleMaximize),
    close: () => ipcRenderer.send(IPC.winClose),
    popupMenu: (x, y) => ipcRenderer.send(IPC.winPopupMenu, x, y),
    onMaximized: (cb) => subscribe<boolean>(IPC.winMaximized, cb),
  },
};

contextBridge.exposeInMainWorld('lectern', api);
