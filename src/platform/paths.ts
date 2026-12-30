import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { requireDirectoryIfPresent } from './atomic-fs.ts';

type Env = Readonly<Record<string, string | undefined>>;

function expandHome(dir: string): string {
  if (dir === '~') return os.homedir();
  return dir.startsWith('~/') ? path.join(os.homedir(), dir.slice(2)) : dir;
}

/** Trae Home (`TRAE_HOME` or `~/.trae`): TRAE CLI's shared root. The HUD only reads it; `wire` edits go through TRAE CLI. */
export function traeHome(env: Env = process.env): string {
  const fromEnv = env.TRAE_HOME?.trim();
  return fromEnv ? path.resolve(expandHome(fromEnv)) : path.join(os.homedir(), '.trae');
}

/** Trae CLI Home (`TRAECLI_HOME` or `<Trae Home>/cli`): sessions, hooks and runtime state. */
export function traeCliHome(env: Env = process.env): string {
  const fromEnv = env.TRAECLI_HOME?.trim();
  return fromEnv ? path.resolve(expandHome(fromEnv)) : path.join(traeHome(env), 'cli');
}

export function traeSessionsDir(env: Env = process.env): string {
  return path.join(traeCliHome(env), 'sessions');
}

export function traeConfigPath(env: Env = process.env): string {
  return path.join(traeHome(env), 'traecli.toml');
}

/** Name of both Hud Home directories, one level below their XDG base. */
export const HUD_DIR_NAME = 'trae-hud';

// The XDG spec declares relative base paths invalid; honoring one would scatter Hud Home across project cwds.
function xdgBase(value: string | undefined, fallback: string): string {
  const dir = value?.trim();
  return dir !== undefined && path.isAbsolute(dir) ? dir : fallback;
}

/** Parent of the Hud Home config dir: `XDG_CONFIG_HOME`, else `~/.config`. */
export function hudConfigRoot(env: Env = process.env): string {
  return xdgBase(env.XDG_CONFIG_HOME, path.join(os.homedir(), '.config'));
}

/** Hud Home config dir, kept outside Trae Home. */
function hudConfigDir(env: Env = process.env): string {
  return path.join(hudConfigRoot(env), HUD_DIR_NAME);
}

export function hudConfigPath(env: Env = process.env): string {
  return path.join(hudConfigDir(env), 'config.json');
}

/** Parent of the Hud Home cache dir: `XDG_CACHE_HOME`, else `~/.cache`. */
export function hudCacheRoot(env: Env = process.env): string {
  return xdgBase(env.XDG_CACHE_HOME, path.join(os.homedir(), '.cache'));
}

export function hudCacheDir(env: Env = process.env): string {
  return path.join(hudCacheRoot(env), HUD_DIR_NAME);
}

/** Where dispatchers of other agents publish Agent Progress files; the HUD only reads it. */
export function agentProgressDir(env: Env = process.env): string {
  const explicit = env.AGENT_PROGRESS_DIR?.trim();
  if (explicit) return path.resolve(expandHome(explicit));
  return path.join(expandHome(env.XDG_STATE_HOME?.trim() || '~/.local/state'), 'agent-progress');
}

/** True when `target` resolves inside `root` (both already absolute). */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** Case-folds on case-insensitive default filesystems (macOS, Windows) so prefix checks cannot be bypassed. */
export function toComparePath(p: string): string {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? path.resolve(p).toLowerCase()
    : path.resolve(p);
}

export function isSameOrDescendantPath(ancestorPath: string, candidatePath: string): boolean {
  return ancestorPath === candidatePath || isInside(ancestorPath, candidatePath);
}

/** Resolves symlinks in the longest existing prefix, so a path that does not exist yet still compares by its real location. */
export function resolveDirectory(dir: string): string {
  let parent = path.resolve(dir);
  while (!fs.lstatSync(parent, { throwIfNoEntry: false }) && path.dirname(parent) !== parent) {
    parent = path.dirname(parent);
  }
  return path.resolve(fs.realpathSync(parent), path.relative(parent, dir));
}

export function requireHudDirectory(dir: string, env: Env): void {
  requireDirectoryIfPresent(dir);
  const hud = toComparePath(resolveDirectory(dir));
  for (const hostDir of [traeHome(env), traeCliHome(env)]) {
    const host = toComparePath(resolveDirectory(hostDir));
    if (isSameOrDescendantPath(host, hud) || isSameOrDescendantPath(hud, host)) {
      throw new Error(`Hud Home overlaps a TRAE CLI directory: ${dir}`);
    }
  }
}

export function usableCacheDir(env: Env): string | null {
  const dir = hudCacheDir(env);
  try {
    requireHudDirectory(dir, env);
    return dir;
  } catch {
    return null;
  }
}
