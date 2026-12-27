import { BrowserWindow, dialog, Menu, nativeTheme } from 'electron';
import path from 'node:path';
import { APP_SCHEME, IPC, type OpenTarget, type WindowSession } from '../shared/api';
import { getState } from './store';
import { listThemes } from './themes';
import { dropContents } from './watch';
import { dropWikis } from './wiki';

/**
 * Window management. Tabs live in the renderer; main only knows windows. Paths to open are queued per
 * window until its renderer asks for them, so nothing is lost while a window is still loading.
 */

const DEV_URL = MAIN_WINDOW_VITE_DEV_SERVER_URL;
export const PROD_ORIGIN = `${APP_SCHEME}://app`;

/** The tests set this so their windows open behind whatever you are doing, without taking the keyboard. */
export const IN_BACKGROUND = process.env['LECTERN_BACKGROUND'] === '1';

const pending = new Map<number, OpenTarget[]>();
/** The tabs each window last reported. */
const sessions = new Map<number, WindowSession>();
/** Tabs waiting to be brought back in a window whose page was reloaded (after a crash, or by Vite in dev). */
const restoring = new Map<number, WindowSession>();
const ready = new Set<number>();
let lastFocused: BrowserWindow | null = null;

export function appOrigin(): string {
  return DEV_URL ? new URL(DEV_URL).origin : PROD_ORIGIN;
}

let onSessions: (windows: readonly WindowSession[]) => void = () => undefined;
let quitting = false;

/** Call `listener` with every window's tabs whenever they change. */
export function watchSessions(listener: (windows: readonly WindowSession[]) => void): void {
  onSessions = listener;
}

/** The app is quitting: windows that close from now on were open at the end, so they stay remembered. */
export function noteQuitting(): void {
  quitting = true;
}

/** The background of the theme a window opens with, so it never flashes white before the page draws. */
export function themeBackground(): string {
  const state = getState();
  const id = state.darkTheme !== null && nativeTheme.shouldUseDarkColors ? state.darkTheme : state.theme;
  const themes = listThemes();
  const bg = (themes.find((t) => t.id === id) ?? themes.find((t) => t.id === 'paper'))?.tokens.bg ?? '';
  // BrowserWindow takes hex and rgb() colours; anything else a theme may use falls back to white.
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(bg.trim()) ? bg.trim() : '#FFFFFF';
}

/** The system appearance or the chosen theme changed: keep each window's background in step. */
export function updateBackgrounds(): void {
  const bg = themeBackground();
  for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(bg);
}

export function createWindow(
  paths: readonly OpenTarget[] = [],
  at?: { x: number; y: number },
  session?: WindowSession,
): BrowserWindow {
  const mac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    ...(at ? { x: at.x, y: at.y } : {}),
    minWidth: 480,
    minHeight: 400,
    show: false,
    backgroundColor: themeBackground(),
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
      // A window behind others stops drawing, which would leave the tests waiting.
      backgroundThrottling: !IN_BACKGROUND,
    },
  });
  const id = win.webContents.id;
  pending.set(id, [...paths]);
  if (session) {
    sessions.set(id, session);
    restoring.set(id, session);
  }
  win.once('ready-to-show', () => (IN_BACKGROUND ? win.showInactive() : win.show()));
  win.on('focus', () => (lastFocused = win));
  win.on('maximize', () => win.webContents.send(IPC.winMaximized, true));
  win.on('unmaximize', () => win.webContents.send(IPC.winMaximized, false));
  win.webContents.on('did-start-loading', () => pageLost(id));
  recoverFromCrashes(win);
  win.on('closed', () => {
    pending.delete(id);
    sessions.delete(id);
    restoring.delete(id);
    // Closing the last window is how many people quit, so its tabs are remembered too.
    if (!quitting && sessions.size > 0) onSessions([...sessions.values()]);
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

/** A window's page is gone or starting over: queue its tabs and drop what it was watching. */
function pageLost(id: number): void {
  if (!ready.delete(id)) return;
  const session = sessions.get(id);
  if (session) restoring.set(id, session);
  dropContents(id);
  dropWikis(id);
}

/**
 * Offer a way out when a window's page crashes or freezes, instead of leaving it blank or stuck. Nothing
 * reloads by itself, so a document that crashes every time cannot cause a loop: the start screen is always
 * one of the choices.
 */
function recoverFromCrashes(win: BrowserWindow): void {
  const { webContents } = win;
  const { id } = webContents;
  /** The user chose to reload a frozen page: its process is ended on purpose, so do not ask again. */
  let reloading = false;
  let asking: AbortController | null = null;

  webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return;
    asking?.abort();
    pageLost(id);
    if (reloading) {
      reloading = false;
      webContents.reload();
      return;
    }
    console.error(`[window] page process gone: ${details.reason} (${details.exitCode})`);
    void dialog
      .showMessageBox(win, {
        type: 'error',
        message: 'This window stopped working',
        detail: 'Your files are not affected. Reload to bring back the tabs you had open.',
        buttons: ['Reload', 'Go to Start Screen', 'Close Window'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      })
      .then(({ response }) => {
        if (win.isDestroyed()) return;
        if (response === 2) {
          win.destroy();
          return;
        }
        if (response === 1) {
          sessions.delete(id);
          restoring.delete(id);
          onSessions([...sessions.values()]);
        }
        webContents.reload();
      });
  });

  win.on('unresponsive', () => {
    if (asking) return;
    const controller = new AbortController();
    asking = controller;
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        message: 'This window is not responding',
        detail: 'You can wait for it, or reload it and bring back the tabs you had open.',
        buttons: ['Wait', 'Reload'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        signal: controller.signal,
      })
      .then(({ response }) => {
        if (asking === controller) asking = null;
        if (response !== 1 || controller.signal.aborted || win.isDestroyed()) return;
        reloading = true;
        webContents.forcefullyCrashRenderer();
      });
  });
  win.on('responsive', () => asking?.abort());
}

export function setSession(contentsId: number, session: WindowSession): void {
  sessions.set(contentsId, session);
  if (!quitting) onSessions([...sessions.values()]);
}

/** Called by a renderer as it starts: returns and clears the tabs it should bring back. */
export function takeSession(contentsId: number): WindowSession | null {
  const session = restoring.get(contentsId) ?? null;
  restoring.delete(contentsId);
  return session;
}

/** Called by a renderer when it is ready: returns and clears its queued paths. */
export function takePending(contentsId: number): OpenTarget[] {
  ready.add(contentsId);
  const paths = pending.get(contentsId) ?? [];
  pending.set(contentsId, []);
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
  if (ready.has(id)) win.webContents.send(IPC.openPaths, paths);
  else pending.set(id, [...(pending.get(id) ?? []), ...paths]);
  if (win.isMinimized()) win.restore();
  if (!IN_BACKGROUND) win.focus();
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
