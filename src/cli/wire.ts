import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { asRecord, getErrCode, isRecord, nonEmptyStr } from '../domain/guards.ts';
import { sanitizeTerminalLabel } from '../domain/text.ts';
import {
  ensureHudDirectory,
  readJsonStrict,
  requireDirectoryIfPresent,
  writeFileAtomic,
} from '../platform/atomic-fs.ts';
import { cacheKey } from '../platform/cache-key.ts';
import { resolveDirectory, toComparePath } from '../platform/paths.ts';
import { type AppServerCall, TRAECLI_COMMAND, withAppServer } from '../platform/trae-app-server.ts';

/** Seconds between refreshes while nothing else changes, so durations and running tools keep moving. */
const REFRESH_INTERVAL_SEC = 1;
const CONFIG_TIMEOUT_MS = 20_000;

export interface WireTarget {
  /** Trae Home's `traecli.toml`; keys the backup record. TRAE CLI itself reads and writes the file. */
  readonly configPath: string;
  readonly backupPath: string;
  readonly nodePath: string;
  readonly entryPath: string;
  /** Picks the quoting of the command string for the platform's command parser. */
  readonly platform: NodeJS.Platform;
  /** Command that starts TRAE CLI, which serves the config API. */
  readonly traecli: readonly [string, ...string[]];
  readonly env: NodeJS.ProcessEnv;
}

export type WireOutcome = 'wired' | 'updated' | 'unchanged';
export type UnwireOutcome = 'restored' | 'removed' | 'not-owned' | 'not-wired' | 'restore-pending';

function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// Windows paths cannot contain double quotes, so they need no escaping.
function cmdQuote(value: string): string {
  return `"${value}"`;
}

export function buildStatusLineCommand(nodePath: string, entryPath: string, platform: NodeJS.Platform): string {
  const quote = platform === 'win32' ? cmdQuote : posixQuote;
  return `${quote(nodePath)} ${quote(entryPath)}`;
}

interface Installation {
  readonly command: string;
  readonly entryPath: string;
}

interface WiringRecord {
  readonly configPath: string;
  readonly installed: Installation;
  readonly prior: Installation | null;
  /** The whole `[tui.statusline]` table found before the first `wire`. */
  readonly previous: { readonly statusline: Record<string, unknown> } | null;
}

/** The user layer's `[tui.statusline]` table and the file version `config/batchWrite` must match. */
interface UserStatusline {
  readonly file: string;
  readonly version: string | null;
  readonly statusline: Record<string, unknown> | undefined;
}

export function makeWireTarget(
  configPath: string,
  hudConfigDir: string,
  entryPath: string,
  env: NodeJS.ProcessEnv,
): WireTarget {
  const key = cacheKey(toComparePath(resolveDirectory(configPath)));
  return {
    configPath,
    backupPath: path.join(hudConfigDir, `statusline-${key}.json`),
    entryPath,
    nodePath: process.execPath,
    platform: process.platform,
    traecli: TRAECLI_COMMAND,
    env,
  };
}

function isInstallation(value: unknown): value is Installation {
  return isRecord(value) && nonEmptyStr(value.entryPath) !== undefined && nonEmptyStr(value.command) !== undefined;
}

function readWiring(target: WireTarget): WiringRecord | null {
  requireDirectoryIfPresent(path.dirname(target.backupPath));
  const raw = readJsonStrict(target.backupPath);
  if (raw === undefined) return null;
  if (
    !isRecord(raw) ||
    typeof raw.configPath !== 'string' ||
    !sameFile(raw.configPath, target.configPath) ||
    !isInstallation(raw.installed) ||
    !(raw.prior === null || isInstallation(raw.prior)) ||
    !(raw.previous === null || isRecord(asRecord(raw.previous)?.statusline))
  ) {
    throw new Error(`Invalid or mismatched statusline backup: ${target.backupPath}`);
  }
  const saved = asRecord(asRecord(raw.previous)?.statusline);
  return {
    configPath: raw.configPath,
    installed: raw.installed,
    prior: raw.prior,
    previous: saved === undefined ? null : { statusline: saved },
  };
}

export function hasSavedStatusLine(target: WireTarget): boolean {
  return readWiring(target)?.previous != null;
}

function matchesCommand(value: unknown, command: string): boolean {
  return isRecord(value) && value.type === 'command' && value.command === command;
}

function matchingInstall(value: unknown, record: WiringRecord | null): Installation | null {
  if (!record) return null;
  if (matchesCommand(value, record.installed.command)) return record.installed;
  return record.prior && matchesCommand(value, record.prior.command) ? record.prior : null;
}

export function ownedEntryPath(value: unknown, target: WireTarget): string | null {
  const current = buildStatusLineCommand(target.nodePath, target.entryPath, target.platform);
  if (matchesCommand(value, current)) return target.entryPath;
  return matchingInstall(value, readWiring(target))?.entryPath ?? null;
}

function layersOf(result: unknown): Array<Record<string, unknown>> {
  const layers = asRecord(result)?.layers;
  if (!Array.isArray(layers)) return [];
  return layers.flatMap((raw: unknown) => {
    const layer = asRecord(raw);
    return layer === undefined ? [] : [layer];
  });
}

function statuslineOf(layer: Record<string, unknown>): Record<string, unknown> | undefined {
  return asRecord(asRecord(asRecord(layer.config)?.tui)?.statusline);
}

/** TRAE CLI reports layer files by their real path (`/private/var/...` for `/var/...` on macOS). */
function sameFile(a: string, b: string): boolean {
  return toComparePath(resolveDirectory(a)) === toComparePath(resolveDirectory(b));
}

/**
 * Finds the user layer in a `config/read` result; TRAE CLI reports one per config file it loaded. A user layer
 * from another file means this HUD and TRAE CLI disagree on Trae Home, so nothing is written.
 */
function userStatusline(result: unknown, configPath: string): UserStatusline {
  // Without layers an existing user file looks absent, and a write without its version would skip the stale check.
  if (!Array.isArray(asRecord(result)?.layers)) {
    throw new Error('traecli app-server config/read returned no config layers; nothing was changed.');
  }
  const users = layersOf(result).filter((layer) => asRecord(layer.name)?.type === 'user');
  for (const layer of users) {
    const file = asRecord(layer.name)?.file;
    if (typeof file !== 'string' || !sameFile(file, configPath)) continue;
    if (typeof layer.version !== 'string') {
      throw new Error(`traecli app-server config/read gave no version for ${file}; nothing was changed.`);
    }
    return { file, version: layer.version, statusline: statuslineOf(layer) };
  }
  if (users.length > 0) {
    const files = users.map((layer) => sanitizeTerminalLabel(String(asRecord(layer.name)?.file))).join(', ');
    throw new Error(`TRAE CLI reads its user config from ${files}, not ${configPath}. Check TRAE_HOME.`);
  }
  // No user layer yet: TRAE CLI creates the file on the first write.
  return { file: configPath, version: null, statusline: undefined };
}

/** Layers other than the user's that set `[tui.statusline]`, such as a project's `.trae/traecli.toml`. */
export function statuslineOverrides(result: unknown): Array<{ source: string; statusline: unknown }> {
  return layersOf(result).flatMap((layer) => {
    const name = asRecord(layer.name);
    const statusline = statuslineOf(layer);
    if (name?.type === 'user' || statusline === undefined) return [];
    const where = nonEmptyStr(name?.file) ?? nonEmptyStr(name?.dotTraeFolder) ?? '';
    return [
      { source: sanitizeTerminalLabel(`${String(name?.type)}${where.length > 0 ? ` ${where}` : ''}`), statusline },
    ];
  });
}

export interface StatuslineView {
  readonly user: UserStatusline;
  readonly overrides: Array<{ source: string; statusline: unknown }>;
}

/** The config TRAE CLI would load in `cwd`, read through its own config API. */
export async function readStatuslineView(target: WireTarget, cwd: string): Promise<StatuslineView> {
  return withAppServer({ command: target.traecli, env: target.env, timeoutMs: CONFIG_TIMEOUT_MS }, async (call) => {
    const result = await call('config/read', { includeLayers: true, cwd });
    return { user: userStatusline(result, target.configPath), overrides: statuslineOverrides(result) };
  });
}

async function writeStatusline(
  call: AppServerCall,
  current: UserStatusline,
  value: unknown,
  merge: boolean,
): Promise<void> {
  await call('config/batchWrite', {
    filePath: current.file,
    expectedVersion: current.version,
    edits: [{ keyPath: 'tui.statusline', value, mergeStrategy: merge ? 'upsert' : 'replace' }],
  });
}

function ownerIsRunning(suffix: string): boolean {
  const match = /^([1-9]\d*)\.[a-zA-Z0-9]{6}$/.exec(suffix);
  if (!match) return false;
  const pid = Number(match[1]);
  if (!Number.isSafeInteger(pid) || pid > 0x7fff_ffff) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (getErrCode(error) === 'ESRCH') return false;
    if (getErrCode(error) === 'EPERM') return true;
    throw error;
  }
}

// Publish before inspecting peers so two writers cannot both observe an idle target.
// A crashed writer leaves only its own marker, never a shared lock that a successor must delete.
async function withWiringLock<T>(target: WireTarget, apply: (target: WireTarget) => Promise<T>): Promise<T> {
  const dir = path.dirname(target.backupPath);
  if (!requireDirectoryIfPresent(dir)) ensureHudDirectory(dir);
  const prefix = `${path.basename(target.backupPath)}.lock.`;
  const marker = fs.mkdtempSync(path.join(dir, `${prefix}${process.pid}.`));
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name === path.basename(marker) || !name.startsWith(prefix)) continue;
      if (ownerIsRunning(name.slice(prefix.length))) {
        throw new Error(`Wiring already in progress. Check ${path.join(dir, name)}`);
      }
    }
    return await apply(target);
  } finally {
    fs.rmdirSync(marker);
  }
}

/** Points TRAE CLI's Command provider at this HUD, backing up any foreign `[tui.statusline]` first. */
export function wireStatusLine(target: WireTarget): Promise<WireOutcome> {
  return withWiringLock(target, (t) =>
    withAppServer({ command: t.traecli, env: t.env, timeoutMs: CONFIG_TIMEOUT_MS }, (call) => install(t, call)),
  );
}

async function install(target: WireTarget, call: AppServerCall): Promise<WireOutcome> {
  const current = userStatusline(await call('config/read', { includeLayers: true }), target.configPath);
  const table = current.statusline;
  const command = buildStatusLineCommand(target.nodePath, target.entryPath, target.platform);
  const record = readWiring(target);
  const owned = matchingInstall(table, record);
  const exact = matchesCommand(table, command) && table?.command_format === 'ui_tree';
  if (owned && exact) return 'unchanged';
  // Only a saved foreign table can be lost; a record with nothing saved takes the new foreign table as its backup.
  if (record?.previous && table !== undefined && !owned && !isDeepStrictEqual(table, record.previous.statusline)) {
    throw new Error(`Refusing to replace an unrestored statusline backup. Check ${target.backupPath}`);
  }
  const next: WiringRecord = {
    configPath: target.configPath,
    installed: { entryPath: target.entryPath, command },
    prior: owned,
    previous: record?.previous ?? (table === undefined || owned !== null || exact ? null : { statusline: table }),
  };
  writeFileAtomic(target.backupPath, `${JSON.stringify(next, null, 2)}\n`);
  if (exact) return 'unchanged';
  const value = { type: 'command', command, command_format: 'ui_tree', refresh_interval: REFRESH_INTERVAL_SEC };
  await writeStatusline(call, current, value, true);
  return owned ? 'updated' : 'wired';
}

export function unwireStatusLine(target: WireTarget): Promise<UnwireOutcome> {
  return withWiringLock(target, (t) =>
    withAppServer({ command: t.traecli, env: t.env, timeoutMs: CONFIG_TIMEOUT_MS }, (call) => uninstall(t, call)),
  );
}

async function uninstall(target: WireTarget, call: AppServerCall): Promise<UnwireOutcome> {
  const current = userStatusline(await call('config/read', { includeLayers: true }), target.configPath);
  const table = current.statusline;
  if (table === undefined) return hasSavedStatusLine(target) ? 'restore-pending' : 'not-wired';
  const record = readWiring(target);
  if (!record) {
    const command = buildStatusLineCommand(target.nodePath, target.entryPath, target.platform);
    if (!matchesCommand(table, command)) return 'not-owned';
    await writeStatusline(call, current, null, false);
    return 'removed';
  }
  if (!matchingInstall(table, record)) return 'not-owned';
  await writeStatusline(call, current, record.previous === null ? null : record.previous.statusline, false);
  fs.rmSync(target.backupPath, { force: true });
  return record.previous !== null ? 'restored' : 'removed';
}
