import { app, dialog, type BrowserWindow } from 'electron';
import path from 'node:path';
import { installLink, linkStatus, MAC_LINK, removeLink, type CliResult } from './cli';

/**
 * The macOS app menu's Install / Remove 'lectern' Command… items. Packaged builds only: a development build
 * has no script in its resources.
 */

export function cliAvailable(): boolean {
  return process.platform === 'darwin' && app.isPackaged;
}

function scriptPath(): string {
  return path.join(process.resourcesPath, 'lectern');
}

/** Whether the link is ours, or null when the menu items do not apply. */
export async function cliLinked(): Promise<boolean | null> {
  if (!cliAvailable()) return null;
  return (await linkStatus(MAC_LINK, scriptPath())) === 'ours';
}

async function confirm(win: BrowserWindow | null, message: string, detail: string, button: string): Promise<boolean> {
  const options = {
    type: 'question' as const,
    message,
    detail,
    buttons: [button, 'Cancel'],
    defaultId: 0,
    cancelId: 1,
  };
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return response === 0;
}

async function report(win: BrowserWindow | null, result: CliResult, done: string, doneDetail: string): Promise<void> {
  if (!result.ok && result.reason === 'cancelled') return;
  const options = result.ok
    ? { type: 'info' as const, message: done, detail: doneDetail }
    : {
        type: 'warning' as const,
        message: 'The command was not changed.',
        detail:
          result.reason === 'other'
            ? `${MAC_LINK} already exists and was not made by Markdown Lectern, so it was left alone.`
            : result.reason === 'missing'
              ? `There is no 'lectern' command at ${MAC_LINK}.`
              : (result.detail ?? 'Something went wrong.'),
      };
  if (win) await dialog.showMessageBox(win, options);
  else await dialog.showMessageBox(options);
}

export async function installCliCommand(win: BrowserWindow | null): Promise<void> {
  const go = await confirm(
    win,
    "Install the 'lectern' command?",
    `This creates a link at ${MAC_LINK} to a script inside Markdown Lectern, so you can type "lectern notes.md" or "lectern ." in Terminal. macOS may ask for your password.`,
    'Install',
  );
  if (!go) return;
  const result = await installLink(scriptPath());
  await report(
    win,
    result,
    "The 'lectern' command is installed.",
    'Open a new Terminal window and type "lectern" followed by a file or folder.',
  );
}

export async function removeCliCommand(win: BrowserWindow | null): Promise<void> {
  const go = await confirm(
    win,
    "Remove the 'lectern' command?",
    `This deletes the link at ${MAC_LINK}. macOS may ask for your password.`,
    'Remove',
  );
  if (!go) return;
  const result = await removeLink(scriptPath());
  await report(win, result, "The 'lectern' command is removed.", '');
}
