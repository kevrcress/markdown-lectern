/**
 * Click handling for rendered documents. Every link click is intercepted: nothing in a document can
 * navigate the window. External links go to the default browser through the main process.
 */

/** Where a click opens a page: in place, in a new tab (⌘/Ctrl), or beside this one (⌥/Alt). */
export type Where = 'here' | 'tab' | 'side';

export function whereTo(event: MouseEvent | KeyboardEvent): Where {
  if (event.metaKey || event.ctrlKey) return 'tab';
  return event.altKey ? 'side' : 'here';
}

export interface LinkHandlers {
  readonly openInternal: (target: string, anchor: string | null, where: Where) => void;
  /** A link to a local file that is not a Markdown page. */
  readonly openAttachment: (target: string) => void;
  readonly scrollToAnchor: (anchor: string) => void;
  readonly broken: (link: HTMLAnchorElement) => void;
}

export function handleDocClick(event: MouseEvent, handlers: LinkHandlers): void {
  const el = event.target instanceof Element ? event.target : null;
  const link = el?.closest('a');
  if (!link) return;
  event.preventDefault();
  const kind = link.dataset['link'];
  switch (kind) {
    case 'external': {
      const href = link.getAttribute('href');
      if (href) void window.lectern.openExternal(href);
      break;
    }
    case 'anchor': {
      const href = link.getAttribute('href') ?? '';
      handlers.scrollToAnchor(decodeURIComponent(href.replace(/^#/, '')));
      break;
    }
    case 'internal': {
      const target = link.dataset['target'];
      if (target) handlers.openInternal(target, link.dataset['anchor'] ?? null, whereTo(event));
      break;
    }
    case 'asset': {
      const target = link.dataset['target'];
      if (target) handlers.openAttachment(target);
      break;
    }
    case 'broken':
      handlers.broken(link);
      break;
    default:
      // 'blocked' links do nothing.
      break;
  }
}

/** Copy buttons on code blocks: copy the code text and confirm for about 1.5 seconds. */
export async function handleCopyClick(event: MouseEvent): Promise<void> {
  const btn = event.target instanceof Element ? event.target.closest('button.copy') : null;
  if (!(btn instanceof HTMLButtonElement)) return;
  const code = btn.closest('.code')?.querySelector('pre code');
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code.textContent ?? '');
  } catch (err) {
    console.error('[copy] clipboard write failed:', err);
    return;
  }
  const label = btn.querySelector('span');
  btn.classList.add('copied');
  if (label) label.textContent = 'Copied';
  window.setTimeout(() => {
    btn.classList.remove('copied');
    if (label) label.textContent = 'Copy';
  }, 1500);
}
