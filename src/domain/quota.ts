import { clampNum, isFiniteNum } from './guards.ts';
import type { CreditsInfo } from './types.ts';

const FULL_QUOTA_PCT_THRESHOLD = 99.995;

export interface PlanDisplay {
  readonly remainingPct: number;
  /** Seconds until the plan period ends; `null` when unknown, `0` once it has ended. */
  readonly remainingSec: number | null;
}

/** The personal plan's remaining share, or `null` when no plan is active or its usage is unknown. */
export function resolvePlan(credits: CreditsInfo | null, nowSec: number): PlanDisplay | null {
  const pct = credits?.planRemainingPct ?? null;
  if (pct === null || !isFiniteNum(pct)) return null;
  const endsAt = credits?.planEndsAtSec ?? null;
  return {
    remainingPct: clampNum(pct, 0, 100),
    remainingSec: endsAt === null ? null : Math.max(0, Math.floor(endsAt - nowSec)),
  };
}

/**
 * Credits the current session has spent, estimated as the balance drop since the session's first observation.
 * Spend by other sessions or the IDE in the same period lands here too, so callers mark it as an estimate.
 */
export function estimateSessionSpend(credits: CreditsInfo | null): number | null {
  const start = credits?.sessionStartBalance ?? null;
  const now = credits?.balance ?? null;
  if (start === null || now === null || credits?.unlimited === true) return null;
  return Math.max(0, start - now);
}

export function formatRemainingPct(pct: number): { readonly text: string; readonly isFull: boolean } {
  const clamped = isFiniteNum(pct) ? clampNum(pct, 0, 100) : 0;
  if (clamped >= FULL_QUOTA_PCT_THRESHOLD) return { text: '100%', isFull: true };
  if (clamped >= 99) return { text: '99%', isFull: false };
  if (clamped > 0 && clamped < 1) return { text: '<1%', isFull: false };
  return { text: `${Math.round(clamped)}%`, isFull: false };
}
