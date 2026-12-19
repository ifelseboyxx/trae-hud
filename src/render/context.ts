import { DEFAULT_TERM_WIDTH } from '../domain/config.ts';
import { clampNum, isFiniteNum } from '../domain/guards.ts';
import type { RolloutActivity, StatuslinePayload } from '../domain/types.ts';

/** Usable columns for one line; one column is kept free so the host never wraps. */
export function lineBudget(termWidth: number): number {
  return Math.max(0, Math.floor(isFiniteNum(termWidth) && termWidth > 0 ? termWidth : DEFAULT_TERM_WIDTH) - 1);
}

/** Share of the auto-compact limit at which the capacity switches to the compaction window. */
const COMPACT_NEAR_RATIO = 0.8;

export interface ContextView {
  /** The host footer's own percentage, so both always agree. */
  readonly pct: number;
  readonly used: number | null;
  readonly size: number | null;
  /** Auto-compact limit, set once usage nears it; the capacity is then shown against it. */
  readonly compactLimit: number | null;
}

/**
 * Context fill as TRAE CLI's footer shows it: `context_display` (measured against the raw window), falling back to
 * the legacy `context_window` fields. The token count comes from the Rollout's latest request.
 */
export function resolveContext(data: StatuslinePayload, activity: RolloutActivity | null): ContextView | null {
  const display = data.context_display;
  const pctRaw = display?.usedPercentage ?? data.context_window?.used_percentage ?? null;
  const sizeRaw = display?.rawContextWindow ?? data.context_window?.context_window_size ?? null;
  const size = isFiniteNum(sizeRaw) && sizeRaw > 0 ? sizeRaw : null;
  if (!isFiniteNum(pctRaw)) return size === null ? null : { pct: 0, used: 0, size, compactLimit: null };
  const pct = clampNum(pctRaw, 0, 100);
  const used = activity?.contextTokens ?? (size === null ? null : (pct / 100) * size);
  const limit = activity?.autoCompactTokens ?? null;
  const nearLimit =
    data.context_usage?.autoCompactLimitReached === true ||
    (limit !== null && used !== null && used >= limit * COMPACT_NEAR_RATIO);
  return { pct, used, size, compactLimit: nearLimit ? limit : null };
}
