import { app, BrowserWindow, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import { IPC, type MenuCommand, type Settings } from '../shared/api';

/**
 * The application menu: File, View, Go, Window, Help (plus the app menu on macOS). Accelerators follow the
 * design's shortcut table. On Windows the same menu opens from the rail's menu button.
 */

export interface MenuActions {
  openFile(): void;
  openFolder(): void;
  newWindow(): void;
  openSettingsFile(): void;
  openThemesFolder(): void;
  setLoadRemoteImages(on: boolean): void;
  setShowHiddenFolders(on: boolean): void;
  setFolderReadmeAsPage(on: boolean): void;
  setReopenTabs(on: boolean): void;
  setCheckForUpdates(on: boolean): void;
  installCli(): void;
  removeCli(): void;
}

function send(command: MenuCommand): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  win?.webContents.send(IPC.menu, command);
}

function cmd(label: string, command: MenuCommand, accelerator?: string, enabled = true): MenuItemConstructorOptions {
  return { label, ...(accelerator ? { accelerator } : {}), enabled, click: () => send(command) };
}

/**
 * `cliLinked`: whether /usr/local/bin/lectern links to our script, or null to leave the terminal command's
 * items out (development builds, Windows).
 */
export function buildMenu(
  settings: Settings,
  actions: MenuActions,
  dev: boolean,
  cliLinked: boolean | null = null,
): void {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [];

  if (mac) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Open Settings File', click: actions.openSettingsFile },
        ...(cliLinked === null
          ? []
          : [
              { type: 'separator' as const },
              cliLinked
                ? { label: "Remove 'lectern' Command…", click: actions.removeCli }
                : { label: "Install 'lectern' Command…", click: actions.installCli },
            ]),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  template.push(
    {
      label: 'File',
      submenu: [
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: actions.openFile },
        { label: 'Open Folder…', accelerator: 'CmdOrCtrl+Shift+O', click: actions.openFolder },
        { type: 'separator' },
        cmd('New Tab', 'new-tab', 'CmdOrCtrl+T'),
        { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: actions.newWindow },
        cmd('Close Tab', 'close-tab', 'CmdOrCtrl+W'),
        { type: 'separator' },
        cmd('Open in Editor', 'open-in-editor', 'CmdOrCtrl+E'),
        cmd('Reload from Disk', 'reload', 'CmdOrCtrl+R'),
        { type: 'separator' },
        cmd('Print…', 'print', 'CmdOrCtrl+P'),
        cmd('Export as PDF…', 'export-pdf', 'CmdOrCtrl+Shift+P'),
        cmd('Export Wiki as PDF…', 'export-wiki-pdf'),
        { type: 'separator' },
        { label: 'Open Themes Folder', click: actions.openThemesFolder },
        ...(mac ? [] : [{ label: 'Open Settings File', click: actions.openSettingsFile }]),
        ...(mac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: 'Exit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [{ role: 'copy' }, { role: 'selectAll' }, { type: 'separator' }, cmd('Find…', 'find', 'CmdOrCtrl+F')],
    },
    {
      label: 'View',
      submenu: [
        cmd('Toggle Sidebar', 'toggle-sidebar', 'CmdOrCtrl+\\'),
        cmd('Focus Mode', 'focus-mode', 'CmdOrCtrl+.'),
        cmd('Split View', 'split-view', 'CmdOrCtrl+Shift+\\'),
        cmd('Link Map', 'link-map', 'CmdOrCtrl+Shift+M'),
        cmd('Wiki Health', 'wiki-health', 'CmdOrCtrl+Shift+H'),
        cmd('Theme…', 'theme-panel', 'CmdOrCtrl+,'),
        { type: 'separator' },
        cmd('Larger Text', 'text-bigger', 'CmdOrCtrl+='),
        cmd('Smaller Text', 'text-smaller', 'CmdOrCtrl+-'),
        cmd('Actual Size', 'text-reset', 'CmdOrCtrl+0'),
        { type: 'separator' },
        {
          label: 'Load Remote Images',
          type: 'checkbox',
          checked: settings.loadRemoteImages,
          click: (item) => actions.setLoadRemoteImages(item.checked),
        },
        {
          label: 'Show Hidden Folders',
          type: 'checkbox',
          checked: settings.showHiddenFolders,
          click: (item) => actions.setShowHiddenFolders(item.checked),
        },
        {
          label: 'Use README as Folder Page',
          type: 'checkbox',
          checked: settings.folderReadmeAsPage,
          click: (item) => actions.setFolderReadmeAsPage(item.checked),
        },
        {
          label: 'Reopen Tabs at Startup',
          type: 'checkbox',
          checked: settings.reopenTabs,
          click: (item) => actions.setReopenTabs(item.checked),
        },
        ...(dev ? [{ type: 'separator' as const }, { role: 'toggleDevTools' as const }] : []),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Go',
      submenu: [
        cmd('Quick Open…', 'quick-open', 'CmdOrCtrl+K'),
        cmd('Bookmark Page', 'toggle-bookmark', 'CmdOrCtrl+D'),
        cmd('Bookmark Section', 'toggle-bookmark-section', 'CmdOrCtrl+Shift+D'),
        cmd('Copy Link to Section', 'copy-section-link'),
        { type: 'separator' },
        cmd('Back', 'back', mac ? 'Cmd+[' : 'Alt+Left'),
        cmd('Forward', 'forward', mac ? 'Cmd+]' : 'Alt+Right'),
        { type: 'separator' },
        cmd('Next Heading', 'next-heading', 'Alt+Down'),
        cmd('Previous Heading', 'prev-heading', 'Alt+Up'),
        { type: 'separator' },
        cmd('Next Tab', 'next-tab', 'Ctrl+Tab'),
        cmd('Previous Tab', 'prev-tab', 'Ctrl+Shift+Tab'),
        cmd('Other Pane', 'other-pane', 'F6'),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Markdown Guide',
          click: () => void shell.openExternal('https://commonmark.org/help/'),
        },
        { type: 'separator' },
        {
          label: 'Check for New Versions',
          type: 'checkbox',
          checked: settings.checkForUpdates,
          click: (item) => actions.setCheckForUpdates(item.checked),
        },
      ],
    },
  );

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
