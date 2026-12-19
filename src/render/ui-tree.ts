import { THEME_ROLES } from './ansi.ts';

/** TRAE CLI's UI tree subset the footer uses: styled text runs inside one root text node. */
export type UiColor = 'green' | 'yellow' | 'red' | `status-${string}` | `#${string}`;

export interface UiTextNode {
  readonly type: 'text';
  readonly props?: { readonly color?: UiColor; readonly weight?: 'bold' };
  readonly children: ReadonlyArray<UiTextNode | string>;
}

/** Host decode limits (`statusline.d.ts`): 256 non-null nodes and 16 KiB of leaf text. */
const MAX_NODES = 256;
const MAX_TEXT_BYTES = 16 * 1024;

const ESC = String.fromCharCode(0x1b);
const SGR_RE = new RegExp(`${ESC}\\[([0-9;]*)m`, 'g');
const OTHER_ESCAPE_RE = new RegExp(`${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][\\s\\S]*?(?:\\x07|${ESC}\\\\))`, 'g');

const BASIC_COLORS: Readonly<Record<string, UiColor>> = { '31': 'red', '32': 'green', '33': 'yellow', '92': 'green' };

const ROLE_COLORS: ReadonlyMap<string, UiColor> = new Map<string, UiColor>([
  [THEME_ROLES.model.join(';'), 'status-model'],
  [THEME_ROLES.path.join(';'), 'status-path'],
  [THEME_ROLES.branch.join(';'), 'status-branch'],
  [THEME_ROLES.metadata.join(';'), 'status-metadata'],
  [THEME_ROLES.faint.join(';'), 'status-metadata'],
]);

interface Style {
  color: UiColor | null;
  bold: boolean;
}

function hexColor(rgb: readonly number[]): UiColor {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

function applySgr(style: Style, params: string): void {
  const codes = params.length === 0 ? ['0'] : params.split(';');
  for (let i = 0; i < codes.length; i += 1) {
    const code = codes[i] ?? '';
    if (code === '0') {
      style.color = null;
      style.bold = false;
    } else if (code === '1') style.bold = true;
    else if (code === '22') style.bold = false;
    else if (code === '39') style.color = null;
    else if (Object.hasOwn(BASIC_COLORS, code)) style.color = BASIC_COLORS[code] ?? null;
    else if (code === '38' && codes[i + 1] === '2') {
      const rgb = codes.slice(i + 2, i + 5).map(Number);
      style.color = ROLE_COLORS.get(rgb.join(';')) ?? hexColor(rgb);
      i += 4;
    }
  }
}

function node(text: string, style: Style): UiTextNode | string {
  if (style.color === null && !style.bold) return text;
  return {
    type: 'text',
    props: { ...(style.color === null ? {} : { color: style.color }), ...(style.bold ? { weight: 'bold' } : {}) },
    children: [text],
  };
}

function spansOf(line: string): Array<{ text: string; style: Style }> {
  const spans: Array<{ text: string; style: Style }> = [];
  const style: Style = { color: null, bold: false };
  let last = 0;
  const push = (text: string): void => {
    const clean = text.replace(OTHER_ESCAPE_RE, '');
    if (clean.length === 0) return;
    const prev = spans.at(-1);
    if (prev !== undefined && prev.style.color === style.color && prev.style.bold === style.bold) prev.text += clean;
    else spans.push({ text: clean, style: { ...style } });
  };
  for (const match of line.matchAll(SGR_RE)) {
    push(line.slice(last, match.index));
    applySgr(style, match[1] ?? '');
    last = match.index + match[0].length;
  }
  push(line.slice(last));
  return spans;
}

const UTF8 = new TextEncoder();

function plainText(lines: readonly string[]): string {
  return lines.map((l) => l.replace(SGR_RE, '').replace(OTHER_ESCAPE_RE, '')).join('\n');
}

/**
 * Converts the rendered ANSI rows into one UI tree root. Rows are joined with newlines inside a single text node,
 * which the host renders as separate footer rows; a tree over the host's limits degrades to unstyled text.
 */
export function toUiTree(lines: readonly string[]): UiTextNode | null {
  if (lines.length === 0) return null;
  const children: Array<UiTextNode | string> = [];
  let nodes = 1;
  lines.forEach((line, index) => {
    if (index > 0) {
      children.push('\n');
      nodes += 1;
    }
    for (const span of spansOf(line)) {
      const child = node(span.text, span.style);
      children.push(child);
      nodes += typeof child === 'string' ? 1 : 2;
    }
  });
  const plain = plainText(lines);
  if (UTF8.encode(plain).length > MAX_TEXT_BYTES)
    return { type: 'text', children: [plain.slice(0, MAX_TEXT_BYTES / 4)] };
  return nodes > MAX_NODES ? { type: 'text', children: [plain] } : { type: 'text', children };
}
