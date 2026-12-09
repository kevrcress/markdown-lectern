# Markdown viewer: developer handoff

A read-only desktop viewer for local Markdown. It replaces opening an editor just to preview a `.md` file. It is not an editor and never writes to the user's documents.

Companion files:

- `themes.css`: the three preset themes as CSS custom properties, plus the reader-override classes.
- `markdown.css`: styles for rendered Markdown, driven only by those tokens. Lifted from the prototype; class names are a starting point.

## Scope

- Electron app for macOS and Windows.
- **Single-file mode:** open a `.md` by file association (double-click), drag and drop, or File > Open.
- **Wiki mode:** open a documentation folder (Azure DevOps-style wiki) and browse it like a docs site.
- Live reload when files change on disk.
- Custom themes are a core feature.

## Layout (direction C, "single rail")

One left sidebar (the rail), 304px wide, holds everything navigational. The document sits alone to its right, centred at the theme's content width.

Rail, top to bottom:

1. Window controls row (macOS traffic lights; Windows menu button).
2. Quick-open button showing the shortcut.
3. Wiki mode: the page tree, with the current page's headings nested directly under it. Single-file mode: the headings alone, under "On this page".
4. Footer status: "Watching folder for changes" or "Watching file for changes".

Top bar (40px), left to right: sidebar toggle, tabs, new-tab button, drag region, search, theme button (shows the theme name), Open in editor, and on Windows the minimise / maximise / close buttons.

A breadcrumb line sits at the top of the document and scrolls away with it. Wiki: `Wiki name / Folder / Page`. Single file: the folder path and file name.

## Decisions

- **Tabs, with windows as an option.** Each tab is one document; the rail follows the active tab (tree if the tab belongs to an open folder, otherwise just headings). Opening several files does not create several windows. A tab can be dragged out into its own window. Tabs are custom-drawn so both platforms match.
- **Themes style the document; chrome borrows the colours.** Rail, top bar and overlays always use the system UI font. They take background, text, border and accent from the theme. `--font-body`, `--font-heading` and `--font-mono` apply to rendered Markdown only.
- **A theme is one block of tokens.** A preset is a class on the window root that sets every token. Reader overrides (content width, text size, body font, code theme) are stored per theme. Custom themes are CSS files in a user themes folder, watched for changes like documents. A missing token falls back to Paper.

## Screens and states on the canvas

| Artboard | Shows |
|---|---|
| 1 · Start screen | Drop target, Open file / Open folder, pinned wikis, recent files and folders |
| 2 · Single file | Reading view with headings rail (Broadsheet theme) |
| 3 · Wiki view | Tree with nested headings, tabs, breadcrumb (Late Night theme) |
| 3b · Quick open | Search overlay with results |
| 4 · Theme picker and editor | Right-hand panel, live preview (Paper theme) |
| 5 · Windows chrome | Menu button in rail, window buttons in top bar |
| 6a | Broken internal link popover, missing-image placeholder |
| 6b | File deleted or moved while open |
| 6c | File changed while open (reload toast, changed-block highlight) |
| 6d | Very long document (progress hairline, back to top) |
| 6e | Narrow window, 520px |
| Rendering sample | Every supported Markdown element in one page |

## Theme tokens

| Token | Paper (default) | Late Night | Broadsheet |
|---|---|---|---|
| `--bg` | `#FFFFFF` | `#1A1C21` | `#F5EFE3` |
| `--surface` | `#F6F7F9` | `#15171B` | `#EEE6D6` |
| `--surface-2` | `#E9EDF3` | `#22262D` | `#E4D9C3` |
| `--text` | `#1C2028` | `#B7BCC6` | `#2A241D` |
| `--heading` | `#12151B` | `#DDE0E6` | `#1E1914` |
| `--muted` | `#5C6370` | `#8E95A3` | `#62574A` |
| `--accent` | `#2457C5` | `#86B8AC` | `#8C2F1B` |
| `--on-accent` | `#FFFFFF` | `#15171B` | `#FBF7EE` |
| `--link` | `#2457C5` | `#8CB4E8` | `#8C2F1B` |
| `--border` | `#E3E6EB` | `#272A31` | `#D8CDB9` |
| `--border-strong` | `#C9CED6` | `#3A3F48` | `#B8AA92` |
| `--inline-code-bg` | `#F1F3F6` | `#24272E` | `#EAE1D0` |
| `--code-bg` | `#F7F8FA` | `#15171B` | `#EAE1D0` |
| `--code-text` | `#1C2028` | `#B7BCC6` | `#2A241D` |
| `--code-border` | `#E3E6EB` | `#272A31` | `#D8CDB9` |
| `--syn-keyword` | `#7B3FB3` | `#C3A6E0` | `#8C2F1B` |
| `--syn-string` | `#A1480B` | `#D9B88A` | `#4F5F1E` |
| `--syn-comment` | `#6A7280` | `#8E95A3` | `#62574A` |
| `--syn-flag` | `#0B6E6E` | `#86B8AC` | `#3F5B73` |
| `--note-bg` | `#EEF3FD` | `#1E242C` | `#FBF7EE` |
| `--note-border` | `#C9D8F7` | `#2F3D4F` | `#C9BCA4` |
| `--note-text` | `#173F94` | `#A9C6EC` | `#3F5B73` |
| `--warn-bg` | `#FFF6E3` | `#25211A` | `#F8ECD2` |
| `--warn-border` | `#EBCF94` | `#4A3F28` | `#C9A46A` |
| `--warn-text` | `#6E4200` | `#E0C49B` | `#7A4A00` |
| `--font-body` | `'Inter',system-ui,sans-serif` | `'IBM Plex Sans',system-ui,sans-serif` | `'Newsreader',Georgia,serif` |
| `--font-heading` | `'Inter',system-ui,sans-serif` | `'IBM Plex Sans',system-ui,sans-serif` | `'Fraunces',Georgia,serif` |
| `--font-mono` | `'JetBrains Mono',ui-monospace,monospace` | `'JetBrains Mono',ui-monospace,monospace` | `'JetBrains Mono',ui-monospace,monospace` |
| `--base-size` | `16px` | `16px` | `19px` |
| `--line-height` | `1.65` | `1.7` | `1.6` |
| `--content-width` | `70ch` | `72ch` | `64ch` |
| `--heading-weight` | `650` | `600` | `600` |

Notes:

- Type scale is relative to `--base-size`: h1 2.1em, h2 1.45em, h3 1.18em, h4 1em, code 0.86em.
- Text size in the theme panel multiplies the base by 0.92, 1 or 1.12 (`--scale`).
- Content width options: 58ch, the theme's own value, 88ch.
- Code theme can follow the theme or use any preset's seven code tokens (`--code-bg`, `--code-text`, `--code-border`, `--syn-keyword`, `--syn-string`, `--syn-comment`, `--syn-flag`).
- Body font override: theme default, Inter, or Newsreader.
- Fonts used by the presets: Inter, IBM Plex Sans, Newsreader, Fraunces, JetBrains Mono. Bundle them with the app; do not load them from the network.
- All text colours were chosen to meet 4.5:1 contrast on their backgrounds. Keep that bar for any new preset.

## Rendering coverage

Headings h1 to h4, paragraphs, ordered and unordered lists (nested), task lists (read-only checkboxes), tables, fenced code with syntax highlighting and a copy button, inline code, blockquotes, GitHub-style callouts (`> [!NOTE]`, `> [!WARNING]`; tip, important and caution follow the same pattern), images with captions, footnotes, links between pages.

- **YAML front matter** becomes a metadata strip of `key: value` chips under the title. Hidden when there is none.
- **`[[_TOC_]]`** renders as an inline contents block built from the page's headings.
- **Mermaid:** both fenced `mermaid` blocks and Azure DevOps `::: mermaid` blocks go through one renderer, coloured from the theme tokens and drawn when scrolled into view. On a parse error, show the source as a code block with the error message. (The canvas shows drawn stand-ins, not real Mermaid output.)
- **Wide tables and long code lines** scroll horizontally inside their own box. The page itself never scrolls sideways.
- **Copy button** on code blocks shows a confirmation for about 1.5 seconds.
- **Footnotes** link both ways.

## Component inventory

Window and navigation:

- Window shell (macOS and Windows variants)
- Rail: quick-open button, section label, status footer
- Page tree row: leaf, folder, folder that is also a page, current
- Outline list: nested under the current page, or standalone for a single file
- Top bar: tab, new-tab button, icon button, theme button
- Breadcrumb line
- Start screen: drop zone, pinned and recent list items

Rendered Markdown:

- Headings, paragraph, lists, task-list item
- Front-matter strip
- Inline contents block
- Callout
- Code block (language label, copy button), inline code
- Table with scroll wrapper
- Mermaid block, figure with caption, blockquote, footnotes

Overlays and states:

- Quick-open palette: input, result row, empty state, key hints
- Theme panel: preset card, segmented control, token row
- Banner (file deleted), toast (reloaded), changed-block highlight
- Broken-link popover, missing-image placeholder
- Reading-progress hairline, back-to-top button

## Keyboard shortcuts

| Action | macOS | Windows |
|---|---|---|
| Open file | ⌘O | Ctrl+O |
| Open folder | ⇧⌘O | Ctrl+Shift+O |
| Quick open (pages, headings, text) | ⌘K | Ctrl+K |
| Find in page | ⌘F | Ctrl+F |
| Toggle sidebar | ⌘\ | Ctrl+\ |
| Focus mode | ⌘. | Ctrl+. |
| Open in editor | ⌘E | Ctrl+E |
| Theme panel | ⌘, | Ctrl+, |
| Next / previous heading | ⌥↓ / ⌥↑ | Alt+↓ / Alt+↑ |
| Back / forward | ⌘[ / ⌘] | Alt+← / Alt+→ |
| New tab | ⌘T | Ctrl+T |
| Close tab | ⌘W | Ctrl+W |
| Next / previous tab | ⌃Tab / ⌃⇧Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| New window | ⌘N | Ctrl+N |
| Text size up / down / reset | ⌘+ / ⌘− / ⌘0 | Ctrl++ / Ctrl+− / Ctrl+0 |
| Reload from disk | ⌘R | Ctrl+R |

Every control must be reachable by keyboard with a visible focus ring (2px accent outline).

## Interaction notes

### Scroll-spy

- The active heading is the last one whose top edge is above a line 120px below the top of the scroller.
- Recompute on scroll, at most once per animation frame, and after every reload.
- At the end of the document the last heading is active.
- The rail scrolls to keep the active item in view.
- Clicking an outline item scrolls smoothly so the heading lands 24px below the top. Skip the animation under `prefers-reduced-motion`.
- The outline lists h2 to h4. The h1 is the page title.

### Quick open

- Opens centred with the input focused.
- An empty query lists recent pages.
- Results rank page titles first, then headings, then body text. Matching is case-insensitive substring, with the match highlighted. Each row shows its kind (Page, Heading, Text) and where it lives.
- The index is built when a folder opens and updated as files change.
- ↑ / ↓ move the selection, Enter opens, ⌘/Ctrl+Enter opens in a new tab, Esc closes and returns focus to the document.
- In single-file mode it searches that file's headings and recent files.

### Live reload

- Watch the file (single) or the whole folder (wiki). Debounce by about 150ms.
- Re-render in place and keep the scroll position anchored to the nearest heading.
- Show a toast for about four seconds: "Reloaded from disk." Its "Show change" action scrolls to the first changed block and highlights it briefly.
- The tree updates when files or `.order` change.
- **File moved or deleted:** keep the last loaded copy on screen, strike through the tab title, and show a banner with "Locate file…" and "Close tab". Clear the banner if the file comes back.

### Wiki tree

- Order follows the `.order` file in each folder, then alphabetical for anything not listed.
- A folder with a same-named `.md` beside it is a page with children: clicking the label opens the page, clicking the chevron expands it.
- Show dashes in file names as spaces and decode Azure DevOps escapes.
- Images resolve relative to the page and from the wiki's `.attachments` folder.

### Links and images

- Links between pages navigate in place. With ⌘/Ctrl held they open in a new tab.
- External links open in the default browser.
- **Broken internal link:** wavy underline in the warning colour. Clicking shows a popover with the target path and a "Search for …" action.
- **Link to a missing heading:** open the page at the top and show the same notice.
- **Missing image:** dashed placeholder showing the path and alt text.

### Window chrome

- **macOS:** hidden title bar; traffic lights sit in the rail's top-left corner. When the rail is hidden they sit at the left of the top bar. Menus live in the system menu bar: File, View, Go, Window, Help.
- **Windows:** frameless window; minimise, maximise and close at the right of the top bar; a menu button in the rail opens the same menus, and Alt reveals it.
- Empty top-bar space drags the window.

### Focus mode, narrow windows, long documents

- **Focus mode** hides the rail and fades the top bar until the pointer nears the top edge.
- **Below 820px** the rail becomes an overlay drawer, tabs collapse to the active one, and button labels hide (icons remain).
- **Long documents** get a 2px progress hairline under the top bar and a back-to-top button after the first screen. The outline scrolls independently of the document.

### Theme panel

- Opens as a 340px panel to the right of the document, which stays visible and updates live.
- Sections: Presets (three cards), Reading (content width, text size, body font, code theme), Colors (one row per colour token with swatch and value), then "Duplicate as custom theme" and "Open theme file".
- In the prototype the colour rows are display-only. In the app each should open a colour picker and write an override.

## Security and safety

- Treat Markdown as untrusted: sanitise rendered HTML, and do not execute scripts or inline event handlers from documents.
- Renderer has no Node access (context isolation on); file reads go through the main process.
- Never write to the user's documents. "Open in editor" hands the path to the system default editor (configurable).

## Not yet designed

- Find in page (⌘F) UI.
- Preferences beyond themes (default editor, file associations, start-up behaviour).
- Print / export to PDF.
- The menu contents item by item.
- An app name and icon.
