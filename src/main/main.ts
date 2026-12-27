import { app, BrowserWindow, nativeTheme, shell } from 'electron';
import path from 'node:path';
import { IPC } from '../shared/api';
import { cliLinked, installCliCommand, removeCliCommand } from './cli-menu';
import { acceptTargets, pathArgs } from './files';
import { registerIpc, showOpenDialog, showOpenFolderDialog } from './ipc';
import { buildMenu, type MenuActions } from './menu';
import { handleAppProtocol, handleAssetProtocol, registerSchemes } from './protocols';
import { blockRemoteImages, denyPermissions, hardenWebContents, setRemoteImagesAllowed } from './security';
import { handleSquirrelEvent } from './squirrel';
import { checkForUpdate, RELEASES_API, setCurrentUpdate } from './update';
import {
  closeStore,
  getSettings,
  getState,
  loadStore,
  onSettings,
  onState,
  settingsPath,
  updateSettings,
} from './store';
import { listThemes, onThemes, startThemes, stopThemes, themesDir } from './themes';
import { closeAllWatchers } from './watch';
import { closeAllWikis, setFolderReadmeAsPage, setShowHiddenFolders } from './wiki';
import { loadSessions, saveSessions } from './session';
import {
  appOrigin,
  broadcast,
  createWindow,
  IN_BACKGROUND,
  noteQuitting,
  openPaths,
  targetWindow,
  updateBackgrounds,
  watchSessions,
} from './windows';

const DEV_URL = MAIN_WINDOW_VITE_DEV_SERVER_URL;

// Tests point the app at a throwaway profile so they never touch the real settings, themes or recents.
// This must happen before the single-instance lock, which is scoped to the profile: otherwise a test
// run would find the installed app's lock and hand its arguments to the real app.
const userDataOverride = process.env['LECTERN_USER_DATA'];
if (userDataOverride) app.setPath('userData', userDataOverride);

if (handleSquirrelEvent()) {
  // Installer event on Windows: the hook does its work and quits.
} else if (!app.requestSingleInstanceLock()) {
  // Another instance is running; it receives our argv through 'second-instance'.
  app.quit();
} else {
  start();
}

function start(): void {
  // macOS brings a starting app to the front unless it has no Dock icon.
  if (IN_BACKGROUND && process.platform === 'darwin') app.setActivationPolicy('accessory');
  app.enableSandbox();
  registerSchemes();
  hardenWebContents(appOrigin);

  /** Paths from Finder (`open-file`) that arrive before the app is ready. */
  const early: string[] = [];
  let isReady = false;

  const open = (candidates: readonly string[]): void => {
    void acceptTargets(candidates).then((paths) => {
      if (paths.length > 0) openPaths(paths);
      else if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  };

  // macOS: double-click in Finder, drag onto the Dock icon, `open -a`.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (isReady) open([filePath]);
    else early.push(filePath);
  });

  // Windows and Linux: a second launch (double-click while running) hands its argv to us.
  app.on('second-instance', (_event, argv, cwd) => {
    const paths = pathArgs(argv.slice(1), cwd);
    if (paths.length > 0) open(paths);
    else if (!IN_BACKGROUND) targetWindow()?.focus();
  });

  void app.whenReady().then(async () => {
    loadStore();
    startThemes();
    denyPermissions();
    blockRemoteImages(DEV_URL);
    setRemoteImagesAllowed(getSettings().loadRemoteImages);
    void setShowHiddenFolders(getSettings().showHiddenFolders);
    setFolderReadmeAsPage(getSettings().folderReadmeAsPage);
    handleAssetProtocol();
    if (!DEV_URL) handleAppProtocol(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}`));
    registerIpc();

    const actions: MenuActions = {
      openFile: () => {
        const win = targetWindow();
        void showOpenDialog(win).then((paths) => openPaths(paths.map((p) => ({ path: p, kind: 'file' as const }))));
      },
      openFolder: () => {
        const win = targetWindow();
        void showOpenFolderDialog(win).then((targets) => openPaths(targets));
      },
      newWindow: () => createWindow(),
      openSettingsFile: () => void shell.openPath(settingsPath()),
      openThemesFolder: () => void shell.openPath(themesDir()),
      setLoadRemoteImages: (on) => updateSettings({ loadRemoteImages: on }),
      setShowHiddenFolders: (on) => updateSettings({ showHiddenFolders: on }),
      setFolderReadmeAsPage: (on) => updateSettings({ folderReadmeAsPage: on }),
      setReopenTabs: (on) => updateSettings({ reopenTabs: on }),
      setCheckForUpdates: (on) => updateSettings({ checkForUpdates: on }),
      installCli: () => void installCliCommand(targetWindow()).then(refreshMenu),
      removeCli: () => void removeCliCommand(targetWindow()).then(refreshMenu),
    };
    // Whether /usr/local/bin/lectern is ours decides which of Install / Remove the app menu shows.
    let linked: boolean | null = null;
    const rebuild = (): void => buildMenu(getSettings(), actions, Boolean(DEV_URL), linked);
    async function refreshMenu(): Promise<void> {
      linked = await cliLinked().catch(() => null);
      rebuild();
    }
    rebuild();
    void refreshMenu();

    // The new-version check, off until the user turns it on: packaged builds then ask GitHub once per launch, a
    // few seconds after starting. LECTERN_UPDATE_URL points it elsewhere (the tests use a local server).
    const updateUrl = process.env['LECTERN_UPDATE_URL'] ?? (app.isPackaged ? RELEASES_API : null);
    let updateChecked = false;
    const checkUpdates = (): void => {
      if (updateChecked || !updateUrl || !getSettings().checkForUpdates) return;
      updateChecked = true;
      void checkForUpdate(app.getVersion(), updateUrl).then((update) => {
        if (!update || !getSettings().checkForUpdates) return;
        setCurrentUpdate(update);
        broadcast(IPC.update, update);
      });
    };
    setTimeout(checkUpdates, Number(process.env['LECTERN_UPDATE_DELAY'] ?? 5000));

    onSettings((settings) => {
      // Turning the check off hides a notice already shown; turning it on checks now if it has not run.
      if (!settings.checkForUpdates) {
        setCurrentUpdate(null);
        broadcast(IPC.update, null);
      } else {
        checkUpdates();
      }
      setRemoteImagesAllowed(settings.loadRemoteImages);
      void setShowHiddenFolders(settings.showHiddenFolders);
      setFolderReadmeAsPage(settings.folderReadmeAsPage);
      if (!settings.reopenTabs) saveSessions([]);
      rebuild();
      broadcast(IPC.settings, settings);
    });
    onState((state) => {
      broadcast(IPC.state, state);
      updateBackgrounds();
    });
    nativeTheme.on('updated', () => {
      updateBackgrounds();
      broadcast(IPC.systemDark, nativeTheme.shouldUseDarkColors);
    });
    onThemes((themes) => broadcast(IPC.themes, themes));
    // Fall back to Paper if the remembered theme file was removed.
    if (!listThemes().some((t) => t.id === getState().theme))
      console.warn('[themes] remembered theme missing; using Paper.');

    const argvStart = app.isPackaged ? 1 : 2;
    let initial = await acceptTargets([...pathArgs(process.argv.slice(argvStart)), ...early]);
    const windows = getSettings().reopenTabs ? await loadSessions() : [];
    if (
      initial.length === 0 &&
      windows.length === 0 &&
      !app.isPackaged &&
      process.env['LECTERN_NO_SAMPLE'] === undefined
    ) {
      initial = await acceptTargets([path.resolve(app.getAppPath(), 'fixtures', 'rendering-sample.md')]);
    }
    watchSessions((open) => {
      if (getSettings().reopenTabs) saveSessions(open);
    });
    isReady = true;
    // Files the app was started with open in front, in the last window brought back.
    for (const session of windows.slice(0, -1)) createWindow([], undefined, session);
    createWindow(initial, undefined, windows.at(-1));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', noteQuitting);

  app.on('will-quit', () => {
    void Promise.all([closeAllWatchers(), closeAllWikis(), stopThemes(), closeStore()]);
  });
}
