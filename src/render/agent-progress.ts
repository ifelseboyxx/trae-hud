import { agentProgressRows, type ProgressPhase, type ProgressRow } from '../domain/agent-progress.ts';
import { fmtClock, fmtSilence, MS_PER_SEC } from '../domain/format.ts';
import type { HudRenderInput, ProgressAction } from '../domain/types.ts';
import { DONE, FAILED, RUNNING } from './activity.ts';
import { DOT_SEP, MINT, MODEL, MUTED, RESET, truncateToWidth, visibleLen, WARNING } from './ansi.ts';
import { fitParts, formatOverflow, type Part } from './pack-line.ts';

const MAX_ROWS = 3;
const JUST_NOW_MS = 3_000;
const MAX_NAME_COLS = 16;
const MAX_TITLE_COLS = 40;
const MIN_TITLE_COLS = 4;
const MAX_DETAIL_COLS = 48;

/** Lower drops first; the head (glyph, name, time) outlives everything. */
const PRIORITY = { steps: 0, detail: 1, action: 2, status: 3, head: 4 } as const;

const GLYPHS: Readonly<Record<ProgressPhase, string>> = {
  active: RUNNING,
  quiet: `${WARNING}◌${RESET}`,
  stalled: `${WARNING}!${RESET}`,
  queued: `${MUTED}○${RESET}`,
  success: DONE,
  failed: FAILED,
  timeout: FAILED,
  timeout_partial: FAILED,
  cancelled: `${MUTED}–${RESET}`,
  interrupted: FAILED,
};

const ACTION_LABELS: Readonly<Record<ProgressAction['kind'], string>> = {
  read: 'read',
  search: 'search',
  edit: 'edit',
  run: 'run',
  tool: 'use',
  think: 'thinking',
  reply: 'replying',
};

function statusLabel({ phase, silenceMs }: ProgressRow): string {
  const silence = fmtSilence(silenceMs / MS_PER_SEC);
  switch (phase) {
    case 'active':
      return silenceMs < JUST_NOW_MS ? 'active' : `${silence} ago`;
    case 'quiet':
      return `quiet ${silence}`;
    case 'stalled':
      return `no activity ${silence}`;
    case 'success':
      return 'done';
    case 'timeout':
      return 'timed out';
    case 'timeout_partial':
      return 'timed out, partial result';
    default:
      return phase;
  }
}

function detailSuffix(separator: string, detail: string): Part['suffix'] {
  if (detail.length === 0) return undefined;
  const text = `${MUTED}${separator}${truncateToWidth(detail, MAX_DETAIL_COLS)}${RESET}`;
  return { text, priority: PRIORITY.detail };
}

function tailParts({ phase, job }: ProgressRow, status: string): Part[] {
  const statusPart: Part = { text: `${MUTED}${status}${RESET}`, priority: PRIORITY.status };
  if (phase === 'failed' || phase === 'timeout' || phase === 'timeout_partial') {
    return [{ ...statusPart, suffix: detailSuffix(': ', job.reason) }];
  }
  if (phase !== 'active' && phase !== 'quiet' && phase !== 'stalled') return [statusPart];
  const parts: Part[] = [];
  if (job.action !== null) {
    parts.push({
      text: `${MINT}${ACTION_LABELS[job.action.kind]}${RESET}`,
      priority: PRIORITY.action,
      suffix: detailSuffix(' ', job.action.target),
    });
  }
  if (phase === 'active' && job.steps > 0) {
    const steps = `${job.steps} ${job.steps === 1 ? 'step' : 'steps'}`;
    parts.push({ text: `${MUTED}${steps}${RESET}`, priority: PRIORITY.steps });
  }
  return [...parts, statusPart];
}

function buildRow(row: ProgressRow, budget: number): string {
  const status = statusLabel(row);
  const glyph = GLYPHS[row.phase];
  const clock = fmtClock(row.elapsedMs / MS_PER_SEC);
  const nameRoom = budget - visibleLen(`${glyph}  ${clock}`);
  const name = truncateToWidth(row.job.name, Math.min(MAX_NAME_COLS, nameRoom));
  // The title is cut before the head can push the status off the row.
  const titleRoom = nameRoom - visibleLen(`${name} ${DOT_SEP}${status}`);
  const title = titleRoom >= MIN_TITLE_COLS ? truncateToWidth(row.job.title, Math.min(MAX_TITLE_COLS, titleRoom)) : '';
  const head = [`${glyph} ${MODEL}${name}${RESET}`, title, `${MUTED}${clock}${RESET}`]
    .filter((text) => text.length > 0)
    .join(' ');
  return fitParts('', DOT_SEP, [{ text: head, priority: PRIORITY.head }, ...tailParts(row, status)], budget);
}

/**
 * One row per visible dispatched agent, at most `maxRows`; empty when there are none. The footer has no spare row for
 * the count of hidden agents, so it ends the last row.
 */
export function buildAgentProgressLines(input: HudRenderInput, budget: number, maxRows: number): string[] {
  const rows = agentProgressRows(input.agentProgress ?? [], input.nowMs);
  const shown = rows.slice(0, Math.min(MAX_ROWS, maxRows));
  const hidden = rows.length - shown.length;
  const overflow = hidden > 0 ? `${DOT_SEP}${formatOverflow(hidden)}` : '';
  return shown.map((row, index) => {
    const suffix = index === shown.length - 1 ? overflow : '';
    return buildRow(row, budget - visibleLen(suffix)) + suffix;
  });
}
