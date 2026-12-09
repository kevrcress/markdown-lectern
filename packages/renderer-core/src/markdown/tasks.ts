import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import { ICONS } from './icons';

const BOX = /^\[([ xX])\][ \t]+/;

function addClass(token: Token, cls: string): void {
  const existing = token.attrGet('class');
  token.attrSet('class', existing ? `${existing} ${cls}` : cls);
}

/**
 * Read-only task lists: `- [ ] item` and `- [x] item` render with the design's checkbox icons.
 * A list whose items are all tasks gets `.tasks`; each task item gets `.task`.
 */
export function tasksPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'task_lists', (state: StateCore) => {
    const tokens = state.tokens;
    const listStack: { open: Token; items: number; tasks: number }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t) continue;
      if (t.type === 'bullet_list_open' || t.type === 'ordered_list_open') {
        listStack.push({ open: t, items: 0, tasks: 0 });
        continue;
      }
      if (t.type === 'bullet_list_close' || t.type === 'ordered_list_close') {
        const list = listStack.pop();
        if (list && list.items > 0 && list.items === list.tasks) addClass(list.open, 'tasks');
        continue;
      }
      if (t.type !== 'list_item_open') continue;
      const list = listStack[listStack.length - 1];
      if (list) list.items++;
      const inline = tokens[i + 2];
      if (tokens[i + 1]?.type !== 'paragraph_open' || inline?.type !== 'inline') continue;
      const m = BOX.exec(inline.content);
      const first = inline.children?.[0];
      if (!m || first?.type !== 'text' || !BOX.test(first.content)) continue;

      const done = m[1] !== ' ';
      first.content = first.content.replace(BOX, '');
      inline.content = inline.content.replace(BOX, '');
      const box = new state.Token('html_inline', '', 0);
      box.content = done ? ICONS.taskDone : ICONS.taskOpen;
      inline.children?.unshift(box);
      addClass(t, done ? 'task done' : 'task');
      if (list) list.tasks++;
    }
  });
}
