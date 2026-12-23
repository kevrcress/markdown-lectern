import type { AppInfo, PersistedState, Settings, ThemeEntry } from '../../shared/api';

export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly actionLabel?: string;
  readonly action?: () => void;
}

// Typed constants (not `as` casts), so a field added to these types must be added here too.
const DEFAULT_SETTINGS: Settings = {
  editorCommand: null,
  loadRemoteImages: false,
  showHiddenFolders: false,
  folderReadmeAsPage: true,
  reopenTabs: true,
};
const DEFAULT_PERSISTED: PersistedState = {
  theme: 'paper',
  darkTheme: null,
  reader: {},
  recent: [],
  pinned: [],
  bookmarks: [],
  wikiTheme: {},
  releaseNotesSeen: null,
};

/** Window-wide UI state shared by the chrome components. */
export const ui = $state({
  info: null as AppInfo | null,
  settings: DEFAULT_SETTINGS,
  persisted: DEFAULT_PERSISTED,
  themes: [] as ThemeEntry[],
  /** Rail visibility: 'auto' follows the window width (drawer below 820px). */
  rail: 'auto' as 'auto' | 'on' | 'off',
  overlay: 'none' as 'none' | 'theme',
  maximized: false,
  toast: null as Toast | null,
});

let toastTimer: number | undefined;
let toastId = 0;

/** Show a toast for about four seconds (the design's live-reload toast). */
export function showToast(message: string, actionLabel?: string, action?: () => void): void {
  window.clearTimeout(toastTimer);
  ui.toast = { id: ++toastId, message, ...(actionLabel && action ? { actionLabel, action } : {}) };
  toastTimer = window.setTimeout(() => (ui.toast = null), 4000);
}

export function dismissToast(): void {
  window.clearTimeout(toastTimer);
  ui.toast = null;
}
