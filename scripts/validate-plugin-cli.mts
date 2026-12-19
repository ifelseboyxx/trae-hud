import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isMainEntry } from '../src/platform/main-entry.ts';

const VALIDATE_TIMEOUT_MS = 60_000;
/**
 * What `traecli plugin validate` must find in the plugin root. The command exits 0 and prints a summary even for an
 * empty plugin, so the summary is the oracle: one skill and the MCP server config, nothing missing.
 */
export const EXPECTED_PROVIDES = 'provides: 1 skill, MCP server config';

/** Checks the human-readable summary `traecli plugin validate --path` prints (TRAE CLI 0.224.0 has no JSON report). */
export function evaluateTraePluginValidation(status: number | null, stdout: string, stderr: string): string[] {
  const output = `${stdout}${stderr}`.trim();
  if (status !== 0) return [`traecli plugin validate exited ${String(status)}: ${output || 'no output'}`];
  const lines = stdout.split('\n').map((line) => line.trim());
  const errors: string[] = [];
  if (!lines[0]?.startsWith('✓')) errors.push(`traecli plugin validate did not accept the plugin: ${output}`);
  if (!lines.includes(EXPECTED_PROVIDES)) {
    errors.push(`traecli plugin validate must report "${EXPECTED_PROVIDES}": ${output}`);
  }
  // TRAE CLI also warns about unrelated host setup (such as PATH helpers under a temporary TRAE_HOME).
  const pluginWarnings = stderr
    .split('\n')
    .filter((line) => /warn|error/i.test(line) && /plugin|manifest|skill|mcp/i.test(line));
  if (pluginWarnings.length > 0) errors.push(`traecli plugin validate warned: ${pluginWarnings.join(' | ')}`);
  return errors;
}

export function runOfficialPluginValidate(
  rootDir: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
): number {
  // The validator needs no account; an empty TRAE_HOME keeps it away from the user's own.
  const home = mkdtempSync(path.join(os.tmpdir(), 'trae-hud-validate-'));
  let errors: string[];
  try {
    const res = spawnSync('traecli', ['plugin', 'validate', '--path', rootDir], {
      cwd: rootDir,
      env: { ...process.env, TRAE_HOME: home, TRAECLI_HOME: path.join(home, 'cli') },
      encoding: 'utf8',
      timeout: VALIDATE_TIMEOUT_MS,
      windowsHide: true,
    });
    errors = res.error
      ? [`failed to invoke traecli: ${res.error.message}`]
      : evaluateTraePluginValidation(res.status, res.stdout ?? '', res.stderr ?? '');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  if (errors.length > 0) {
    process.stderr.write(`validate:plugin failed:\n${errors.map((err) => `  - ${err}`).join('\n')}\n`);
    return 1;
  }
  process.stdout.write('[OK] validate:plugin passed (traecli plugin validate)\n');
  return 0;
}

if (isMainEntry(import.meta.url)) {
  process.exitCode = runOfficialPluginValidate();
}
