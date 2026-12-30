import type { HudConfig } from '../domain/config.ts';
import { nonEmptyStr } from '../domain/guards.ts';
import type { CreditsInfo, HudRenderInput, RolloutActivity, StatuslinePayload } from '../domain/types.ts';
import { traeCliHome, traeSessionsDir, usableCacheDir } from '../platform/paths.ts';
import { collectAgentProgress } from './agent-progress.ts';
import { readHudConfig } from './config-store.ts';
import { readCredits } from './credits.ts';
import { collectGit } from './git.ts';
import { locateRollout } from './rollout-locator.ts';
import { collectRollout } from './rollout.ts';

export interface CollectOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly nowMs: number;
  readonly termWidth: number;
  readonly config?: HudConfig;
}

export interface CollectResult {
  readonly input: HudRenderInput;
  /** The credits cache is stale and polling is on; the entry point decides whether to start a refresh. */
  readonly creditsRefreshDue: boolean;
}

function collectCredits(
  config: HudConfig,
  cacheDir: string | null,
  options: CollectOptions,
  sessionId: string | null,
): { info: CreditsInfo | null; due: boolean } {
  if (cacheDir === null || (!config.segments.cost && !config.segments.quota)) return { info: null, due: false };
  const read = readCredits({
    cacheDir,
    env: options.env,
    sessionId,
    nowMs: options.nowMs,
    ttlSec: config.creditsTtlSec,
  });
  return { info: read.info, due: config.creditsPolling && read.refreshDue };
}

function sessionThreads(sessionId: string | null, activity: RolloutActivity | null): ReadonlySet<string> {
  if (sessionId === null) return new Set();
  return new Set([sessionId, ...(activity?.agents ?? []).flatMap(({ threadId }) => threadId ?? [])]);
}

/** Runs the read-only collectors for one statusline tick. */
export function collectRenderInput(data: StatuslinePayload, options: CollectOptions): CollectResult {
  const { env, nowMs } = options;
  const config = options.config ?? readHudConfig(env);
  const cacheDir = usableCacheDir(env);
  const sessionId = nonEmptyStr(data.session_id) ?? null;
  const rolloutPath =
    sessionId === null ? null : locateRollout({ sessionsDir: traeSessionsDir(env), sessionId, cacheDir });
  const activity =
    rolloutPath === null ? null : collectRollout({ rolloutPath, trustedRoot: traeCliHome(env), cacheDir, nowMs });
  const cwd = nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd);
  const agentProgress = collectAgentProgress(cwd === undefined ? [] : [cwd], sessionThreads(sessionId, activity), env);
  const git = config.segments.git && cwd !== undefined ? collectGit(cwd, cacheDir, nowMs) : null;
  const credits = collectCredits(config, cacheDir, options, sessionId);
  return {
    input: { data, config, activity, git, credits: credits.info, agentProgress, termWidth: options.termWidth, nowMs },
    creditsRefreshDue: credits.due,
  };
}
