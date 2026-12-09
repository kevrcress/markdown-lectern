import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { WikiListingEntry } from '../src/wiki';

/** The repo's shared fixtures folder (tests run with the package as cwd). */
export const FIXTURES = resolve(process.cwd(), '../../fixtures');
export const SAMPLE_WIKI = join(FIXTURES, 'sample-wiki').replace(/\\/g, '/');

export function fixture(rel: string): string {
  return readFileSync(join(FIXTURES, rel), 'utf8');
}

/** Recursive listing of a folder, relative paths with forward slashes, like the main process produces. */
export function listFolder(root: string): {
  listing: WikiListingEntry[];
  files: string[];
  orders: Record<string, string>;
} {
  const listing: WikiListingEntry[] = [];
  const files: string[] = [];
  const orders: Record<string, string> = {};
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(root, rel)).sort()) {
      const childRel = rel ? `${rel}/${name}` : name;
      if (statSync(join(root, childRel)).isDirectory()) {
        listing.push({ path: childRel, kind: 'dir' });
        walk(childRel);
      } else {
        listing.push({ path: childRel, kind: 'file' });
        files.push(childRel);
        if (name === '.order') orders[rel] = readFileSync(join(root, childRel), 'utf8');
      }
    }
  };
  walk('');
  return { listing, files, orders };
}

/** Parse an HTML string into a detached element for querying. */
export function dom(html: string): HTMLElement {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
}
