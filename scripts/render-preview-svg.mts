import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultConfig } from '../src/domain/config.ts';
import type { ProgressJob, ProgressRun } from '../src/domain/types.ts';
import { isMainEntry } from '../src/platform/main-entry.ts';
import { formatHud } from '../src/render/format-hud.ts';
import { previewFixture } from '../src/render/preview-fixture.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Fixed clock so the committed asset is reproducible.
const PREVIEW_NOW_MS = Date.UTC(2026, 11, 3, 12, 0, 0);
// Wide enough for the identity row to keep its Credits segment.
const COLS = 132;
const CHAR_W = 8.1;
const LINE_H = 20;
const FONT_SIZE = 13.5;
const PAD_X = 22;
const TITLE_BAR_H = 34;
const PAD_TOP = 16;
const PAD_BOTTOM = 14;
const FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

// TRAE CLI's own TUI colors, measured from a live session (truecolor SGR in its output).
const HOST = {
  background: '#1E2127',
  chrome: '#181A1F',
  outline: '#3A3F47',
  text: '#E6EDF3',
  hint: '#9499AE',
  faint: '#64686C',
  rule: '#3A3F47',
} as const;

// How a dark terminal theme draws the palette colors the HUD uses (SGR 31/32/33/92).
const PALETTE: Readonly<Record<number, string>> = {
  31: '#F07178',
  32: '#5FB54A',
  33: '#E5C07B',
  92: '#8BD86B',
};

const INTRO_ROWS = 4;

interface Span {
  readonly text: string;
  readonly fill: string;
  readonly bold?: boolean;
  readonly dim?: boolean;
}

const SGR_RE = new RegExp(`${String.fromCharCode(0x1b)}\\[([0-9;]*)m`, 'g');

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function hex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Splits one truecolor HUD row into spans, as the host's terminal would color it. */
function ansiSpans(line: string): Span[] {
  const spans: Span[] = [];
  let fill: string = HOST.text;
  let bold = false;
  let cursor = 0;
  const flush = (text: string): void => {
    if (text.length > 0) spans.push({ text, fill, bold });
  };
  for (const match of line.matchAll(SGR_RE)) {
    flush(line.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const codes = (match[1] ?? '').split(';').map(Number);
    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i];
      if (code === 0) {
        fill = HOST.text;
        bold = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 39) fill = HOST.text;
      else if (code !== undefined && PALETTE[code] !== undefined) fill = PALETTE[code] ?? HOST.text;
      else if (code === 38 && codes[i + 1] === 2) {
        fill = hex(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0);
        i += 4;
      }
    }
  }
  flush(line.slice(cursor));
  return spans;
}

function x(col: number): number {
  return PAD_X + col * CHAR_W;
}

function rowTop(row: number): number {
  return TITLE_BAR_H + PAD_TOP + row * LINE_H;
}

function textRow(row: number, col: number, spans: readonly Span[], anchor: 'start' | 'end' = 'start'): string {
  const body = spans
    .map((s) => {
      const weight = s.bold === true ? ' font-weight="700"' : '';
      const opacity = s.dim === true ? ' fill-opacity="0.6"' : '';
      return `<tspan fill="${s.fill}"${weight}${opacity}>${escapeXml(s.text)}</tspan>`;
    })
    .join('');
  const baseline = rowTop(row) + LINE_H * 0.72;
  const anchorAttr = anchor === 'end' ? ' text-anchor="end"' : '';
  return `  <text x="${x(col).toFixed(1)}" y="${baseline.toFixed(1)}"${anchorAttr} xml:space="preserve">${body}</text>`;
}

function hRule(row: number, fromCol: number, toCol: number): string {
  const y = rowTop(row) + LINE_H / 2;
  return `  <line x1="${x(fromCol).toFixed(1)}" y1="${y}" x2="${x(toCol).toFixed(1)}" y2="${y}" stroke="${HOST.rule}" stroke-width="1.2"/>`;
}

/** A finished exchange above the prompt, so the footer is seen where it lives: under the composer. */
function intro(): string[] {
  return [
    textRow(0, 0, [
      { text: '> ', fill: HOST.hint },
      { text: 'Port the HUD to TRAE CLI and keep every row inside the footer', fill: HOST.text },
    ]),
    textRow(2, 0, [
      { text: '● ', fill: PALETTE[32] ?? HOST.text },
      { text: 'Wired the status line as a UI tree; running pnpm verify now.', fill: HOST.text },
    ]),
  ];
}

/** Composer box, the HUD rows TRAE CLI draws under it, and the host's own hint row. */
function session(hudLines: readonly string[], firstRow: number): string[] {
  const prompt = firstRow + 1;
  const draft = 'Show me the credits left on my plan';
  const cursorX = x(2 + draft.length);
  const hudRow = prompt + 2;
  const footerRow = hudRow + hudLines.length;
  return [
    hRule(firstRow, 0, COLS),
    textRow(prompt, 0, [
      { text: '> ', fill: HOST.hint },
      { text: draft, fill: HOST.text },
    ]),
    `  <rect x="${cursorX.toFixed(1)}" y="${rowTop(prompt) + 2}" width="${CHAR_W.toFixed(1)}" height="${LINE_H - 4}" fill="${HOST.text}" fill-opacity="0.85"/>`,
    hRule(prompt + 1, 0, COLS),
    ...hudLines.map((line, i) => textRow(hudRow + i, 0, ansiSpans(line))),
    textRow(footerRow, 0, [{ text: '? for shortcuts', fill: HOST.faint }]),
  ];
}

/** Fictional dispatched agents, so the asset needs no screenshot of a real session. */
function dispatchedRun(): ProgressRun {
  const job = (
    name: string,
    title: string,
    action: ProgressJob['action'],
    steps: number,
    ageSec: number,
  ): ProgressJob => ({
    name,
    title,
    state: 'running',
    startedAtMs: PREVIEW_NOW_MS - ageSec * 1000,
    lastAtMs: PREVIEW_NOW_MS - 1000,
    endedAtMs: null,
    action,
    steps,
    reason: '',
  });
  return {
    pid: 1,
    caller: 'traecli',
    sessionId: undefined,
    cwd: '/Users/me/work/trae-hud',
    closedAtMs: null,
    isDispatcherAlive: true,
    jobs: [
      job('Codex', 'Review the parser', { kind: 'run', target: 'pnpm test' }, 12, 139),
      job('Gemini', 'Check the docs', { kind: 'read', target: 'docs/architecture.md' }, 7, 82),
      job('Kimi', 'Translate release notes', { kind: 'edit', target: 'README.zh-CN.md' }, 5, 47),
    ],
  };
}

export function buildPreviewSvg(): string {
  const fixture = previewFixture(PREVIEW_NOW_MS);
  const input = {
    ...fixture,
    agentProgress: [dispatchedRun()],
    config: defaultConfig('full'),
    termWidth: COLS,
    nowMs: PREVIEW_NOW_MS,
  };
  const hudLines = formatHud(input, { colorDepth: 'truecolor' });
  const sessionRow = INTRO_ROWS;
  const rows = sessionRow + 3 + hudLines.length + 1;
  const width = Math.ceil(PAD_X * 2 + COLS * CHAR_W);
  const height = Math.ceil(TITLE_BAR_H + PAD_TOP + rows * LINE_H + PAD_BOTTOM);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="trae-hud status line under the prompt of a TRAE CLI session">`,
    `  <rect width="${width}" height="${height}" rx="10" fill="${HOST.background}"/>`,
    `  <path d="M10 0H${width - 10}A10 10 0 0 1 ${width} 10V${TITLE_BAR_H}H0V10A10 10 0 0 1 10 0Z" fill="${HOST.chrome}"/>`,
    `  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="10" fill="none" stroke="${HOST.outline}"/>`,
    '  <circle cx="20" cy="17" r="5.5" fill="#FF5F57"/>',
    '  <circle cx="38" cy="17" r="5.5" fill="#FEBC2E"/>',
    '  <circle cx="56" cy="17" r="5.5" fill="#28C840"/>',
    `  <text x="${width / 2}" y="21.5" text-anchor="middle" fill="${HOST.hint}" font-family="${FONT_FAMILY}" font-size="12">traecli — ~/work/trae-hud</text>`,
    `  <g font-family="${FONT_FAMILY}" font-size="${FONT_SIZE}">`,
    ...intro(),
    ...session(hudLines, sessionRow),
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}

if (isMainEntry(import.meta.url)) {
  const outPath = path.join(REPO_ROOT, 'assets', 'preview.svg');
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, buildPreviewSvg(), 'utf8');
  process.stdout.write(`[OK] wrote ${outPath}\n`);
}
