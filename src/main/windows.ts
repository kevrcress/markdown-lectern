import { BrowserWindow, Menu } from 'electron';
import path from 'node:path';
import { APP_SCHEME, IPC, type OpenTarget } from '../shared/api';

/**
 * Window management. Tabs live in the renderer; main only knows windows. Paths to open are queued per
 * window until its renderer asks for them, so nothing is lost while a window is still loading.
 */

const DEV_URL = MAIN_WINDOW_VITE_DEV_SERVER_URL;
export const PROD_ORIGIN = `${APP_SCHEME}://app`;

const pending = new Map<number, OpenTarget[]>();
/** Paths a window's renderer has already taken, re-queued if the page reloads (for example Vite in dev). */
const taken = new Map<number, OpenTarget[]>();
const ready = new Set<number>();
let lastFocused: BrowserWindow | null = null;

export function appOrigin(): string {
  return DEV_URL ? new URL(DEV_URL).origin : PROD_ORIGIN;
}

export function createWindow(paths: readonly OpenTarget[] = [], at?: { x: number; y: number }): BrowserWindow {
  const mac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    ...(at ? { x: at.x, y: at.y } : {}),
    minWidth: 480,
    minHeight: 400,
    show: false,
    backgroundColor: '#FFFFFF',
    title: 'Markdown Lectern',
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 14 } } : { frame: false }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  const id = win.webContents.id;
  pending.set(id, [...paths]);
  win.once('ready-to-show', () => win.show());
  win.on('focus', () => (lastFocused = win));
  win.on('maximize', () => win.webContents.send(IPC.winMaximized, true));
  win.on('unmaximize', () => win.webContents.send(IPC.winMaximized, false));
  win.webContents.on('did-start-loading', () => {
    if (ready.delete(id)) pending.set(id, [...(taken.get(id) ?? []), ...(pending.get(id) ?? [])]);
  });
  win.on('closed', () => {
    pending.delete(id);
    taken.delete(id);
    ready.delete(id);
    if (lastFocused === win) lastFocused = null;
  });
  if (DEV_URL) {
    win.webContents.on('console-message', (event) => {
      if (event.level === 'warning' || event.level === 'error')
        console.log(`[renderer:${event.level}] ${event.message}`);
    });
    void win.loadURL(DEV_URL);
  } else {
    void win.loadURL(`${PROD_ORIGIN}/index.html`);
  }
  lastFocused = win;
  return win;
}

function mergeTargets(a: readonly OpenTarget[], b: readonly OpenTarget[]): OpenTarget[] {
  const out = [...a];
  for (const t of b) if (!out.some((o) => o.path === t.path)) out.push(t);
  return out;
}

/** Called by a renderer when it is ready: returns and clears its queued paths. */
export function takePending(contentsId: number): OpenTarget[] {
  ready.add(contentsId);
  const paths = pending.get(contentsId) ?? [];
  pending.set(contentsId, []);
  taken.set(contentsId, mergeTargets(taken.get(contentsId) ?? [], paths));
  return paths;
}

/** Open paths as tabs in the most recently focused window, or a new window if there is none. */
export function openPaths(paths: readonly OpenTarget[]): void {
  if (paths.length === 0) return;
  const win = targetWindow();
  if (!win) {
    createWindow(paths);
    return;
  }
  const id = win.webContents.id;
  if (ready.has(id)) {
    win.webContents.send(IPC.openPaths, paths);
    taken.set(id, mergeTargets(taken.get(id) ?? [], paths));
  } else pending.set(id, [...(pending.get(id) ?? []), ...paths]);
  if (win.isMinimized()) win.restore();
  win.focus();
}

export function targetWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) return focused;
  if (lastFocused && !lastFocused.isDestroyed()) return lastFocused;
  return BrowserWindow.getAllWindows()[0] ?? null;
}

export function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

export function popupAppMenu(win: BrowserWindow, x: number, y: number): void {
  Menu.getApplicationMenu()?.popup({ window: win, x: Math.round(x), y: Math.round(y) });
}
