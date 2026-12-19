import { parseRateLimits, releaseCreditsRefresh, storeCreditsSnapshot } from '../collectors/credits.ts';
import { withAppServer } from '../platform/trae-app-server.ts';

/** One `account/rateLimits/read` round trip, including TRAE CLI's start-up (about 0.8 s when measured). */
const REFRESH_TIMEOUT_MS = 15_000;

export interface CreditsRefreshOptions {
  readonly cacheDir: string;
  readonly env: NodeJS.ProcessEnv;
  readonly command: readonly [string, ...string[]];
  readonly nowMs: () => number;
}

/**
 * Asks TRAE CLI's app server for the account's credits and stores the snapshot in Hud Home. The lock taken by the
 * statusline tick is released only once a snapshot is stored: a logged-out, offline or credit-less account would
 * otherwise start an app server on every tick, while a fresh snapshot keeps ticks from claiming the lock anyway.
 */
export async function refreshCredits(options: CreditsRefreshOptions): Promise<boolean> {
  const result = await withAppServer(
    { command: options.command, env: options.env, timeoutMs: REFRESH_TIMEOUT_MS },
    (call) => call('account/rateLimits/read'),
  );
  const snapshot = parseRateLimits(result, options.nowMs());
  if (snapshot === null) return false;
  storeCreditsSnapshot(options.cacheDir, options.env, snapshot);
  releaseCreditsRefresh(options.cacheDir, options.env);
  return true;
}
