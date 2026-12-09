import { parse } from 'yaml';
import type { FrontMatter } from './types';

const OPEN = /^---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/;

export interface FrontMatterSplit {
  readonly frontMatter: FrontMatter;
  /** The document with the front-matter lines blanked out, so markdown-it line numbers still match the file. */
  readonly body: string;
}

const NONE: FrontMatter = { data: null, chips: [] };

function chipValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(chipValue).join(', ');
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Split YAML front matter off the top of a document. Only a block that starts on line 1 counts. */
export function splitFrontMatter(source: string): FrontMatterSplit {
  const text = source.startsWith('﻿') ? source.slice(1) : source;
  if (!OPEN.test(text)) return { frontMatter: NONE, body: text };
  const lines = text.split('\n');
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (CLOSE.test((lines[i] ?? '').replace(/\r$/, ''))) {
      end = i;
      break;
    }
  }
  if (end < 0) return { frontMatter: NONE, body: text };
  const yamlText = lines.slice(1, end).join('\n');
  const body = lines.map((line, i) => (i <= end ? '' : line)).join('\n');
  try {
    const data: unknown = parse(yamlText);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      return { frontMatter: NONE, body };
    }
    const record = data as Record<string, unknown>;
    const chips = Object.entries(record).map(([k, v]) => `${k}: ${chipValue(v)}`);
    return { frontMatter: { data: record, chips }, body };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { frontMatter: { data: null, chips: [], error: message }, body };
  }
}
