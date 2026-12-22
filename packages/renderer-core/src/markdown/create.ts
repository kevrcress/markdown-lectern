import markdownIt, { type MarkdownIt } from 'markdown-it';
import anchor from 'markdown-it-anchor';
import footnote from 'markdown-it-footnote';
import { slug } from 'github-slugger';
import { alertsPlugin } from './alerts';
import { codePlugin } from './code';
import { mathPlugin } from './math';
import { structurePlugin } from './structure';
import { tasksPlugin } from './tasks';
import { wikiLinksPlugin } from './wikilinks';
import { tokensText } from './util';

/** GitHub-style heading slug. markdown-it-anchor appends -1, -2… for duplicates, as GitHub does. */
export function slugify(text: string): string {
  return slug(text);
}

/**
 * The one markdown-it configuration renderer-core uses. Raw HTML is allowed here and removed or
 * neutralised later by the sanitizer.
 */
export function createMarkdown(): MarkdownIt {
  const md = markdownIt({ html: true, linkify: true, typographer: false });
  md.use(footnote);
  md.use(codePlugin);
  md.use(mathPlugin);
  md.use(alertsPlugin);
  md.use(tasksPlugin);
  md.use(wikiLinksPlugin);
  md.use(anchor, {
    level: [1, 2, 3, 4, 5, 6],
    slugify,
    tabIndex: false,
    getTokensText: tokensText,
  });
  md.use(structurePlugin);
  return md;
}
