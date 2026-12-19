import fs from 'node:fs';

import { isFiniteNum, isRecord } from '../domain/guards.ts';
import { readJsonQuiet } from './atomic-fs.ts';

/**
 * Takes a Hud Home lock file unless a holder younger than `staleMs` has it. A stale, corrupt or missing lock is
 * free; the exclusive create still lets only one of several racing callers win. A lock that cannot be cleared counts
 * as held, so the statusline tick that asks never fails on it.
 */
export function claimLock(file: string, nowMs: number, staleMs: number): boolean {
  const held = readJsonQuiet(file);
  if (isRecord(held) && isFiniteNum(held.atMs) && nowMs - held.atMs < staleMs) return false;
  try {
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, JSON.stringify({ atMs: nowMs }), { flag: 'wx', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

export function releaseLock(file: string): void {
  fs.rmSync(file, { force: true });
}
