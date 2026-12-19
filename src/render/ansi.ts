import type { ColorDepth } from '../domain/types.ts';

type Rgb = readonly [number, number, number];

/**
 * Truecolor roles measured from TRAE CLI's default theme (its `builtin` status items). The footer surface maps each
 * of them back to the matching theme color name, so inside TRAE CLI they follow whatever theme the user picked;
 * companion surfaces print them as measured.
 */
export const THEME_ROLES: Readonly<Record<'model' | 'path' | 'branch' | 'metadata' | 'faint', Rgb>> = {
  /** `status-model`: the model name. */
  model: [0xf6, 0xe2, 0xb7],
  /** `status-path`: the workspace folder. */
  path: [0xab, 0xdf, 0xa7],
  /** `status-branch`: the git branch. */
  branch: [0xa6, 0xe3, 0xa1],
  /** `status-metadata`: labels, units and secondary text. */
  metadata: [0x94, 0x99, 0xae],
  /** `status-metadata`, dimmer: separators and empty bar cells. */
  faint: [0x64, 0x68, 0x6c],
};

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

function fg([r, g, b]: Rgb): string {
  return `${ESC}[38;2;${r};${g};${b}m`;
}

export const RESET = '\x1b[0m';
export const BOLD = '\x1b[1m';
/** TRAE CLI draws its banner in palette green (SGR 32), so the brand follows the terminal's own green. */
export const BRAND = '\x1b[32m';
/** Brighter green for emphasized values and active work. */
export const MINT = '\x1b[92m';
/** Thresholds crossed: context half full, plan running low, slow responses. */
export const WARNING = '\x1b[33m';
/** Failures and anomalies: failed tools, near-full context. */
export const DANGER = '\x1b[31m';
export const MODEL: string = fg(THEME_ROLES.model);
export const PATH: string = fg(THEME_ROLES.path);
export const BRANCH: string = fg(THEME_ROLES.branch);
export const MUTED: string = fg(THEME_ROLES.metadata);
const FAINT: string = fg(THEME_ROLES.faint);

export const SEP: string = ` ${FAINT}│${RESET} `;
export const SUB_SEP: string = ` ${FAINT}|${RESET} `;
export const DOT_SEP: string = ` ${FAINT}·${RESET} `;

const BAR_CELLS = 10;
const ANSI_RE = new RegExp(`${ESC}(?:\\[[0-9;]*m|\\][\\s\\S]*?(?:${BEL}|${ESC}\\\\))`, 'g');
const ZERO_WIDTH_RE = /^[\p{Mn}\p{Me}\p{Cf}]$/u;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '');
}

function isWideCodePoint(cp: number): boolean {
  return (
    cp >= 0x1100 &&
    (cp <= 0x115f ||
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
      (cp >= 0x3250 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0xa4c6) ||
      (cp >= 0xa960 && cp <= 0xa97c) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6b) ||
      (cp >= 0xff01 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f000 && cp <= 0x3fffd))
  );
}

function charWidth(ch: string): number {
  if (ZERO_WIDTH_RE.test(ch)) return 0;
  return isWideCodePoint(ch.codePointAt(0) ?? 0) ? 2 : 1;
}

export function visibleLen(text: string): number {
  let cols = 0;
  for (const ch of stripAnsi(text)) cols += charWidth(ch);
  return cols;
}

/** Truncates to `maxCols` visible columns with a trailing `…`; styling is dropped when truncation happens. */
export function truncateToWidth(text: string, maxCols: number): string {
  const limit = Math.floor(maxCols);
  if (!Number.isFinite(limit) || limit <= 0) return '';
  if (visibleLen(text) <= limit) return text;
  if (limit === 1) return '…';
  let out = '';
  let cols = 0;
  for (const ch of stripAnsi(text)) {
    const w = charWidth(ch);
    if (cols + w > limit - 1) break;
    out += ch;
    cols += w;
  }
  return `${out}…`;
}

export function colorForUsedPct(pct: number): string {
  if (pct >= 80) return DANGER;
  if (pct >= 50) return WARNING;
  return MINT;
}

export function colorForRemainingPct(pct: number): string {
  if (pct < 20) return DANGER;
  if (pct < 50) return WARNING;
  return MINT;
}

export function renderBar(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  let filled = Math.round((clamped / 100) * BAR_CELLS);
  if (clamped > 0 && filled === 0) filled = 1;
  const fill = clamped >= 50 ? colorForUsedPct(clamped) : BRAND;
  return `${fill}${'█'.repeat(filled)}${FAINT}${'░'.repeat(BAR_CELLS - filled)}${RESET}`;
}

const CUBE_LEVELS: readonly number[] = [0, 95, 135, 175, 215, 255];
const TRUECOLOR_FG_RE = new RegExp(`${ESC}\\[38;2;(\\d+);(\\d+);(\\d+)m`, 'g');

function distanceSq(a: Rgb, b: Rgb): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function nearestCubeStep(value: number): number {
  let best = 0;
  for (let i = 1; i < CUBE_LEVELS.length; i += 1) {
    if (Math.abs((CUBE_LEVELS[i] ?? 0) - value) < Math.abs((CUBE_LEVELS[best] ?? 0) - value)) best = i;
  }
  return best;
}

/** Nearest xterm-256 entry: the 6x6x6 color cube or the 24-step gray ramp, whichever is closer. */
function toXterm256(rgb: Rgb): number {
  const r = nearestCubeStep(rgb[0]);
  const g = nearestCubeStep(rgb[1]);
  const b = nearestCubeStep(rgb[2]);
  const cube: Rgb = [CUBE_LEVELS[r] ?? 0, CUBE_LEVELS[g] ?? 0, CUBE_LEVELS[b] ?? 0];
  const grayStep = Math.max(0, Math.min(23, Math.round((rgb[0] + rgb[1] + rgb[2]) / 3 / 10 - 0.8)));
  const gray = 8 + 10 * grayStep;
  return distanceSq(rgb, cube) <= distanceSq(rgb, [gray, gray, gray]) ? 16 + 36 * r + 6 * g + b : 232 + grayStep;
}

/** Renders the palette's truecolor codes at the terminal's depth: as is, as xterm-256 codes, or not at all. */
export function applyColorDepth(text: string, depth: ColorDepth): string {
  if (depth === 'truecolor') return text;
  if (depth === 'none') return stripAnsi(text);
  return text.replace(TRUECOLOR_FG_RE, (_match, r: string, g: string, b: string) => {
    return `${ESC}[38;5;${toXterm256([Number(r), Number(g), Number(b)])}m`;
  });
}
