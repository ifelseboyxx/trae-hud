import fs from 'node:fs';
import path from 'node:path';

import { parseAgentProgress } from '../domain/agent-progress.ts';
import { getErrCode } from '../domain/guards.ts';
import type { ProgressFile, ProgressRun } from '../domain/types.ts';
import { readRegularFileBounded, realpathStrictSync } from '../platform/atomic-fs.ts';
import { agentProgressDir, isSameOrDescendantPath, toComparePath } from '../platform/paths.ts';

// Above a busy day of dispatches: files of other projects count too, and must not push this project's out.
const MAX_FILES = 256;
const MAX_FILE_BYTES = 128 * 1024;
const HOST_CALLER = 'traecli';
const FILE_NAME_RE = /^(\d+)-\d+\.json$/;

/** Names start with the dispatch time in ms, so the newest files are found without a stat per entry. */
function newestFiles(dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .flatMap((name) => {
      const startedAt = FILE_NAME_RE.exec(name)?.[1];
      return startedAt === undefined ? [] : [{ name, startedAt: Number(startedAt) }];
    })
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, MAX_FILES)
    .map(({ name }) => path.join(dir, name));
}

/** Symlinks resolved, because the writer and the host may spell one directory differently. */
function canonicalDir(dir: string): string {
  return toComparePath(realpathStrictSync(dir) ?? dir);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Any other failure (EPERM) means the process exists but belongs to someone else.
    return getErrCode(error) !== 'ESRCH';
  }
}

/** Several clients and windows can share one project. A run that does not say who dispatched it stays visible. */
function isOwnRun(run: ProgressFile, threadIds: ReadonlySet<string>): boolean {
  if (run.caller !== '' && run.caller !== HOST_CALLER) return false;
  return threadIds.size === 0 || run.sessionId === undefined || threadIds.has(run.sessionId);
}

/**
 * Agent Progress runs this session dispatched in its project: same directory, or one contains the other. `threadIds`
 * holds the session's thread and its subagents' threads, and is empty when the session is unknown.
 */
export function collectAgentProgress(
  sessionDirs: readonly string[],
  threadIds: ReadonlySet<string>,
  env: NodeJS.ProcessEnv,
): ProgressRun[] {
  const files = newestFiles(agentProgressDir(env));
  if (files.length === 0) return [];
  const projectDirs = [...new Set(sessionDirs)].filter((dir) => path.isAbsolute(dir)).map(canonicalDir);
  return files.flatMap((file) => {
    const text = readRegularFileBounded(file, MAX_FILE_BYTES)?.toString('utf8');
    const progress = text === undefined ? null : parseAgentProgress(text);
    if (progress === null || !isOwnRun(progress, threadIds) || !path.isAbsolute(progress.cwd)) return [];
    const runDir = canonicalDir(progress.cwd);
    const isSameProject = projectDirs.some(
      (dir) => isSameOrDescendantPath(dir, runDir) || isSameOrDescendantPath(runDir, dir),
    );
    if (!isSameProject) return [];
    return [{ ...progress, isDispatcherAlive: progress.closedAtMs === null && isProcessAlive(progress.pid) }];
  });
}
