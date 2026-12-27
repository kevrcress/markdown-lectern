/**
 * What changed in each release, newest first, shown on the start screen after an update.
 *
 * `npm run version:bump -- patch|minor|major` raises the version and adds an empty entry at the top; list the
 * changes in it. `npm test` fails while the newest entry is empty or not for the app's version, and the Version
 * check fails a pull request that changes the app without a bump. The panel comes back for everyone whose last
 * dismissed version is older. See README > Versioning.
 */
export interface ReleaseNote {
  /** The app version, as in package.json. */
  readonly version: string;
  /** Release date, YYYY-MM-DD. */
  readonly date: string;
  /** One line per change, written for people using the app. */
  readonly changes: readonly string[];
}

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: '0.17.2',
    date: '2026-12-27',
    changes: [
      'Reopened tabs and bookmarked sections come back at the right place in narrow windows. The page could end up a section or more away when its fonts loaded late.',
      'The link map and Wiki Health open again right after you open a page from them; on a slow computer the shortcut could do nothing.',
    ],
  },
  {
    version: '0.17.1',
    date: '2026-12-23',
    changes: [
      'What’s new lists every version since the last one you closed. If you had never closed it, it showed only the newest version.',
      'Wiki Health and the link map have a Back to page button at the top left, and their titles no longer sit under the Mac window buttons.',
      'Buttons at the top of Wiki Health, the link map and enlarged images always react to a click; some spots could move the window instead.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-23',
    changes: [
      'Copy a link to one section of a page: right-click its heading and choose Copy Link to Section. Paste the link into another page, or into Quick Open (⌘K or Ctrl+K) to go there.',
      'A page with code in it now opens even when the computer is too busy to colour the code; the code is shown plain.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-23',
    changes: [
      'Bookmark one section of a page: right-click its heading, on the page or in the sidebar, and choose Bookmark This Section. The bookmark opens the page at that heading.',
      'A link to a heading opened in a new tab now shows that heading, not the top of the page.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-23',
    changes: [
      'Wiki Health (in the View menu, or the button beside the wiki’s name) lists broken links, missing images, pages nothing leads to, and when each page last changed. Click a problem to go straight to it.',
      'The link map has a Show health button that marks those pages on the map.',
    ],
  },
  {
    version: '0.14.0',
    date: '2026-12-23',
    changes: [
      'Hold the pointer over a link to see where it goes before following it: the start of the page or section, a footnote’s text, or a website’s address. Links to missing pages say so.',
      'The same card appears when you reach a link with the keyboard. Esc closes it.',
    ],
  },
  {
    version: '0.13.0',
    date: '2026-12-23',
    changes: [
      'Read two pages side by side: ⌥-click (Alt-click on Windows) a link or a page in the sidebar, or right-click it and choose Open to the Side. Drag the line between the pages to resize them.',
      'View › Split View shows the page you are reading twice, to compare two parts of it. Split tabs come back when you reopen Lectern.',
      'Right-click a link to another page to open it here, in a new tab or to the side.',
    ],
  },
  {
    version: '0.12.0',
    date: '2026-12-23',
    changes: [
      'Linked from: the bottom of each page in a folder or wiki lists the pages that link to it, with the words around each link. Click one to go there.',
      'Link map: see how the pages of a wiki connect, for the whole wiki or just around the page you are reading. Open it with View › Link Map or the button beside the wiki’s name, and click a page to go to it.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-22',
    changes: [
      'Lectern can tell you when a new version is out, with a link to download it: turn on Help › Check for New Versions. It asks GitHub once at startup and sends nothing about you.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-22',
    changes: [
      'Click an image or diagram to enlarge it. Zoom with + and − or a pinch, drag to move around, and press Esc to close.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-12-22',
    changes: [
      'Open files and folders from Terminal with the lectern command: on a Mac, choose Markdown Lectern › Install ‘lectern’ Command…; on Windows, the installer adds it.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-12-22',
    changes: ['In an open folder, the sidebar lists the pages changed most recently, newest first.'],
  },
  {
    version: '0.7.0',
    date: '2026-12-22',
    changes: ['Themes can follow your system’s light and dark mode: pick one for each in the theme panel.'],
  },
  {
    version: '0.6.0',
    date: '2026-12-22',
    changes: ['Math formulas written as $…$ or $$…$$ now show as math, on screen, in print and in PDFs.'],
  },
  {
    version: '0.5.0',
    date: '2026-12-22',
    changes: [
      'Links to PDFs, images, Office documents and other everyday files now open in their usual app. Programs and scripts never open from a document.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-22',
    changes: [
      'Your windows and tabs come back when you reopen the app, at the place you were reading. Turn it off in View › Reopen Tabs at Startup.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-22',
    changes: ['If a window crashes or freezes, you can now reload it and get your open tabs back.'],
  },
  {
    version: '0.2.1',
    date: '2026-12-22',
    changes: ['On Windows, searching a folder now finds its pages. Before, it always came up empty.'],
  },
  {
    version: '0.2.0',
    date: '2026-12-18',
    changes: [
      'What changed in each update now appears here on the start screen. Close it with ×, and reopen it any time from "What\'s new" at the top right.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-17',
    changes: [
      'Export a folder, a page with its sub-pages, or the whole wiki as one PDF, with a contents page and working links.',
      "A folder's README.md (or index.md) is now the folder's own page. Turn it off in View › Use README as Folder Page.",
      'GitHub wikis: [[Page]] links, Home listed first, and _Sidebar and _Footer shown around every page.',
      'Right-click a tab or a sidebar page to copy its path, and print or save any page as a PDF.',
      'Each tab has its own back and forward, from the top-bar arrows or the mouse side buttons.',
      'Changed text is highlighted more clearly when a page reloads, and long outline headings stay tidy.',
    ],
  },
];

/** Compare two versions by their numbers: negative when `a` is older. A suffix such as `-beta` is ignored. */
function compareVersions(a: string, b: string): number {
  const numbers = (v: string): number[] => (v.split(/[-+]/)[0] ?? '').split('.').map((n) => Number(n) || 0);
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The releases to show automatically: every one newer than the one last dismissed (`seen`). Before anything was
 * dismissed, every one since the version the app was first run at (`first`), so a first run is not a wall of
 * history. With neither known, the app was in use before `first` was recorded and no notes were ever dismissed:
 * then all of them are unread.
 */
export function unseenReleases(
  notes: readonly ReleaseNote[],
  seen: string | null,
  first: string | null,
): readonly ReleaseNote[] {
  if (seen !== null) return notes.filter((n) => compareVersions(n.version, seen) > 0);
  if (first !== null) return notes.filter((n) => compareVersions(n.version, first) >= 0);
  return notes;
}
