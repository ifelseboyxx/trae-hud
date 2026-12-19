import path from 'node:path';

import { NARROW_WIDTH } from '../domain/config.ts';
import { fmtCredits, fmtDuration, fmtLatencyMs, fmtPct, MS_PER_SEC } from '../domain/format.ts';
import { nonEmptyStr } from '../domain/guards.ts';
import { type EffortTier, resolveModelIdentity } from '../domain/model.ts';
import { estimateSessionSpend, formatRemainingPct, resolvePlan } from '../domain/quota.ts';
import { sanitizeTerminalLabel } from '../domain/text.ts';
import type { GitStatusInfo, HudRenderInput, RolloutActivity, StatuslinePayload } from '../domain/types.ts';
import {
  BOLD,
  BRAND,
  BRANCH,
  colorForRemainingPct,
  colorForUsedPct,
  DANGER,
  DOT_SEP,
  MINT,
  MODEL,
  MUTED,
  PATH,
  RESET,
  SEP,
  WARNING,
} from './ansi.ts';
import { lineBudget, resolveContext } from './context.ts';
import { fitParts, type Part } from './pack-line.ts';

const FAST_TPS = 80;
const SLOW_TPS = 30;
const TTFT_GOOD_MS = 3_000;
const TTFT_WARN_MS = 8_000;
const TTFT_BAD_MS = 15_000;
/** Higher survives longer when the identity row has to drop segments to fit. */
const PRIORITY = {
  model: 100,
  git: 80,
  contextTail: 70,
  planTail: 60,
  duration: 50,
  badges: 40,
  cost: 30,
  perf: 20,
} as const;

const TIER_GLYPH: Readonly<Record<EffortTier, string>> = {
  minimal: '◔',
  low: '◔',
  medium: '◑',
  high: '◕',
  xhigh: '✦',
  max: '✦',
  ultra: '✦',
};

// Effort is a setting, not a health signal, so tiers step through brand tints instead of warning colors.
function tierStyle(tier: EffortTier): string {
  if (tier === 'xhigh' || tier === 'max' || tier === 'ultra') return `${BOLD}${MINT}`;
  if (tier === 'high') return MINT;
  if (tier === 'medium') return '';
  return MUTED;
}

function formatModelSegment(data: StatuslinePayload): string {
  const { name, effort } = resolveModelIdentity(data);
  if (name.length === 0) return '';
  const nameToken = `${MODEL}${BOLD}${name}${RESET}`;
  if (effort === null) return `${BRAND}[${nameToken}${BRAND}]${RESET}`;
  const style = tierStyle(effort);
  return `${BRAND}[${nameToken} ${style}${TIER_GLYPH[effort]} ${effort}${RESET}${BRAND}]${RESET}`;
}

function formatGitInnerSuffix(info: GitStatusInfo, isNarrow: boolean): string {
  const parts: string[] = [];
  if (info.conflicted > 0) parts.push(`${DANGER}=${info.conflicted}`);
  if (!isNarrow) {
    const ab: string[] = [];
    if (info.ahead > 0) ab.push(`${MINT}↑${info.ahead}`);
    if (info.behind > 0) ab.push(`${MINT}↓${info.behind}`);
    if (ab.length > 0) parts.push(ab.join(''));
  }
  if (parts.length > 0) return ` ${parts.join(' ')}${RESET}`;
  return info.changedFiles === 0 && info.dirty ? `${MINT}*` : '';
}

function formatGitSegment(data: StatuslinePayload, info: GitStatusInfo | null, termWidth: number): string {
  const dir = nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd) ?? '';
  const dirName = dir.length > 0 ? sanitizeTerminalLabel(path.basename(dir.replace(/[\\/]+$/, ''))) : '';
  const items: string[] = [];
  if (dirName.length > 0) items.push(`${PATH}${BOLD}${dirName}${RESET}`);
  const branch = info !== null ? sanitizeTerminalLabel(info.branch) : '';
  if (info !== null && branch.length > 0) {
    const isNarrow = termWidth < NARROW_WIDTH;
    items.push(`${MUTED}git:(${BRANCH}${branch}${formatGitInnerSuffix(info, isNarrow)}${MUTED})${RESET}`);
    if (info.changedFiles > 0) items.push(`${info.changedFiles}${MUTED}f${RESET}`);
    if (!isNarrow) {
      // Deletions are not a danger, so they stay neutral; red is reserved for failures.
      if (info.diffAdded > 0) items.push(`${BRAND}+${info.diffAdded}${RESET}`);
      if (info.diffDeleted > 0) items.push(`${MUTED}-${info.diffDeleted}${RESET}`);
    }
  }
  return items.join(' ');
}

// TRAE CLI's own mode row names every mode; only the one that drops all approvals is worth repeating here.
const BYPASS_MODES: ReadonlySet<string> = new Set(['bypass_permissions', 'bypassPermissions']);

function formatBadges(input: HudRenderInput): string[] {
  const { data, activity } = input;
  const badges: string[] = [];
  if (BYPASS_MODES.has(data.permission_mode ?? '')) badges.push(`${BOLD}${WARNING}⏵⏵ YOLO${RESET}`);
  const agents = activity?.agents ?? [];
  if (agents.length > 0) {
    const running = agents.filter((a) => a.status === 'running').length;
    badges.push(`${MUTED}Agents ${running > 0 ? MINT : MUTED}${running}${MUTED}/${agents.length}${RESET}`);
  }
  if ((activity?.compactions ?? 0) > 0) badges.push(`${MUTED}[cmp:${activity?.compactions ?? 0}]${RESET}`);
  return badges;
}

/** The session's spend, estimated from the account balance; `~` marks it as an estimate. */
function formatCreditsSegment(input: HudRenderInput): string {
  const spend = estimateSessionSpend(input.credits);
  return spend === null ? '' : `${MUTED}Credits ${MINT}~${fmtCredits(spend)}${RESET}`;
}

function ttftColor(ms: number): string {
  if (ms <= TTFT_GOOD_MS) return MINT;
  if (ms <= TTFT_WARN_MS) return '';
  return ms <= TTFT_BAD_MS ? WARNING : DANGER;
}

function formatPerf(activity: RolloutActivity | null): string {
  const segs: string[] = [];
  const tps = activity?.decodeTokensPerSec ?? null;
  if (tps !== null) {
    const color = tps >= FAST_TPS ? MINT : tps < SLOW_TPS ? WARNING : '';
    segs.push(`${color}${tps.toFixed(1)}${RESET} ${MUTED}token/s${RESET}`);
  }
  const ttft = activity?.ttftMs ?? null;
  if (ttft !== null) segs.push(`${MUTED}TTFT${RESET} ${ttftColor(ttft)}${fmtLatencyMs(ttft)}${RESET}`);
  return segs.join(DOT_SEP);
}

/** `zen` folds context and the plan into the identity row when the usage row is off. */
function foldedUsageTails(input: HudRenderInput): Part[] {
  const { data, config, activity } = input;
  const tails: Part[] = [];
  const ctx = config.segments.context ? resolveContext(data, activity) : null;
  if (ctx !== null) {
    tails.push({
      text: `${BRAND}Ctx ${colorForUsedPct(ctx.pct)}${BOLD}${fmtPct(ctx.pct)}${RESET}`,
      priority: PRIORITY.contextTail,
    });
  }
  const plan = config.segments.quota ? resolvePlan(input.credits, input.nowMs / MS_PER_SEC) : null;
  if (plan !== null) {
    const pct = formatRemainingPct(plan.remainingPct).text;
    tails.push({
      text: `${BRAND}Plan ${colorForRemainingPct(plan.remainingPct)}${pct}${RESET}`,
      priority: PRIORITY.planTail,
    });
  }
  return tails;
}

export function buildIdentityLine(input: HudRenderInput): string {
  const { data, config, activity } = input;
  const seg = config.segments;
  const parts: Part[] = [];
  if (seg.model) parts.push({ text: formatModelSegment(data), priority: PRIORITY.model });
  if (seg.git) parts.push({ text: formatGitSegment(data, input.git, input.termWidth), priority: PRIORITY.git });
  if (!config.lines.includes('usage')) parts.push(...foldedUsageTails(input));
  const startedAtMs = activity?.startedAtMs ?? null;
  if (seg.duration && startedAtMs !== null && input.nowMs > startedAtMs) {
    parts.push({
      text: `${MUTED}◷${RESET} ${fmtDuration((input.nowMs - startedAtMs) / MS_PER_SEC)}`,
      priority: PRIORITY.duration,
    });
  }
  if (seg.badges) parts.push(...formatBadges(input).map((text) => ({ text, priority: PRIORITY.badges })));
  if (seg.cost) parts.push({ text: formatCreditsSegment(input), priority: PRIORITY.cost });
  if (seg.perf) parts.push({ text: formatPerf(activity), priority: PRIORITY.perf });
  return fitParts('', SEP, parts, lineBudget(input.termWidth));
}
