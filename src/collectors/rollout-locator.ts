import fs from 'node:fs';
import path from 'node:path';

import { isRecord } from '../domain/guards.ts';
import { readJsonQuiet, writeFileAtomic } from '../platform/atomic-fs.ts';
import { cacheKey } from '../platform/cache-key.ts';

// Session ids are UUIDs; anything else must not reach a path or a filename match.
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YEAR_RE = /^\d{4}$/;
const MONTH_DAY_RE = /^\d{2}$/;
// A resumed session keeps the Rollout of the day it started; this bounds the walk for very old ones.
const MAX_DAY_DIRS = 400;

export interface LocateOptions {
  /** `<Trae CLI Home>/sessions`. */
  readonly sessionsDir: string;
  readonly sessionId: string;
  readonly cacheDir: string | null;
}

function listDesc(dir: string, pattern: RegExp): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => pattern.test(name))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

function findInDay(dayDir: string, suffix: string): string | null {
  try {
    const match = fs.readdirSync(dayDir).find((name) => name.startsWith('rollout-') && name.endsWith(suffix));
    return match === undefined ? null : path.join(dayDir, match);
  } catch {
    return null;
  }
}

/** Walks `YYYY/MM/DD` newest first; the payload names the session but not its Rollout file. */
function walk(sessionsDir: string, sessionId: string): string | null {
  const suffix = `-${sessionId}.jsonl`;
  let visited = 0;
  for (const year of listDesc(sessionsDir, YEAR_RE)) {
    for (const month of listDesc(path.join(sessionsDir, year), MONTH_DAY_RE)) {
      for (const day of listDesc(path.join(sessionsDir, year, month), MONTH_DAY_RE)) {
        const found = findInDay(path.join(sessionsDir, year, month, day), suffix);
        if (found !== null) return found;
        visited += 1;
        if (visited >= MAX_DAY_DIRS) return null;
      }
    }
  }
  return null;
}

function locateCacheFile(cacheDir: string, sessionsDir: string, sessionId: string): string {
  return path.join(cacheDir, `locate-${cacheKey(`${sessionsDir}\0${sessionId}`)}.json`);
}

/** The Rollout path for a session id, remembered in Hud Home so the directory walk runs once per session. */
export function locateRollout(options: LocateOptions): string | null {
  const { sessionsDir, sessionId, cacheDir } = options;
  if (!SESSION_ID_RE.test(sessionId)) return null;
  const cacheFile = cacheDir === null ? null : locateCacheFile(cacheDir, sessionsDir, sessionId);
  const cached = cacheFile === null ? undefined : readJsonQuiet(cacheFile);
  if (isRecord(cached) && typeof cached.path === 'string' && fs.existsSync(cached.path)) return cached.path;
  const found = walk(sessionsDir, sessionId);
  if (found !== null && cacheFile !== null) {
    try {
      writeFileAtomic(cacheFile, JSON.stringify({ path: found }));
    } catch {
      // Best-effort; the next tick walks again.
    }
  }
  return found;
}
