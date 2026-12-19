import path from 'node:path';

import { asRecord, clampNum, isFiniteNum, isNullableNum, isRecord } from '../domain/guards.ts';
import type { CreditsInfo } from '../domain/types.ts';
import { readJsonQuiet, writeFileAtomic } from '../platform/atomic-fs.ts';
import { cacheKey } from '../platform/cache-key.ts';
import { toComparePath, traeHome } from '../platform/paths.ts';
import { claimLock, releaseLock } from '../platform/refresh-lock.ts';

/** A refresh that has not finished by then crashed or hung; the next tick may start another. */
const REFRESH_LOCK_STALE_MS = 30_000;
/** If no fresh balance arrives this long after a session first shows up, the older one becomes its baseline. */
const BASELINE_WAIT_MS = 60_000;

type Env = NodeJS.ProcessEnv;

/** What `account/rateLimits/read` tells about credits, already validated. */
export interface CreditsSnapshot {
  readonly balance: number | null;
  readonly unlimited: boolean;
  readonly planRemainingPct: number | null;
  readonly planEndsAtSec: number | null;
  readonly fetchedAtMs: number;
}

interface SessionBaseline {
  readonly firstSeenMs: number;
  readonly startBalance: number | null;
}

function parseDecimal(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim().length > 0 ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

function planFrom(result: Record<string, unknown>): { pct: number | null; endsAt: number | null } {
  const personal = asRecord(result.personalPlan);
  if (personal?.type === 'active') {
    const pct = isFiniteNum(personal.remainingPercent) ? clampNum(personal.remainingPercent, 0, 100) : null;
    return { pct, endsAt: isFiniteNum(personal.endsAt) ? personal.endsAt : null };
  }
  // Enterprise accounts report an Agent Plan quota instead of a personal subscription.
  const period = asRecord(asRecord(result.agentPlan)?.currentPeriod);
  if (period !== undefined && isFiniteNum(period.quota) && period.quota > 0 && isFiniteNum(period.used)) {
    const pct = clampNum(((period.quota - period.used) / period.quota) * 100, 0, 100);
    return { pct, endsAt: isFiniteNum(period.resetsAt) ? period.resetsAt : null };
  }
  return { pct: null, endsAt: null };
}

/** Validates an `account/rateLimits/read` result; `null` when it says nothing about credits or a plan. */
export function parseRateLimits(result: unknown, fetchedAtMs: number): CreditsSnapshot | null {
  const r = asRecord(result);
  if (r === undefined) return null;
  const credits = asRecord(asRecord(r.rateLimits)?.credits);
  const balance = credits?.hasCredits === true ? parseDecimal(credits.balance) : null;
  const unlimited = credits?.unlimited === true;
  const plan = planFrom(r);
  if (balance === null && !unlimited && plan.pct === null) return null;
  return { balance, unlimited, planRemainingPct: plan.pct, planEndsAtSec: plan.endsAt, fetchedAtMs };
}

function homeKey(env: Env, suffix: string): string {
  return cacheKey(`${toComparePath(traeHome(env))}\0${suffix}`);
}

function snapshotFile(cacheDir: string, env: Env): string {
  return path.join(cacheDir, `credits-${homeKey(env, 'snapshot')}.json`);
}

function lockFile(cacheDir: string, env: Env): string {
  return path.join(cacheDir, `credits-${homeKey(env, 'lock')}.json`);
}

function sessionFile(cacheDir: string, env: Env, sessionId: string): string {
  return path.join(cacheDir, `credits-${homeKey(env, `session:${sessionId}`)}.json`);
}

function readSnapshot(file: string): CreditsSnapshot | null {
  const raw = readJsonQuiet(file);
  if (
    !isRecord(raw) ||
    !isNullableNum(raw.balance) ||
    typeof raw.unlimited !== 'boolean' ||
    !isNullableNum(raw.planRemainingPct) ||
    !isNullableNum(raw.planEndsAtSec) ||
    !isFiniteNum(raw.fetchedAtMs)
  ) {
    return null;
  }
  return {
    balance: raw.balance,
    unlimited: raw.unlimited,
    planRemainingPct: raw.planRemainingPct,
    planEndsAtSec: raw.planEndsAtSec,
    fetchedAtMs: raw.fetchedAtMs,
  };
}

function readBaseline(file: string): SessionBaseline | null {
  const raw = readJsonQuiet(file);
  return isRecord(raw) && isFiniteNum(raw.firstSeenMs) && isNullableNum(raw.startBalance)
    ? { firstSeenMs: raw.firstSeenMs, startBalance: raw.startBalance }
    : null;
}

function writeQuiet(file: string, value: unknown): void {
  try {
    writeFileAtomic(file, JSON.stringify(value));
  } catch {
    // Best-effort cache; the next tick retries.
  }
}

/**
 * The session's starting balance. A session's first frame arrives when TRAE CLI starts, before any spend, so the
 * first balance fetched after that moment is the baseline; the refresh it triggers usually lands within a second.
 */
function resolveBaseline(file: string, snap: CreditsSnapshot | null, nowMs: number): SessionBaseline {
  const known = readBaseline(file);
  if (known !== null && known.startBalance !== null) return known;
  const firstSeenMs = known?.firstSeenMs ?? nowMs;
  const fresh = snap !== null && snap.fetchedAtMs >= firstSeenMs;
  const waitedOut = snap !== null && nowMs - firstSeenMs >= BASELINE_WAIT_MS;
  const next: SessionBaseline = {
    firstSeenMs,
    startBalance: (fresh || waitedOut) && snap !== null ? snap.balance : null,
  };
  if (known === null || next.startBalance !== null) writeQuiet(file, next);
  return next;
}

export interface CreditsRead {
  readonly info: CreditsInfo | null;
  /** The snapshot is missing or older than the TTL, or a new session has no snapshot fetched since it began. */
  readonly refreshDue: boolean;
}

export interface CreditsReadOptions {
  readonly cacheDir: string;
  readonly env: Env;
  readonly sessionId: string | null;
  readonly nowMs: number;
  readonly ttlSec: number;
}

export function readCredits(options: CreditsReadOptions): CreditsRead {
  const { cacheDir, env, sessionId, nowMs } = options;
  const snap = readSnapshot(snapshotFile(cacheDir, env));
  const baseline = sessionId === null ? null : resolveBaseline(sessionFile(cacheDir, env, sessionId), snap, nowMs);
  const expired = snap === null || nowMs - snap.fetchedAtMs >= options.ttlSec * 1000;
  // An account without a numeric balance never yields a baseline, so only a snapshot older than the session waits.
  const awaitingBaseline =
    baseline !== null && baseline.startBalance === null && snap !== null && snap.fetchedAtMs < baseline.firstSeenMs;
  const refreshDue = expired || awaitingBaseline;
  if (snap === null) return { info: null, refreshDue };
  return {
    info: {
      balance: snap.balance,
      unlimited: snap.unlimited,
      planRemainingPct: snap.planRemainingPct,
      planEndsAtSec: snap.planEndsAtSec,
      sessionStartBalance: baseline?.startBalance ?? null,
      fetchedAtMs: snap.fetchedAtMs,
    },
    refreshDue,
  };
}

/**
 * Takes the refresh lock so overlapping ticks start one app server at most. Only a stored snapshot frees it, so a
 * failed refresh also holds off retries until the lock goes stale.
 */
export function claimCreditsRefresh(cacheDir: string, env: Env, nowMs: number): boolean {
  return claimLock(lockFile(cacheDir, env), nowMs, REFRESH_LOCK_STALE_MS);
}

export function releaseCreditsRefresh(cacheDir: string, env: Env): void {
  releaseLock(lockFile(cacheDir, env));
}

export function storeCreditsSnapshot(cacheDir: string, env: Env, snapshot: CreditsSnapshot): void {
  writeFileAtomic(snapshotFile(cacheDir, env), JSON.stringify(snapshot));
}
