# Markdown Lectern

## A quick tour

**Browse a docs folder like a website.** Open any folder of Markdown, such as a repo's `docs`, a GitHub wiki or an Azure DevOps wiki, and get a page tree, an outline of the current page, and rendered diagrams.

![Lectern showing the pull requests page of an engineering playbook, with the page tree on the left and a sequence diagram in the page](docs/images/tour/1-browse.png)

**Find anything in a keystroke.** ⌘K (Ctrl+K on Windows) searches page titles, headings and full text.

![Quick open listing pages, headings and text matches for "threat model"](docs/images/tour/2-quick-open.png)

**Keep writing in the editor you already use.** Save, and Lectern reloads the page in place and highlights what changed.

![A sentence typed in a code editor appearing, highlighted, in Lectern's rendered page beside it](docs/images/tour/3-live-reload.png)

**New pages show up at once.** Save a new file anywhere in the folder and it appears in the sidebar.

![A new secrets-rotation.md file in a code editor, and a "secrets rotation" entry appearing in Lectern's page tree](docs/images/tour/4-new-page.png)

**Export a whole folder as one PDF.** You get a title page, a table of contents, bookmarks, and links that work inside the PDF.

![A 65-page code-reviews.pdf with its bookmarks panel and page thumbnails](docs/images/tour/5-pdf-export.png)

**Make it yours.** Pick one of three built-in themes, or build your own in the in-app theme editor.

![The Broadsheet theme applied, with the theme editor open beside the page](docs/images/tour/6-themes.png)

Demo content: the [Microsoft Code-With Engineering Playbook](https://github.com/microsoft/code-with-engineering-playbook), licensed CC BY 4.0.

## Overview

A read-only Markdown viewer for macOS and Windows. Open a single `.md` file, or open a documentation folder (including a GitHub or Azure DevOps wiki) and browse it like a docs site. Lectern never writes to your documents.

- Single files and wiki folders, in tabs; a tab drags out into its own window
- Live reload that keeps your place, highlights what changed, and survives files being moved or deleted
- Page tree that follows Azure DevOps `.order` files, folder/page pairs and encoded file names
- GitHub wikis read as they do on GitHub: `[[Page]]` links, Home first, `_Sidebar` and `_Footer`
- Quick open (⌘K / Ctrl+K) over page titles, headings and full text
- Print, or export a clean PDF that keeps headings with their text and never clips code or tables, for one page or a whole folder or wiki
- Three built-in themes plus your own themes as JSON or CSS files, hot-reloaded, with an in-app editor
- Syntax highlighting, math (`$…$`, `$$…$$`), Mermaid diagrams, GitHub alerts, task lists, footnotes, front matter, `[[_TOC_]]`
- Sandboxed renderer, sanitized HTML, no network access unless you turn on the new-version check or allow remote images

The design (layout, tokens, components, interactions) lives in [`docs/design/HANDOFF.md`](docs/design/HANDOFF.md).

## Contents

- [A quick tour](#a-quick-tour)
- [Using Markdown Lectern](#using-markdown-lectern)
- [Building from source](#building-from-source)
- [Building installers](#building-installers)
- [Versioning](#versioning)
- [Code signing](#code-signing)
- [Themes](#themes)
- [Settings](#settings)
- [Azure DevOps wikis](#azure-devops-wikis)
- [GitHub wikis](#github-wikis)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Security model](#security-model)
- [Project layout](#project-layout)
- [Testing](#testing)
- [Known limitations](#known-limitations)

## Using Markdown Lectern

### Install

- **macOS:** open `Markdown Lectern.dmg` and drag the app to **Applications**. Until builds are signed, macOS blocks the first launch: open **System Settings › Privacy & Security** and click **Open Anyway**.
- **Windows:** run `Markdown-Lectern-Setup.exe`. It installs for your user account and adds Start menu and desktop shortcuts. If SmartScreen appears, click **More info › Run anyway**.

#### Getting the Windows installer without building it

GitHub builds the installer on every push to `main` (the [Windows installer workflow](.github/workflows/windows-installer.yml)), so a Windows machine needs neither Git nor Node:

1. On GitHub, open the repository's **Actions** tab and pick **Windows installer**.
2. Open the newest run with a green check. To build one on demand, click **Run workflow**.
3. Under **Artifacts**, download `Markdown-Lectern-Setup-…`, unzip it and run `Markdown-Lectern-Setup.exe`.

Artifacts are kept for 30 days and need you to be signed in to GitHub with access to the repository. These builds are unsigned, so SmartScreen warns as above, and a managed work PC may refuse unsigned apps.

### Open a file

Any of these opens a Markdown file (`.md`, `.markdown`, `.mdown`, `.mkd`) in a tab:

- **File › Open…** (⌘O / Ctrl+O), or **Open file…** on the start screen
- Drag the file onto the window, or onto the Dock icon on macOS
- **Open With › Markdown Lectern** in Finder or Explorer. To make Lectern the default, see [File associations](#file-associations).
- Double-click a file while Lectern runs: it opens as a new tab in the window you used last

The left sidebar lists the file's headings under **On this page**. The heading you are reading is highlighted as you scroll, and clicking one jumps to it.

### Open from the terminal

The `lectern` command opens files and folders from a terminal and returns at once:

```bash
lectern notes.md docs/
```

`lectern .` opens the folder you are in, and `lectern` alone opens the app. A path that does not exist, or a file that is not Markdown, is refused with a message saying which. While Lectern runs, the paths open as new tabs in the window you used last.

- **macOS:** choose **Markdown Lectern › Install ‘lectern’ Command…**. It asks first, then creates a link at `/usr/local/bin/lectern` to a script inside the app; macOS asks for your password if that folder needs it. **Remove ‘lectern’ Command…** deletes the link. Lectern never replaces or deletes a `lectern` it did not create. If you move the app, install the command again.
- **Windows:** the installer writes `lectern.cmd` to `%LOCALAPPDATA%\markdown-lectern\bin`. To use it, add that folder to your user `PATH` once: open **Start**, search for **Edit environment variables for your account**, select **Path**, click **Edit › New**, paste `%LOCALAPPDATA%\markdown-lectern\bin`, then click **OK** and open a new terminal. Uninstalling removes the command.

### Open a documentation folder (wiki)

Choose **File › Open Folder…** (⇧⌘O / Ctrl+Shift+O), or drag a folder onto the window. The sidebar becomes a page tree and the first page opens.

- Click a page's name to open it. Click the arrow beside a folder to expand it. A page that also has sub-pages opens on its name and expands on its arrow.
- The current page's headings appear nested under it in the tree.
- A folder's `README.md` (or `index.md`) is the folder's own page, as on GitHub: click the folder's name to read it. A `README.md` at the top of the folder is listed first. To list each README as a page of its own instead, turn off **View › Use README as Folder Page**.
- The line above the title shows where you are: `Wiki / Folder / Page`.
- Azure DevOps wikis work as they do in Azure DevOps: page order from `.order`, readable page names, `[[_TOC_]]`, `::: mermaid` and `/.attachments` images. See [Azure DevOps wikis](#azure-devops-wikis).
- GitHub wikis work as they do on GitHub: `[[Page]]` links, `Home` as the front page, and the wiki's own `_Sidebar` and `_Footer`. See [GitHub wikis](#github-wikis).
- To keep a wiki on the start screen, click the pin next to its name at the top of the sidebar.

### Find your way around

- **Quick open** (⌘K / Ctrl+K, or the search button): type part of a page title, a heading or any text. Pages come first, then headings, then text matches. Press ↑ ↓ to choose and Enter to open, or ⌘ Enter / Ctrl+Enter to open in a new tab. With nothing typed it lists pages you opened recently. For a single file, it searches that file's headings and your recent files.
- **Find in page** (⌘F / Ctrl+F): highlights every match in the document. Enter goes to the next match, Shift+Enter to the previous one, Esc closes the bar.
- **Link to a section:** right-click a heading, on the page or in the sidebar, and choose **Copy Link to Section** (or **Go › Copy Link to Section** for the section you are reading). You get a Markdown link such as `[Deploy › Roll back](/Runbooks/Deploy.md#roll-back)`. It works in any page of the same folder. Pasted into Quick open, it opens that page at that heading, so you can send it to someone who has the same folder open in Lectern. The path starts at the folder you opened, so it shows nothing of where that folder is on your computer; if you opened a subfolder of a repository, the link may not work on GitHub's site.
- **Links** between pages open in place. Hold ⌘ / Ctrl to open them in a new tab. **Back** and **Forward** (the arrows in the top bar, ⌘[ ⌘] / Alt+← Alt+→, or the mouse's side buttons) work like a browser, per tab.
- Links to websites open in your browser. Links to anything else (scripts, local programs) do nothing.
- A link with a wavy underline points to a page that does not exist. Click it to see where it points, and to search for similar pages.
- **Next / previous heading** (⌥↓ ⌥↑ / Alt+↓ Alt+↑) steps through the document. **Back to top** appears on long documents.
- **Bookmarks** (⌘D / Ctrl+D, or the bookmark button in the top bar) keep pages you come back to. They are listed on the start screen, grouped under the wiki or folder they belong to, and an open wiki shows its own bookmarks at the top of the sidebar, above the page tree. Opening a bookmark from the start screen opens its wiki at that page. To bookmark one section, right-click its heading, on the page or in the sidebar, and choose **Bookmark This Section**, or press ⇧⌘D / Ctrl+Shift+D for the section you are reading. It is listed as “Page › Heading” and opens the page there; if the heading has been renamed or removed, the page opens at the top and says so.

### Enlarge an image or diagram

Click an image or a diagram, or press Enter when it has keyboard focus (Tab), to see it on its own, filling the window.

- **Zoom:** **+** and **−**, the buttons in the bar, or pinch on a trackpad (⌘ / Ctrl and the scroll wheel with a mouse). **0** fits it to the window, **1** shows it at its actual size.
- **Move around:** drag, scroll, or use the arrow keys.
- **Close:** Esc, the **✕** button, or click beside the picture. Keyboard focus goes back to where it was.

Diagrams are redrawn at every size, so they stay sharp, in the theme's colours. An image that is a link opens the link instead.

### New versions

Turn on **Help › Check for New Versions** and Lectern asks GitHub once each time it starts whether a newer version has been released. If one has, a message says so and the start screen shows **Version … is available** with a **Download** link to the release page. Lectern does not update itself. The check is off until you turn it on.

The request sends nothing about you or your files: no cookies, not even which version you have, just a fixed app name that GitHub requires. When you are offline, nothing happens.

### Recently changed pages

In an open folder, **Recently changed** in the sidebar lists the five pages edited most recently, newest first, with how long ago each changed. It updates as files are saved, added or deleted. Click the heading to fold it away.

### Linked from

At the bottom of each page in an open folder, **Linked from** lists the other pages that link to it, with the words around each link. Click one to open it, or ⌘ / Ctrl-click to open it in a new tab. The list follows your edits, and it counts every kind of link Lectern follows between pages: Markdown links, `[[wiki links]]` and links in HTML. It is not printed or exported.

### Link previews

Hold the pointer over a link for a moment, or reach it with Tab, and a card shows where it goes before you follow it:

- **Another page:** its title and opening text, or the start of the section when the link points to a heading.
- **A footnote:** its text.
- **A website:** its address. Lectern does not contact the site.
- **A missing page:** the path the link points to.

Cards show words only, without images. Esc closes one, and screen readers read it as the link's description.

### Link map

**View › Link Map** (⇧⌘M / Ctrl+Shift+M), or the button beside the wiki's name in the sidebar, draws the whole wiki: each dot is a page, larger the more links it has, and each line is a link. The page you are reading is ringed.

- **Open a page:** click its dot. ⌘ / Ctrl-click opens it in a new tab and leaves the map up. Point at a dot to see its name and what it links to.
- **Find a page:** type part of its title. Matches light up, and Enter opens the first one.
- **Around this page** shows only the page you are reading and the pages it links to or is linked from. **Whole wiki** goes back.
- **Show health** marks pages with broken links or images, orphan pages and pages not changed lately, each with its own shape.
- **Zoom and move:** **+** and **−** or a pinch zoom, dragging, scrolling or the arrow keys move, and **0** fits everything in the window. **Back to page** or Esc closes the map.

### Wiki health

**View › Wiki Health** (⇧⌘H / Ctrl+Shift+H), or the button beside the wiki's name in the sidebar, lists what needs fixing. It only reports: Lectern never changes your files. The lists follow your edits. **Back to page** at the top left, or Esc, returns to the page you were reading.

- **Broken links** and **Missing images:** every link to a page or file that does not exist, and every image whose file is missing, by page. Click one to open the page at that spot. Links to websites are not checked, and neither are the headings that links point to.
- **Orphan pages:** pages that no other page links to, and that no `.order` file or GitHub wiki sidebar lists. The page the wiki opens on is never one.
- **Last updated:** when each file last changed, oldest first; click a column to sort by it. Pages not changed for 12 months are marked **old**; set `staleAfterMonths` in [Settings](#settings) to change that. The dates are the files' own, so a fresh `git clone` makes every page look new.

### Two pages side by side

Hold ⌥ (Alt on Windows) and click a link, a page in the sidebar or a page under **Linked from** to open it beside the one you are reading. Right-clicking a link, a tab or a page in the sidebar offers **Open to the Side** too. **View › Split View** (⇧⌘\ / Ctrl+Shift+\) shows the current page on both sides, to compare two parts of it; choosing it again goes back to only the page you are reading.

- **Each side is its own page**, with its own scroll position and Back and Forward. The side with the coloured line on top is the one you are reading: the sidebar, **Find in page**, heading navigation, bookmarks, printing and PDF export act on it. Click in the other side, or press F6, to switch.
- **Resize:** drag the line between the pages, or focus it with Tab and use the arrow keys. Double-click it for equal halves. In a narrow window the pages stack, one above the other.
- **Close one side** with its **✕**, or with ⌘W / Ctrl+W, which closes the side you are reading first. The **✕** on the tab closes both.
- Opening another page to the side replaces the page there; Back in that side returns to the one before. A split tab comes back with both pages when Lectern reopens your tabs.

### Tabs and windows

- **New tab** (⌘T / Ctrl+T) shows the start screen. **Close tab** is ⌘W / Ctrl+W, and closing the last tab leaves the start screen.
- Drag a tab out of the window to give it a window of its own. **New window** is ⌘N / Ctrl+N.
- **Right-click** a tab, or a page in the sidebar, to bookmark it, **Copy Path** (the full path), **Copy Relative Path** (relative to the wiki's root folder; for a single file, its file name) or show it in Finder / File Explorer. Tabs also offer **Close Tab** and **Close Other Tabs**; sidebar pages offer **Open in New Tab**, and folders (and pages with sub-pages) offer **Export as PDF**.
- The start screen lists pinned wikis and recent files and folders. Hover over an item to pin it or remove it from the list.

### Reading while you edit

Lectern watches what you open. Save the file in your editor and the page updates in place without losing your position. If the first changed section is on screen, it is highlighted where it is; either way, the **Reloaded from disk** message offers **Show change**, which scrolls to it and highlights it.

- **Open in editor** (⌘E / Ctrl+E, or the button in the top bar) opens the file in your text editor. Set your editor in [Settings](#settings).
- **Reload from disk** (⌘R / Ctrl+R) re-reads the file.
- **Print…** (⌘P / Ctrl+P) and **Export as PDF…** (⇧⌘P / Ctrl+Shift+P) in the File menu print only the document, without the sidebar or top bar. Headings stay with the text after them; figures, diagrams, callouts and short code blocks are never split across pages; long code wraps instead of running off the edge, and table headers repeat on each page. A dark theme prints with light colours. The PDF has page numbers and a heading outline (bookmarks), and is saved where you choose (Lectern still never changes your documents).
- **Export a whole folder as one PDF:** right-click a folder in the sidebar and choose **Export Folder as PDF…** (or **Export with Sub-pages as PDF…** on a page that has sub-pages), or choose **File › Export Wiki as PDF…** for the whole wiki. You get a title page and a contents list, then every page in sidebar order, each starting on a new sheet. Links between the exported pages work inside the PDF, and links to pages left out become plain text. The bookmarks follow the sidebar, with each page's headings nested under it. One export takes up to 400 pages.
- If the file is moved or deleted, its tab is struck through and a banner offers **Locate file…** or **Close tab**. The last version stays readable, and the banner clears by itself if the file comes back.

### Images

Pictures stored with your documents show normally. A missing picture shows a dashed box with its path and description.

Pictures from the internet are not loaded by default, so a document cannot tell anyone you opened it. Each one shows a placeholder with **Load images**, which loads them for that window. To always load them, turn on **View › Load Remote Images**.

### Change how documents look

Click the theme button in the top bar (it shows the theme's name), or press ⌘, / Ctrl+,.

- **Presets:** Paper, Late Night and Broadsheet, plus any themes you add.
- **Match system light and dark mode:** pick one theme for light mode and one for dark, and windows switch when your system does. Picking a theme while this is on sets it for the mode you are in.
- **Reading:** content width, text size, body font, and the colours used for code. Each theme remembers its own choices. ⌘+ / ⌘− / ⌘0 (Ctrl++ / Ctrl+− / Ctrl+0) change the text size too.
- **Colors:** click any colour to change it. Changing a preset makes an editable copy first, so the presets never change.
- In a wiki, **Use this theme only for “…”** gives that wiki its own look.

To share themes or write them by hand, see [Themes](#themes).

### Focus mode and small windows

- **Focus mode** (⌘. / Ctrl+.) hides the sidebar and fades the top bar until you move the pointer to the top of the window.
- **Toggle sidebar** (⌘\ / Ctrl+\) hides or shows the sidebar.
- In a narrow window the sidebar slides over the page. Press Esc or click outside it to close it.

## Building from source

Requirements: Node.js 22 or later and npm.

```bash
npm install
npm start
```

In development, `npm start` with no arguments opens `fixtures/rendering-sample.md`. Pass a file or a folder after `--` to open it instead:

```bash
npm start -- ~/notes/todo.md
```

```bash
npm start -- fixtures/sample-wiki
```

| Script                 | What it does                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `npm start`            | Run the app with hot reload for the renderer                        |
| `npm test`             | Unit tests: app helpers and `renderer-core` (Vitest)                |
| `npm run test:e2e`     | Build the app, then run the Playwright smoke test against it        |
| `npm run typecheck`    | `tsc` for the app and `renderer-core`, plus `svelte-check`          |
| `npm run lint`         | ESLint and Prettier check                                           |
| `npm run format`       | Prettier write                                                      |
| `npm run package`      | Build an unpacked app in `out/`                                     |
| `npm run make`         | Build installers in `out/make/`                                     |
| `npm run make:release` | Build installers for publishing; fails unless signing is configured |
| `npm run icons`        | Rebuild the app icons from `build/icon.svg` (macOS only)            |

### Quick test with a single file

1. Install dependencies once: `npm install`.
2. Make a test file anywhere, for example:

   ````bash
   printf '# Hello\n\nSome **bold** text.\n\n## A section\n\n- [ ] a task\n\n```js\nconsole.log(1)\n```\n' > /tmp/hello.md
   ````

3. Open it in the development build:

   ```bash
   npm start -- /tmp/hello.md
   ```

4. Edit `/tmp/hello.md` in any editor and save. The window reloads in place and offers **Show change**.

To try the built app instead of the development build, package it once and open the file with it:

```bash
npm run package
```

```bash
open -a "$PWD/out/Markdown Lectern-darwin-arm64/Markdown Lectern.app" /tmp/hello.md
```

## Building installers

`npm run make` builds installers for the platform you run it on.

| Platform | Output in `out/make/`                                                            | Maker                                                    |
| -------- | -------------------------------------------------------------------------------- | -------------------------------------------------------- |
| macOS    | `Markdown Lectern.dmg`, and a `.zip` of the app                                  | `@electron-forge/maker-dmg`, `@electron-forge/maker-zip` |
| Windows  | `squirrel.windows/x64/Markdown-Lectern-Setup.exe` (plus `RELEASES` and `.nupkg`) | `@electron-forge/maker-squirrel`                         |

Build the Windows installer on Windows. Cross-building Squirrel installers from macOS needs Wine and Mono and is not supported here. `.github/workflows/windows-installer.yml` does it on a `windows-latest` runner for every push to `main`, every pull request and on demand, and uploads `Markdown-Lectern-Setup.exe` as a run artifact (see [Getting the Windows installer without building it](#getting-the-windows-installer-without-building-it)).

### File associations

- **macOS:** the app declares `.md`, `.markdown`, `.mdown` and `.mkd` in its `Info.plist` as a viewer with "Alternate" rank. It appears under **Open With** and never takes over the default app. To make it the default, choose a Markdown file in Finder, open **Get Info**, pick Markdown Lectern under **Open with**, then **Change All…**.
- **Windows:** the installer's Squirrel hooks (`handleSquirrelEvent` in `src/main/squirrel.ts`) register the app for `.md` and `.markdown` under the current user and add it to **Open with**. Windows lets only the user choose the default app: **Settings › Apps › Default apps**. Uninstalling removes the registration.

Double-clicking a file while the app runs opens it as a tab in the running window (single-instance lock; macOS `open-file`, Windows command-line hand-off).

## Versioning

Every change that ships in the app gets a new version and a release note. After an update, the start screen shows **What's new** with the notes for every version since the last one you closed, newest first. If you have never closed it, that is every version since the one you started with. Closing it with **×** hides it until the next version; **What's new in …** at the top right brings it back.

1. Raise the version. Use `patch` for fixes, `minor` for new features and `major` for changes that break something people rely on:

   ```bash
   npm run version:bump -- minor
   ```

   This updates `package.json` and `package-lock.json` and adds an empty entry for the new version at the top of `RELEASE_NOTES` in `src/renderer/release-notes.ts`.

2. List what changed in that entry, one line per change, written for people using the app. `npm test` fails while the entry is empty.

Checks:

- `npm run version:check` compares your branch with `origin/main`. It fails when app files changed (anything under `src/`, `packages/*/src/` or `build/`, the build configs, or dependencies) without a higher version, or when the newest release note is not for the current version. Tests, docs, fixtures, CI and scripts do not need a new version.
- The **Version** workflow runs that check on every pull request, and tags each new version on `main` as `v<version>`.

## Code signing

Signing is not configured yet. Every signing step in `forge.config.mts` switches on by itself when its environment variables are set, so unsigned builds keep working until certificates exist.

| Platform           | Variables                                                                      | Effect                                                                                  |
| ------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| macOS signing      | `APPLE_SIGN_IDENTITY`                                                          | Signs with that Developer ID identity, hardened runtime, `build/entitlements.mac.plist` |
| macOS notarization | `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (needs signing too) | Notarizes with `notarytool` during `npm run make`                                       |
| Windows signing    | `WINDOWS_CERTIFICATE_FILE` (a `.pfx`), `WINDOWS_CERTIFICATE_PASSWORD`          | Signs the app and the Squirrel installer                                                |

Example for a signed and notarized macOS build:

```bash
APPLE_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID1234)" \
APPLE_ID="you@example.com" \
APPLE_APP_SPECIFIC_PASSWORD="abcd-efgh-ijkl-mnop" \
APPLE_TEAM_ID="TEAMID1234" \
npm run make:release
```

Publish only builds from `npm run make:release`. It refuses to build when any of this platform's signing variables is missing, then verifies what it built, including the app inside every DMG and ZIP it will hand you (`codesign --verify --deep --strict` and Gatekeeper's `spctl --assess` on macOS, Authenticode status on Windows), and fails if any check does not pass. The Release workflow (below) runs `make:release`, never `make`. `npm run make` stays available for unsigned local builds.

Keep these values in your shell or CI secrets, never in the repository. The entitlements file requests only `com.apple.security.cs.allow-jit`, which Electron's JavaScript engine needs under the hardened runtime.

### Releasing

The **Release** workflow (`.github/workflows/release.yml`) builds signed installers for a version tag with `npm run make:release` and attaches them to a **draft** GitHub release. Run it from **Actions › Release › Run workflow** with the tag, such as `v0.11.0` (the Version workflow tags every version merged to `main`). It never runs on pull requests. Review the draft, then publish it; the app's new-version check ignores drafts.

Its secrets belong in a GitHub environment named `release` (**Settings › Environments**), where you can also require your approval before each run:

| Secret                        | What it is                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `MAC_CERTIFICATE_P12`         | The Developer ID Application certificate and its private key, as base64 `.p12` |
| `MAC_CERTIFICATE_PASSWORD`    | The password of that `.p12`                                                    |
| `APPLE_SIGN_IDENTITY`         | The identity name, e.g. `Developer ID Application: Your Name (TEAMID1234)`     |
| `APPLE_ID`                    | The Apple ID used for notarization                                             |
| `APPLE_APP_SPECIFIC_PASSWORD` | An app-specific password for that Apple ID                                     |
| `APPLE_TEAM_ID`               | The 10-character team ID                                                       |

Windows signing is not decided yet, so the Windows job is skipped and a release has macOS files only. Certificate files (`.pfx`) for code signing are no longer sold: since 2023 the keys must live in hardware or a cloud service. The likely routes are a cloud signing service such as Azure Artifact Signing, or SignPath Foundation's free signing for open-source projects, which signs on its own servers. Either needs a change to the Windows signing in `forge.config.mts` and to this job. For a certificate you already hold as a `.pfx`, set the repository variable `WINDOWS_SIGNING` to `pfx` and add the secrets `WINDOWS_CERTIFICATE_PFX` (base64) and `WINDOWS_CERTIFICATE_PASSWORD`.

The macOS build runs on GitHub's Apple silicon runners, so it is for Apple silicon Macs only.

Until the app is signed, macOS blocks the first launch: open **System Settings › Privacy & Security** and click **Open Anyway** next to the message about Markdown Lectern. Windows SmartScreen shows "Windows protected your PC": click **More info › Run anyway**.

## Themes

A theme is one set of tokens: colours, fonts and reading sizes. Three presets ship with the app: Paper (the default), Late Night and Broadsheet. Their values match the design handoff and live in `packages/renderer-core/src/themes/presets.ts`.

### Where user themes live

Put theme files in the `themes` folder inside the app's data folder. **File › Open Themes Folder** opens it.

| Platform | Themes folder                                            |
| -------- | -------------------------------------------------------- |
| macOS    | `~/Library/Application Support/Markdown Lectern/themes/` |
| Windows  | `%APPDATA%\Markdown Lectern\themes\`                     |

The folder is watched. Adding, editing or deleting a file updates every open window straight away. Pick a theme from the theme button in the top bar (⌘, / Ctrl+,).

### JSON themes

```json
{
  "name": "Solarized Light",
  "base": "paper",
  "tokens": {
    "bg": "#FDF6E3",
    "text": "#3B4E55",
    "heading": "#073642",
    "accent": "#1D6FA5",
    "link": "#1D6FA5"
  },
  "reader": { "font": "serif" }
}
```

- `name`: shown in the theme panel. Defaults to the file name.
- `base`: `paper`, `night` or `broadsheet`. Every token you leave out comes from this preset. Defaults to `paper`.
- `tokens`: any of the tokens below, with or without the leading `--`.
- `reader` (optional): default reading options for this theme: `width` (`narrow`, `std`, `wide`), `size` (`s`, `m`, `l`), `font` (`theme`, `sans`, `serif`), `code` (`match`, `paper`, `night`, `broadsheet`).

### CSS themes

```css
/* @name Terminal */
/* @base night */
.terminal {
  --bg: #0d1117;
  --text: #c9d1d9;
  --accent: #3fb950;
  --font-body: 'JetBrains Mono', ui-monospace, monospace;
}
```

Every `--token: value` declaration in the file is read, whatever selector it sits in. The `@name` and `@base` comments work like `name` and `base` in JSON. Other CSS rules are ignored, so a theme only ever changes tokens and cannot restyle the app's chrome.

Full examples: [`docs/themes/solarized-light.json`](docs/themes/solarized-light.json) and [`docs/themes/terminal.css`](docs/themes/terminal.css). Copy either into your themes folder to try it.

### Tokens

| Token                                                         | Used for                                                                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `bg`, `surface`, `surface-2`                                  | Page background, rail and panels, selected rows and hover                                    |
| `text`, `heading`, `muted`                                    | Body text, headings, secondary text                                                          |
| `accent`, `on-accent`                                         | Active items, primary buttons, focus rings; text on the accent colour                        |
| `link`                                                        | Links in documents                                                                           |
| `border`, `border-strong`                                     | Dividers; control and table borders                                                          |
| `inline-code-bg`                                              | Background of `inline code`                                                                  |
| `code-bg`, `code-text`, `code-border`                         | Code blocks                                                                                  |
| `syn-keyword`, `syn-string`, `syn-comment`, `syn-flag`        | Syntax highlighting (keywords and commands; strings; comments; flags, numbers and constants) |
| `note-bg`, `note-border`, `note-text`                         | Note, tip and important callouts                                                             |
| `warn-bg`, `warn-border`, `warn-text`                         | Warning and caution callouts, broken links, the moved-file banner                            |
| `font-body`, `font-heading`, `font-mono`                      | Document fonts (the app chrome always uses the system font)                                  |
| `base-size`, `line-height`, `content-width`, `heading-weight` | Reading size, spacing, measure and heading weight                                            |
| `shadow`                                                      | Shadow under popovers, the drawer and toasts                                                 |

Fonts bundled with the app: Inter, IBM Plex Sans, Newsreader, Fraunces and JetBrains Mono. Any other font name falls back to the next font in your list, so end every font stack with a generic family (`sans-serif`, `serif`, `monospace`).

### Rules

- A missing token falls back to the theme's `base` preset, then to Paper.
- Unknown token names are ignored. Values containing `;`, `{`, `}`, `<`, `>`, `url(`, `@import` or backslashes are rejected and fall back. The theme panel lists these warnings for the active theme.
- A JSON file that does not parse still appears in the panel, as Paper, with the error, so you can find and fix it.
- Keep every text colour at a contrast ratio of at least 4.5:1 against its background, as the presets do. The example themes are checked against that bar in `packages/renderer-core/test/example-themes.test.ts`.

### Editing in the app

The theme panel has three sections:

- **Presets** and your themes, to switch theme
- **Reading**: content width, text size, body font and code theme. These are stored per theme.
- **Colors**: one row per colour token. Click a row to open the colour picker.

Presets never change. Changing a preset's colour first saves an editable copy ("Paper copy") in your themes folder and switches to it. **Duplicate as custom theme** does the same without changing anything. In a user theme, the panel saves colours straight to its file: a JSON theme is rewritten with the new value, and a CSS theme has just that one declaration edited in place.

In a wiki, **Use this theme only for “…”** gives that wiki its own theme. Every other window and file keeps the global theme.

## Settings

`settings.json` sits next to the `themes` folder. **Open Settings File** (in the app menu on macOS, the File menu on Windows) opens it. Changes apply as soon as you save.

```json
{
  "editorCommand": null,
  "loadRemoteImages": false,
  "showHiddenFolders": false,
  "folderReadmeAsPage": true,
  "reopenTabs": true,
  "checkForUpdates": false,
  "staleAfterMonths": 12
}
```

| Key                  | Default | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editorCommand`      | `null`  | Command for **Open in editor** (⌘E). The file path is appended. Examples: `"code"`, `"code --reuse-window"`, `"subl -w"`, `"\"C:\\Program Files\\Notepad++\\notepad++.exe\""`. With `null`, macOS opens the default text editor (`open -t`) and Windows opens the app you chose for `.txt` files, falling back to Notepad. On Windows, `.cmd` launchers such as VS Code's `code` work too.                                                                                             |
| `loadRemoteImages`   | `false` | Load `http(s)` images in documents. Also toggled by **View › Load Remote Images**. When off, each remote image shows a placeholder with a **Load images** button for that window.                                                                                                                                                                                                                                                                                                      |
| `showHiddenFolders`  | `false` | Scan and show hidden folders such as `.github` or `.claude` in opened folders. Also toggled by **View › Show Hidden Folders**; open folders update at once. `.git`, `.svn`, `.hg` and `.attachments` stay out of the tree either way.                                                                                                                                                                                                                                                  |
| `folderReadmeAsPage` | `true`  | A folder's `README.md` (or `index.md`, if it has no README) is the folder's own page: clicking the folder opens it, links to the folder (`guides/`) reach it, and quick open and breadcrumbs call it by the folder's name. A `README.md` at the root is listed first unless a root `.order` sets the order. Where an Azure DevOps `Folder.md` sits beside the folder, that stays the folder's page. Also toggled by **View › Use README as Folder Page**; open folders update at once. |
| `reopenTabs`         | `true`  | Bring back the windows and tabs from last time, each at the place you were reading. Files that have moved are skipped. Also toggled by **View › Reopen Tabs at Startup**; turning it off forgets the saved tabs.                                                                                                                                                                                                                                                                       |
| `checkForUpdates`    | `false` | Ask GitHub once per launch whether a newer version has been released, and say so if it has. The request carries no cookies and nothing about you. Also toggled by **Help › Check for New Versions**.                                                                                                                                                                                                                                                                                   |
| `staleAfterMonths`   | `12`    | **Wiki Health** marks pages that have not changed for this many months. `0` marks none.                                                                                                                                                                                                                                                                                                                                                                                                |

## Azure DevOps wikis

Open the wiki's folder (the repository folder that holds the top-level `.md` files and `.order`). Lectern follows Azure DevOps conventions:

- **Order:** each folder's `.order` file lists page names in order. Pages it does not list follow alphabetically.
- **Folder/page pairs:** `Runbooks.md` next to a `Runbooks/` folder is one tree item. Click its name to open the page, click the chevron to expand it.
- **Names:** hyphens in file names show as spaces, and `%XX` escapes are decoded, so `On%2Dcall-handbook.md` shows as "On-call handbook". A name that already contains spaces is treated as a title and keeps its hyphens.
- **`[[_TOC_]]`** renders as a contents block built from the page's headings.
- **`::: mermaid`** blocks render the same as fenced ` ```mermaid ` blocks.
- **Links** resolve relative to the current page or from the wiki root (`/Runbooks/Deploying-a-service`), with or without `.md`, URL-encoded or not, and case-insensitively by page title.
- **Attachments:** images and links under `/.attachments/` resolve from the wiki root. `.attachments/x.png` written relative to a nested page also falls back to the root.
- **Broken links** get a wavy underline. Click one for a popover with the target and a search action. A link to a heading that does not exist opens the page at the top with a notice.

Folders with no Markdown in them are left out of the tree. Hidden folders (`.github`, `.claude`…) are left out too, unless you turn on **View › Show Hidden Folders**. Version-control folders (`.git`, `.svn`, `.hg`) and dependency and build folders (`node_modules`, `bin`, `obj`, `target`, `__pycache__`, `venv`, `bower_components`) are never scanned, so you can open a folder holding many repositories.

A scan lists up to 20,000 Markdown pages, breadth-first, so every top-level folder appears before any one folder's depths. Only Markdown files count towards that limit. Folders (up to 50,000) and other files such as images (up to 50,000) have their own limits: other files are listed only so links and images to them can be checked, and running out of room for them never hides a page. If pages had to be left out, the app says so.

## GitHub wikis

Clone the wiki (`git clone https://github.com/OWNER/REPO.wiki.git`) and open its folder. Lectern treats a folder as a GitHub wiki when it has a top-level `Home` page or `_Sidebar` / `_Footer` file and no top-level `.order` (that makes it an Azure DevOps wiki). It then follows GitHub's conventions:

- **Home first:** `Home.md` is the first page in the tree and the page the wiki opens on.
- **`[[Page Name]]` links**, also written `[[Link text|Page Name]]` or `[[Page Name#Heading]]`, open the page with that name. As on GitHub, page names are one namespace: a bare name finds the page wherever it sits in the wiki, matching case-insensitively, with spaces and hyphens treated alike. Ordinary links such as `[text](Page-Name)` work the same way.
- **`[[Text|https://…]]`** links to a website, and **`[[images/logo.png]]`** or `[[Alt text|images/logo.png]]` shows an image.
- **`_Sidebar.md`** is shown above the page tree, and **`_Footer.md`** under every page. Neither is listed as a page or searched, unless **View › Show Hidden Folders** is on. Both update when you save them.

A link written as `[[1]](https://…)` stays an ordinary link whose text is `[1]`.

## Keyboard shortcuts

| Action                             | macOS        | Windows                   |
| ---------------------------------- | ------------ | ------------------------- |
| Open file                          | ⌘O           | Ctrl+O                    |
| Open folder                        | ⇧⌘O          | Ctrl+Shift+O              |
| Quick open (pages, headings, text) | ⌘K           | Ctrl+K                    |
| Find in page                       | ⌘F           | Ctrl+F                    |
| Toggle sidebar                     | ⌘\           | Ctrl+\                    |
| Focus mode                         | ⌘.           | Ctrl+.                    |
| Open in editor                     | ⌘E           | Ctrl+E                    |
| Bookmark page (or remove bookmark) | ⌘D           | Ctrl+D                    |
| Bookmark section (or remove it)    | ⇧⌘D          | Ctrl+Shift+D              |
| Link map                           | ⇧⌘M          | Ctrl+Shift+M              |
| Wiki health                        | ⇧⌘H          | Ctrl+Shift+H              |
| Split view (two pages)             | ⇧⌘\          | Ctrl+Shift+\              |
| Switch side in split view          | F6           | F6                        |
| Theme panel                        | ⌘,           | Ctrl+,                    |
| Next / previous heading            | ⌥↓ / ⌥↑      | Alt+↓ / Alt+↑             |
| Back / forward                     | ⌘[ / ⌘]      | Alt+← / Alt+→             |
| New tab / close tab                | ⌘T / ⌘W      | Ctrl+T / Ctrl+W           |
| Next / previous tab                | ⌃Tab / ⌃⇧Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| New window                         | ⌘N           | Ctrl+N                    |
| Text size up / down / reset        | ⌘+ / ⌘− / ⌘0 | Ctrl++ / Ctrl+− / Ctrl+0  |
| Reload from disk                   | ⌘R           | Ctrl+R                    |

In the page tree, ↑ and ↓ move between rows, → expands, ← collapses or moves to the parent. In the tab bar, ← and → switch tabs. On Windows, pressing Alt on its own opens the menu.

## Security model

Documents are untrusted input.

- **Renderer isolation:** `contextIsolation`, `sandbox` and no `nodeIntegration`. The page reaches the main process only through the typed `window.lectern` bridge (`LecternApi` in `src/shared/api.ts`).
- **Content Security Policy:** scripts only from the app itself (no inline scripts, no `eval`). Inline styles are allowed because Mermaid writes `<style>` into its SVG. See `contentSecurityPolicy` in `src/shared/csp.ts`.
- **Sanitizing:** all rendered HTML goes through DOMPurify. Scripts, event handlers, iframes, forms, `<style>` and `style` attributes are removed, as are `popover`, `popovertarget`, `command`, `commandfor` and `inert`, which could put document content above the app's own UI. Raw HTML may use only the class names the renderer itself emits, so a document cannot imitate the app's own UI. The card over a link goes through the same sanitizer, then loses its images, links and ids, so pointing at a link never loads or runs anything.
- **Links:** nothing in a document can navigate the window. `http` and `https` links open in your browser. Every other scheme (`javascript:`, `file:`, `mailto:`…) is blocked.
- **Links from outside:** Lectern registers no link type, so no website or other app can open a page in it by link. A link pasted into Quick open leads only to the listed pages of the open folder, or to the open file (`src/renderer/section-link.ts`).
- **Linked files:** a link to a local file opens in its default app only for types that are just viewed (PDFs, images, audio, video, text, and Office files without macros; see `src/main/attachments.ts`), and only inside folders you opened. Programs, scripts, archives and web pages are never launched; the app offers to show them in Finder or File Explorer instead.
- **Files:** the renderer can read only inside folders you opened (a file's folder, or a wiki root). The check runs in the main process on the canonical path (symlinks, `..` and letter case resolved by the file system), compared exactly, so a symlink inside a wiki that points elsewhere is refused. Wiki indexing and `.order` files follow the same rule, and `.order` files, indexed pages and indexed text all have size limits. Local images come through the `lectern-asset:` protocol under the same rule.
- **Themes:** theme token values may use only colour and arithmetic functions (`rgb()`, `oklch()`, `color-mix()`, `calc()`, `var()`…); `url()`, `image-set()` and anything else that could load a resource is rejected.
- **Remote images:** blocked by default, both in the renderer and by a network filter in the main process.
- **Network:** apart from remote images you allow, the only request is the new-version check (`src/main/update.ts`), and only once you turn it on with **Help › Check for New Versions**: one call per launch to GitHub's public releases API, without cookies or the app version, made by the main process. Its **Download** link opens only a release page of this repository, checked in the main process.
- **Permissions:** every permission request is denied except writing to the clipboard (code-block copy buttons).
- **Electron fuses:** `RunAsNode`, `NODE_OPTIONS` and the inspector flags are off in packaged builds, and the app loads only from its integrity-checked `asar`.
- **Your files stay untouched:** the app reads documents and writes only its own `settings.json`, `state.json`, `session.json` and themes folder, plus the `lectern` terminal command when you install it (macOS) or the installer writes it (Windows).

## Project layout

```text
packages/renderer-core/   Framework-free rendering library (no Electron or Node imports)
  src/render.ts             render(markdown, context) → sanitized HTML, outline, front matter
  src/markdown/             markdown-it setup and plugins (alerts, tasks, [[_TOC_]], ::: mermaid, code)
  src/highlight.ts          Shiki, lazy grammars, design syntax classes
  src/sanitize.ts           DOMPurify configuration, link and image resolution
  src/themes/               Presets, JSON and CSS theme parsing, fallback, contrast
  src/wiki/                 Azure DevOps and GitHub wiki names, .order, page tree, WikiIndex link resolution
src/main/                 Electron main process: windows, menus, IPC, protocols, watching, search, store
src/preload/              The window.lectern bridge
src/renderer/             Svelte 5 UI (App.svelte, components/, state/, styles/)
src/shared/               Types and constants shared by main, preload and renderer
fixtures/                 Rendering sample, hostile HTML sample, sample Azure DevOps and GitHub wikis
e2e/                      Playwright smoke test
docs/design/              The approved design handoff, tokens and Markdown styles
docs/themes/              Example user themes
build/                    App icon source (icon.svg) and generated icons, macOS entitlements, the lectern script (cli/)
scripts/make-icons.mjs    Builds icon.icns and icon.ico from build/icon.svg
```

`renderer-core` needs only a DOM, so it can run in a browser extension later: give `render` your own `resolveLink` and `resolveImage` functions in the `FileContext`.

## Testing

```bash
npm test
```

```bash
npm run test:e2e
```

On your own computer the end-to-end tests open their windows in the background, so you can keep working while they run. Set `LECTERN_BACKGROUND=0` to run them in front, as CI does.

- `packages/renderer-core/test/`: every element in the design's rendering list, hostile HTML, theme parsing and fallback, preset contrast, Azure DevOps names, tree order and link resolution against `fixtures/sample-wiki`, and GitHub wiki links against `fixtures/github-wiki`
- `src/**/*.test.ts`: asset URLs, granted folders, path acceptance, editor command parsing, wiki scanning, quick-open ranking, the link index and the link map's layout data
- `e2e/smoke.spec.ts`: launches the built app against a throwaway profile (`LECTERN_USER_DATA`) and checks the wiki tree, navigation, Mermaid, external links, quick open, themes, theme editing, keyboard navigation and the narrow-window drawer
- `e2e/folder-readme.spec.ts`: a folder's README opens as the folder's page, and **View › Use README as Folder Page** lists READMEs as pages again
- `e2e/live-reload.spec.ts` and `e2e/github-wiki.spec.ts`: on copies of the fixtures, an on-screen edit is highlighted in place; a GitHub wiki opens on Home with its sidebar and footer, `[[Page]]` links open pages wherever they live, and editing `_Footer.md` updates the open page
- `e2e/crash-recovery.spec.ts`: a window whose page crashes or freezes offers to reload and gets its tabs back, or goes to the start screen
- `e2e/reopen-tabs.spec.ts`: windows, tabs and reading positions come back after a restart, skipping deleted pages, unless the setting is off; the position holds when the fonts load late
- `e2e/attachments.spec.ts`: a linked PDF opens in its app; a script, a symlink out of the folder and a missing file do not
- `e2e/math.spec.ts`: formulas are laid out in the theme's colour, and dollar amounts stay text
- `e2e/system-theme.spec.ts`: the theme follows the system light or dark mode, and picking a theme sets the current mode's
- `e2e/recent-changes.spec.ts`: recently changed pages are listed newest first and follow edits and deletions
- `e2e/backlinks.spec.ts`: **Linked from** lists the pages linking to a page and follows edits and new pages; the link map opens pages from a dot or a search, narrows to the current page, closes with Esc, and opens again right after a page is opened from it
- `e2e/split-view.spec.ts`: a link, a sidebar page or **Split View** opens a second page beside the first, with its own history, scroll position and live reload; find, the sidebar, F6, **Close Tab** and printing act on the side being read; the divider resizes, and the split comes back after a restart
- `e2e/link-preview.spec.ts`: hovering or tabbing to a link shows the start of its page or section, a footnote's text, a website's address or that the page is missing, with nothing in the card that loads or can be clicked; Esc, scrolling and following the link close it
- `e2e/wiki-health.spec.ts`: the report lists a broken link, a missing image and an orphan, opens the page at the problem, sorts pages by last change, marks old ones and follows edits; the link map marks the same pages; **Back to page** closes both, and every button at the top fits in a narrow window
- `e2e/section-link.spec.ts`: a link to a section is copied from the page, the sidebar or the menu, works when written into another page, and opens from Quick open; a link to a page that is not there says so
- `e2e/section-bookmark.spec.ts`: a heading is bookmarked from the page, the sidebar or the menu, opens the page there (also after a restart), and says so when the heading is gone
- `e2e/image-zoom.spec.ts`: a click or Enter enlarges an image or a diagram (sharp, in the theme's colours, above everything else), keys, pinch and dragging zoom and pan, Esc and the close button put focus back, and an image inside a link follows the link
- `e2e/update-notice.spec.ts`: against a local stand-in for GitHub, nothing is asked until the setting is turned on; then a newer release is announced with only a fixed User-Agent sent, **Download** opens the release page, and turning the setting off hides the notice and stops the check; offline, nothing shows
- `e2e/cli.spec.ts`: the packaged macOS app carries the `lectern` script, which finds the app through a link and refuses paths that are not Markdown or folders (`src/main/cli.test.ts` covers the script, installing and removing the link, and the Windows `lectern.cmd`)
- `e2e/section-pdf.spec.ts`: **File › Export Wiki as PDF** and a folder's **Export as PDF** save one PDF of the sample wiki, or of one folder, with a page per sheet and bookmarks

The **Tests** workflow (`.github/workflows/tests.yml`) runs lint, type checks and both test suites on every pull request and every push to `main`. The unit and end-to-end tests run on macOS and Windows.

## Known limitations

- The Windows build (frameless chrome, menu button, Squirrel registration) has not been tested on Windows yet.
