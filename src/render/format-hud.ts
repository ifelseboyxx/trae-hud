import { type LineId, MAX_LINES } from '../domain/config.ts';
import { errorMessage, isFiniteNum } from '../domain/guards.ts';
import { sanitizeTerminalLabel, truncateText } from '../domain/text.ts';
import type { ColorDepth, HudRenderInput } from '../domain/types.ts';
import {
  buildActivitySummaryLine,
  buildAgentsLine,
  buildMcpsLine,
  buildSkillsLine,
  buildTodosLine,
  buildToolsLine,
} from './activity.ts';
import { buildAgentProgressLines } from './agent-progress.ts';
import { applyColorDepth } from './ansi.ts';
import { lineBudget } from './context.ts';
import { buildIdentityLine } from './identity.ts';
import { buildUsageLine } from './usage.ts';

const MAX_ERROR_LINE_LEN = 120;
/** Leading rows that dispatched agents never push out while the footer has room for both. */
const KEPT_LINES = 2;

type LineRenderer = (input: HudRenderInput, budget: number) => string;

const LINE_RENDERERS: Readonly<Record<LineId, LineRenderer>> = {
  identity: (input) => buildIdentityLine(input),
  usage: (input) => buildUsageLine(input),
  activity: (input, budget) => buildActivitySummaryLine(input, budget),
  tools: (input, budget) => buildToolsLine(input.activity, budget),
  skills: (input, budget) => buildSkillsLine(input.activity, budget),
  mcps: (input, budget) => buildMcpsLine(input.activity, budget),
  agents: (input, budget) => buildAgentsLine(input, budget),
  todos: (input, budget) => buildTodosLine(input.activity, budget),
};

export interface FormatOptions {
  readonly colorDepth: ColorDepth;
}

/** Rows the host will show: the payload's `terminal.lines` when it reports one, else the config's own cap. */
function rowLimit(input: HudRenderInput): number {
  const rows = input.data.terminal?.lines;
  return isFiniteNum(rows) && Number.isInteger(rows) && rows > 0 ? Math.min(rows, MAX_LINES) : MAX_LINES;
}

/**
 * Renders the configured line modules in order; empty lines collapse. Dispatched agents take the last rows, in place
 * of the trailing line modules when the footer is full. Pure.
 */
export function formatHud(input: HudRenderInput, options: FormatOptions = { colorDepth: 'truecolor' }): string[] {
  const budget = lineBudget(input.termWidth);
  const limit = rowLimit(input);
  const lines: string[] = [];
  for (const id of input.config.lines) {
    if (lines.length >= limit) break;
    const line = LINE_RENDERERS[id](input, budget);
    if (line.length > 0) lines.push(line);
  }
  const agentRoom = Math.max(1, limit - Math.min(lines.length, KEPT_LINES));
  const agentLines = buildAgentProgressLines(input, budget, agentRoom);
  const shown = [...lines.slice(0, limit - agentLines.length), ...agentLines];
  return shown.map((line) => applyColorDepth(line, options.colorDepth));
}

/** One-row hint for a failed render. Error messages can quote paths and Rollout text, so it is sanitized too. */
export function formatErrorLine(error: unknown): string {
  return truncateText(sanitizeTerminalLabel(`trae-hud: ${errorMessage(error)}`), MAX_ERROR_LINE_LEN);
}
