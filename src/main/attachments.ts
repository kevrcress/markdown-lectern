import { shell } from 'electron';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { AttachmentResult } from '../shared/api';
import { canonical, isGrantedCanonical } from './grants';

/**
 * File types a document's link may open in the system's default app. Documents are untrusted, so this is an
 * allow-list of types that are only viewed: programs, scripts, installers, shortcuts, archives, web pages and
 * Office files that can carry macros are never launched, only shown in Finder or File Explorer.
 */
const OPENABLE = new Set([
  ...['.pdf', '.epub', '.txt', '.log', '.csv', '.tsv'],
  ...['.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.pages', '.numbers', '.key'],
  ...['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.heic', '.avif'],
  ...['.mp3', '.m4a', '.wav', '.mp4', '.m4v', '.mov', '.webm'],
]);

/** Whether a file of this name may be opened. A colon after the drive letter names a hidden Windows stream. */
export function isOpenable(file: string): boolean {
  const name = path.basename(file.replace(/\\/g, '/'));
  return !name.includes(':') && OPENABLE.has(path.extname(name).toLowerCase());
}

/**
 * Open a file a document links to. Every check is made on the real file, so a symlink called `notes.pdf`
 * cannot reach outside the opened folders or launch something else.
 */
export async function openAttachment(raw: unknown): Promise<AttachmentResult> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return 'missing';
  const real = canonical(raw);
  if (real === null) return 'missing';
  if (!isGrantedCanonical(real)) return 'outside';
  try {
    if (!(await stat(real)).isFile() || !isOpenable(real)) return 'refused';
    const error = await shell.openPath(real);
    if (error === '') return 'opened';
    console.error('[attachments] openPath failed:', error);
    return 'failed';
  } catch {
    return 'missing';
  }
}
