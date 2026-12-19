#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { configureHud } from './cli/configure.ts';
import { refreshCredits } from './cli/credits-refresh.ts';
import { runPreview } from './cli/preview.ts';
import { checkHudHome, sweepHudHome } from './cli/sweep.ts';
import {
  hasSavedStatusLine,
  makeWireTarget,
  ownedEntryPath,
  readStatuslineView,
  unwireStatusLine,
  type WireTarget,
  wireStatusLine,
} from './cli/wire.ts';
import { readHudConfig } from './collectors/config-store.ts';
import { isPresetId, PRESET_IDS } from './domain/config.ts';
import { errorMessage } from './domain/guards.ts';
import { siblingEntryPath } from './platform/main-entry.ts';
import {
  hudCacheDir,
  hudCacheRoot,
  hudConfigPath,
  hudConfigRoot,
  requireHudDirectory,
  traeConfigPath,
  usableCacheDir,
} from './platform/paths.ts';
import { colorDepth, controllingTtyColumns, resolveTermWidth } from './platform/terminal.ts';
import { TRAECLI_COMMAND } from './platform/trae-app-server.ts';

const HELP = `trae-hud — live statusline HUD for TRAE CLI

Usage:
  trae-hud preview [--preset <p> | --all] [--width <n>] [--live] [--no-color]
  trae-hud configure [<preset>] [--enable a,b] [--disable a,b] [--set key=value] [--reset] [--show]
  trae-hud wire          Point TRAE CLI's [tui.statusline] at this HUD (backs up a foreign one)
  trae-hud unwire [--purge]
                         Restore the backed-up [tui.statusline] (only if the current one is ours),
                         and remove caches; --purge also removes the config
  trae-hud status      Show wiring and config locations
  trae-hud refresh-credits
                         Fetch the account's credits through TRAE CLI (the HUD runs this itself)

Presets: ${PRESET_IDS.join(', ')}`;

function hudEntryPath(): string {
  return siblingEntryPath(import.meta.url, 'hud.mjs', 'hud-entry.ts');
}

function wireTarget(env: NodeJS.ProcessEnv): WireTarget {
  return makeWireTarget(traeConfigPath(env), path.dirname(hudConfigPath(env)), hudEntryPath(), env);
}

function checkedTarget(env: NodeJS.ProcessEnv): WireTarget {
  requireHudDirectory(hudCacheDir(env), env);
  requireHudDirectory(path.dirname(hudConfigPath(env)), env);
  checkHudHome({ cacheRoot: hudCacheRoot(env), configRoot: hudConfigRoot(env) });
  return wireTarget(env);
}

const RESTORE_HINT = 'The previous [tui.statusline] is backed up. Run wire followed by unwire to restore it.';

function describeStatusLine(statusLine: unknown, target: WireTarget): string {
  if (statusLine === undefined) return hasSavedStatusLine(target) ? `not set. ${RESTORE_HINT}` : 'not set';
  const owned = ownedEntryPath(statusLine, target);
  if (owned === null) return 'foreign';
  if (owned === target.entryPath) return 'trae-hud (this install)';
  const stale = existsSync(owned) ? '' : ', missing: run wire again';
  return `trae-hud (other install: ${owned}${stale})`;
}

function splitList(values: readonly string[] | undefined): string[] {
  return (values ?? [])
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

const WIDTH_FLAG_RE = /^\d+$/;

/** `--width` must be a positive integer; a typo is an error rather than a silently ignored flag. */
function parseWidthFlag(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const width = WIDTH_FLAG_RE.test(raw) ? Number(raw) : 0;
  if (!Number.isSafeInteger(width) || width <= 0) throw new Error(`--width must be a positive integer (got "${raw}")`);
  return width;
}

function preview(args: readonly string[], env: NodeJS.ProcessEnv): string {
  const { values } = parseArgs({
    args: [...args],
    options: {
      preset: { type: 'string' },
      all: { type: 'boolean', default: false },
      width: { type: 'string' },
      live: { type: 'boolean', default: false },
      'no-color': { type: 'boolean', default: false },
    },
  });
  const preset = values.preset ?? null;
  if (preset !== null && !isPresetId(preset)) throw new Error(`Unknown preset "${preset}"`);
  if (preset !== null && values.all) throw new Error('--preset cannot be combined with --all');
  const width = parseWidthFlag(values.width);
  return runPreview({
    preset,
    all: values.all,
    live: values.live,
    width,
    fallbackWidth: resolveTermWidth(env, null, process.stdout.columns ?? controllingTtyColumns()),
    colorDepth: values['no-color'] ? 'none' : colorDepth(env),
    env,
    nowMs: Date.now(),
  });
}

function configure(args: readonly string[], env: NodeJS.ProcessEnv): string {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      enable: { type: 'string', multiple: true },
      disable: { type: 'string', multiple: true },
      set: { type: 'string', multiple: true },
      reset: { type: 'boolean', default: false },
      show: { type: 'boolean', default: false },
    },
  });
  if (positionals.length > 1) throw new Error('Expected at most one preset');
  const changing =
    positionals.length > 0 ||
    values.reset ||
    (values.enable ?? []).length + (values.disable ?? []).length + (values.set ?? []).length > 0;
  if (values.show && changing) throw new Error('--show cannot be combined with changes');
  if (changing) requireHudDirectory(path.dirname(hudConfigPath(env)), env);
  const config = changing
    ? configureHud(hudConfigPath(env), {
        preset: positionals[0],
        enable: splitList(values.enable),
        disable: splitList(values.disable),
        set: values.set ?? [],
        reset: values.reset,
      })
    : readHudConfig(env);
  return `${hudConfigPath(env)}\n${JSON.stringify(config, null, 2)}`;
}

async function unwire(args: readonly string[], env: NodeJS.ProcessEnv): Promise<string> {
  const { values } = parseArgs({ args: [...args], options: { purge: { type: 'boolean', default: false } } });
  const target = checkedTarget(env);
  const outcome = await unwireStatusLine(target);
  const lines = [`statusline ${outcome}: ${target.configPath}`];
  if (outcome === 'restore-pending') lines.push(RESTORE_HINT);
  if (outcome === 'not-owned') {
    // A foreign statusline is active; the backup may still be needed to restore ours later.
    lines.push('Hud Home left untouched because the active statusline is not trae-hud.');
    return lines.join('\n');
  }
  const home = { cacheRoot: hudCacheRoot(env), configRoot: hudConfigRoot(env) };
  const removed = sweepHudHome(home, values.purge);
  for (const dir of removed) lines.push(`cleaned: ${dir}`);
  return lines.join('\n');
}

async function wire(args: readonly string[], env: NodeJS.ProcessEnv): Promise<string> {
  parseArgs({ args: [...args], options: {} });
  const target = checkedTarget(env);
  return `statusline ${await wireStatusLine(target)}: ${target.configPath}`;
}

async function status(env: NodeJS.ProcessEnv, cwd: string): Promise<string> {
  const target = wireTarget(env);
  const view = await readStatuslineView(target, cwd);
  const overrides = view.overrides.map(
    (o) => `override:   ${o.source} sets [tui.statusline] (${describeStatusLine(o.statusline, target)}); it wins here`,
  );
  const format = view.user.statusline?.command_format;
  const formatNote =
    ownedEntryPath(view.user.statusline, target) !== null && format !== 'ui_tree'
      ? ', run wire to switch to ui_tree'
      : '';
  return [
    `statusline: ${describeStatusLine(view.user.statusline, target)}${formatNote}`,
    ...overrides,
    `config:     ${target.configPath}`,
    `entry:      ${target.entryPath}`,
    `hud config: ${hudConfigPath(env)} (preset ${readHudConfig(env).preset})`,
    `cache:      ${hudCacheDir(env)}`,
  ].join('\n');
}

async function creditsRefresh(env: NodeJS.ProcessEnv): Promise<string> {
  const cacheDir = usableCacheDir(env);
  if (cacheDir === null) throw new Error(`Hud Home cache is unusable: ${hudCacheDir(env)}`);
  const stored = await refreshCredits({ cacheDir, env, command: TRAECLI_COMMAND, nowMs: () => Date.now() });
  return stored ? 'credits refreshed' : 'credits unavailable for this account';
}

async function run(argv: readonly string[], env: NodeJS.ProcessEnv, cwd: string): Promise<string | null> {
  const [command, ...rest] = argv;
  if (rest.includes('--help') || rest.includes('-h')) return HELP;
  if (command === 'status' || command === 'refresh-credits') {
    parseArgs({ args: rest, options: {} });
  }
  switch (command) {
    case 'preview':
      return preview(rest, env);
    case 'configure':
      return configure(rest, env);
    case 'wire':
      return wire(rest, env);
    case 'unwire':
      return unwire(rest, env);
    case 'status':
      return status(env, cwd);
    case 'refresh-credits':
      return creditsRefresh(env);
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      return HELP;
    default:
      throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
}

try {
  const output = await run(process.argv.slice(2), process.env, process.cwd());
  if (output !== null) process.stdout.write(`${output}\n`);
} catch (error) {
  process.stderr.write(`trae-hud: ${errorMessage(error)}\n`);
  process.exitCode = 1;
}
