import DOMPurify, { type DOMPurify as Purifier } from 'dompurify';
import { ICONS } from './markdown/icons';
import { defaultResolveImage, defaultResolveLink } from './resolve';
import type { FileContext, ImageResolution } from './types';

/**
 * Classes renderer-core itself emits. Raw HTML in a document may only use these, so a document cannot
 * borrow the app's chrome classes to draw a fake toast or dialog over the window.
 */
const ALLOWED_CLASSES = new Set([
  'code',
  'code-head',
  'code-lang',
  'code-body',
  'ibtn',
  'copy',
  'k',
  's',
  'c',
  'f',
  'callout',
  'callout-body',
  'callout-title',
  'note',
  'warn',
  'tip',
  'important',
  'warning',
  'caution',
  'tablewrap',
  'mermaid',
  'mermaid-src',
  'toc-inline',
  'fm',
  'task',
  'tasks',
  'done',
  'task-box',
  'task-fill',
  'task-check',
  'footnotes',
  'footnote-ref',
  'footnote-backref',
  'footnote-item',
  'math-block',
  'math-error',
  // Column alignment inside a formula.
  'tml-left',
  'tml-right',
]);

const FORBID_TAGS = [
  'script',
  'style',
  'link',
  'meta',
  'base',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'noscript',
  'template',
  'portal',
  'dialog',
];
const FORBID_ATTR = [
  'style',
  'srcset',
  'formaction',
  'action',
  'ping',
  'autofocus',
  'target',
  'background',
  // Popover and invoker commands open content in the browser's top layer, above the app's own UI.
  'popover',
  'popovertarget',
  'popovertargetaction',
  'command',
  'commandfor',
  'inert',
];

let purifier: Purifier | null = null;

function getPurifier(): Purifier {
  if (purifier) return purifier;
  if (typeof window === 'undefined') {
    throw new Error('renderer-core: sanitize needs a DOM (window). Run it in a renderer, a browser, or jsdom.');
  }
  const p = DOMPurify(window);
  p.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName !== 'class') return;
    const kept = data.attrValue.split(/\s+/).filter((c) => ALLOWED_CLASSES.has(c));
    if (kept.length === 0) data.keepAttr = false;
    else data.attrValue = kept.join(' ');
  });
  purifier = p;
  return p;
}

export interface SanitizeResult {
  /** A detached element holding the sanitized document. */
  readonly root: HTMLElement;
  readonly blockedRemoteImages: number;
}

/**
 * The design's dashed image placeholder: an icon, a bold title, the path or URL, and the alt text.
 * With `remoteUrl` it also carries a "Load images" button. Built with DOM APIs from trusted constants.
 */
export function imagePlaceholder(
  doc: Document,
  title: string,
  detail: string,
  alt: string,
  remoteUrl?: string,
): HTMLElement {
  const box = doc.createElement('span');
  box.className = remoteUrl ? 'missing remote' : 'missing';
  box.innerHTML = ICONS.image; // trusted constant
  const text = doc.createElement('span');
  const strong = doc.createElement('strong');
  strong.textContent = title;
  const code = doc.createElement('code');
  code.textContent = detail;
  text.append(strong, doc.createElement('br'), code);
  if (alt) {
    text.append(doc.createElement('br'), doc.createTextNode(`Alt text: ${alt}`));
  }
  box.append(text);
  if (remoteUrl) {
    box.dataset['remoteSrc'] = remoteUrl;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn load-images';
    btn.textContent = 'Load images';
    box.append(btn);
  }
  return box;
}

function applyImage(img: HTMLImageElement, res: ImageResolution, ctx: FileContext): boolean {
  const doc = img.ownerDocument;
  const alt = img.getAttribute('alt') ?? '';
  switch (res.kind) {
    case 'local':
      img.setAttribute('src', res.url);
      img.setAttribute('loading', 'lazy');
      if (res.path) img.dataset['path'] = res.path;
      return false;
    case 'remote':
      if (ctx.allowRemoteImages) {
        img.setAttribute('src', res.url);
        img.setAttribute('loading', 'lazy');
        img.setAttribute('referrerpolicy', 'no-referrer');
        return false;
      }
      img.replaceWith(imagePlaceholder(doc, 'Remote image not loaded', res.url, alt, res.url));
      return true;
    case 'missing':
      img.replaceWith(imagePlaceholder(doc, 'Image not found', res.path, alt));
      return false;
    case 'blocked':
      img.replaceWith(imagePlaceholder(doc, 'Image blocked', res.src, alt));
      return false;
  }
}

/**
 * Sanitize rendered HTML, then resolve every link and image through the host's resolvers.
 * The resolution pass runs on the already-sanitized DOM and only adds markup built from trusted constants.
 */
export function sanitize(html: string, ctx: FileContext = {}): SanitizeResult {
  const fragment = getPurifier().sanitize(html, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    FORBID_TAGS,
    FORBID_ATTR,
    ALLOW_DATA_ATTR: true,
    RETURN_DOM_FRAGMENT: true,
  });
  const doc = window.document;
  const root = doc.createElement('div');
  if (fragment) root.append(fragment);

  const resolveLink = ctx.resolveLink ?? ((href: string) => defaultResolveLink(href, ctx));
  const resolveImage = ctx.resolveImage ?? ((src: string) => defaultResolveImage(src, ctx));

  for (const a of Array.from(root.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    const res = resolveLink(href);
    a.setAttribute('data-link', res.kind);
    switch (res.kind) {
      case 'external':
        a.setAttribute('href', res.href);
        a.setAttribute('rel', 'noopener noreferrer');
        break;
      case 'anchor':
        a.setAttribute('href', `#${res.anchor}`);
        break;
      case 'internal':
      case 'broken':
        a.setAttribute('data-target', res.target);
        if (res.anchor) a.setAttribute('data-anchor', res.anchor);
        if (res.kind === 'broken') a.classList.add('broken');
        break;
      case 'asset':
        a.setAttribute('data-target', res.target);
        break;
      case 'blocked':
        a.removeAttribute('href');
        a.classList.add('blocked');
        a.setAttribute('title', `Link blocked: ${href}`);
        break;
    }
  }

  let blockedRemoteImages = 0;
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src');
    if (!src) {
      img.remove();
      continue;
    }
    if (applyImage(img, resolveImage(src), ctx)) blockedRemoteImages++;
  }

  return { root, blockedRemoteImages };
}
