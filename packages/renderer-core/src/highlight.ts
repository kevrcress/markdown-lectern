import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';
import { escapeHtml } from './markdown/util';

/**
 * Shiki with the JavaScript regex engine (no WebAssembly). Grammars load lazily, one dynamic import per
 * language, the first time a document uses it.
 *
 * Instead of inline colours, each token gets one of the design's four syntax classes, chosen from its
 * TextMate scopes: `.k` keyword, `.s` string, `.c` comment, `.f` flag/constant. Their colours come from the
 * theme tokens (`--syn-keyword` and friends), so code follows the active theme with no re-highlighting.
 */

const THEME: ThemeRegistration = { name: 'lectern', settings: [] };

/** Checked against each scope from the innermost outwards; the first match wins. '' means plain text. */
const SCOPE_RULES: readonly (readonly [RegExp, string])[] = [
  [/^(comment|punctuation\.definition\.comment)/, 'c'],
  [/^punctuation\.definition\.string/, 's'],
  [/^(constant|variable\.parameter|support\.constant)/, 'f'],
  [/^(keyword\.operator|punctuation|meta\.brace)/, ''],
  [/^string\.unquoted\.argument/, ''],
  [/^(entity\.name\.type|support\.type\.primitive|support\.class|entity\.other\.inherited-class)/, 'f'],
  [
    /^(keyword|storage|entity\.name\.(function|command|tag)|support\.(function|type\.property-name)|markup\.heading)/,
    'k',
  ],
  [/^(string|markup\.inline\.raw)/, 's'],
];

function classForScopes(scopes: readonly string[]): string {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i] ?? '';
    for (const [re, cls] of SCOPE_RULES) if (re.test(scope)) return cls;
  }
  return '';
}

let highlighter: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine() });
  return highlighter;
}

let ready: HighlighterCore | null = null;

function isBundled(lang: string): lang is keyof typeof bundledLanguages {
  return Object.prototype.hasOwnProperty.call(bundledLanguages, lang);
}

/** Load grammars for every language named in `langs` that Shiki knows. Unknown names are ignored. */
export async function ensureLanguages(langs: Iterable<string>): Promise<void> {
  const h = await getHighlighter();
  ready = h;
  const loaded = new Set(h.getLoadedLanguages());
  const wanted = [...new Set(langs)].filter((l) => isBundled(l) && !loaded.has(l));
  await Promise.all(
    wanted.map(async (lang) => {
      if (!isBundled(lang)) return;
      try {
        const mod = await bundledLanguages[lang]();
        await h.loadLanguage(mod.default);
      } catch (err) {
        // A grammar that fails to load just leaves that block unhighlighted.
        console.warn(`[renderer-core] could not load grammar "${lang}":`, err);
      }
    }),
  );
}

/**
 * Highlight synchronously. Returns null when the highlighter is not ready, the language is not loaded, or the
 * code cannot be highlighted, and the caller falls back to escaped plain text.
 */
export function highlightSync(code: string, lang: string): string | null {
  const h = ready;
  if (!h || !lang || !h.getLoadedLanguages().includes(lang)) return null;
  let tokens;
  try {
    ({ tokens } = h.codeToTokens(code.replace(/\n$/, ''), {
      lang,
      theme: 'lectern',
      includeExplanation: 'scopeName',
    }));
  } catch (err) {
    // Shiki gives a line half a second. With explanations it goes over each line twice, and throws when only the
    // first pass was cut short, as on a very busy computer. That must not cost the reader the page.
    console.warn(`[renderer-core] could not highlight a "${lang}" block:`, err);
    return null;
  }
  return tokens
    .map((line) => {
      let html = '';
      let open = '';
      for (const t of line) {
        for (const part of t.explanation ?? [{ content: t.content, scopes: [] }]) {
          const cls = part.content.trim() === '' ? open : classForScopes(part.scopes.map((sc) => sc.scopeName));
          if (cls !== open) {
            if (open) html += '</span>';
            if (cls) html += `<span class="${cls}">`;
            open = cls;
          }
          html += escapeHtml(part.content);
        }
      }
      return open ? html + '</span>' : html;
    })
    .join('\n');
}
