import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { errorMessage, isRecord } from '../src/domain/guards.ts';
import { isMainEntry } from '../src/platform/main-entry.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_ID = 'terminal-hud@trae-hud';
const STEP_TIMEOUT_MS = 120_000;
const INSTALLED_FILES: readonly string[] = [
  'dist/hud.mjs',
  'dist/cli.mjs',
  'dist/mcp.mjs',
  'skills/hud/SKILL.md',
  '.codex-plugin/plugin.json',
  '.mcp.json',
];
const INSTALLED_ROOT_RE = /^Installed plugin root: (.+)$/m;
const ORIGINAL_STATUSLINE = '[tui.statusline]\ntype = "command"\ncommand = "smoke-original"\n';

function runStep(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  input?: string,
  cwd = REPO_ROOT,
): string {
  const res = spawnSync(command, args, {
    cwd,
    env,
    input,
    encoding: 'utf8',
    timeout: STEP_TIMEOUT_MS,
    windowsHide: true,
  });
  if (res.error || res.status !== 0) {
    const detail = res.error ? res.error.message : `${res.stderr}${res.stdout}`.trim();
    throw new Error(`${command} ${args.join(' ')} failed: ${detail}`);
  }
  return res.stdout;
}

function jsonVersion(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isRecord(parsed) ? parsed.version : undefined;
}

/** Installs the plugin into a throwaway TRAE_HOME and exercises wiring, the status line, and the MCP server. */
export function smokePluginInstall(): void {
  const home = mkdtempSync(path.join(os.tmpdir(), 'trae-hud-plugin-smoke-'));
  const host = path.join(home, 'trae');
  const project = path.join(home, 'project');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TRAE_HOME: host,
    TRAECLI_HOME: path.join(host, 'cli'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    AGENT_PROGRESS_DIR: path.join(home, 'agent-progress'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    NO_COLOR: '1',
  };
  try {
    mkdirSync(project, { recursive: true });
    mkdirSync(host, { recursive: true });
    runStep('traecli', ['plugin', 'marketplace', 'add', REPO_ROOT], env);
    const install = runStep('traecli', ['plugin', 'install', PLUGIN_ID], env);
    const root = INSTALLED_ROOT_RE.exec(install)?.[1]?.trim() ?? '';
    for (const rel of INSTALLED_FILES) {
      if (!existsSync(path.join(root, rel))) throw new Error(`installed plugin is missing ${rel}:\n${install}`);
    }
    const pkgVersion = jsonVersion(path.join(REPO_ROOT, 'package.json'));
    const installedVersion = jsonVersion(path.join(root, '.codex-plugin/plugin.json'));
    if (installedVersion !== pkgVersion) {
      throw new Error(`installed version ${String(installedVersion)} != package.json ${String(pkgVersion)}`);
    }

    const userConfig = path.join(host, 'traecli.toml');
    const existing = existsSync(userConfig) ? readFileSync(userConfig, 'utf8') : '';
    const original = `${existing}\n${ORIGINAL_STATUSLINE}`;
    writeFileSync(userConfig, original);
    const cli = path.join(root, 'dist/cli.mjs');
    runStep(process.execPath, [cli, 'wire'], env);
    const status = runStep(process.execPath, [cli, 'status'], env, undefined, project);
    if (!status.includes('trae-hud (this install)')) throw new Error(`wire did not take effect:\n${status}`);

    const payload = JSON.stringify({
      cwd: project,
      model: { display_name: 'Smoke' },
      terminal: { columns: 100, lines: 4 },
    });
    const hud = runStep(process.execPath, [path.join(root, 'dist/hud.mjs')], env, payload);
    const tree: unknown = JSON.parse(hud);
    if (!isRecord(tree) || tree.type !== 'text' || !hud.includes('[Smoke]')) {
      throw new Error(`status line did not render a UI tree:\n${hud}`);
    }
    // TRAE CLI starts plugin MCP servers in the plugin root, as `.mcp.json` asks.
    const rpc = runStep(
      process.execPath,
      [path.join(root, 'dist/mcp.mjs')],
      env,
      ['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"hud_status"}}', ''].join('\n'),
      root,
    );
    if (!rpc.includes('[Smoke]')) throw new Error(`hud_status did not return the frame:\n${rpc}`);

    runStep(process.execPath, [cli, 'unwire'], env);
    const restored = readFileSync(userConfig, 'utf8');
    if (!restored.includes('command = "smoke-original"') || restored.includes('hud.mjs')) {
      throw new Error(`unwire did not restore the original statusline:\n${restored}`);
    }
    runStep('traecli', ['plugin', 'uninstall', PLUGIN_ID], env);
    const listAfter = runStep('traecli', ['plugin', 'list'], env);
    if (listAfter.includes(PLUGIN_ID)) throw new Error(`${PLUGIN_ID} is still listed after uninstall:\n${listAfter}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

if (isMainEntry(import.meta.url)) {
  try {
    smokePluginInstall();
    process.stdout.write(
      '[OK] smoke:plugin installed, wired, rendered, queried MCP, restored and uninstalled in isolation\n',
    );
  } catch (err) {
    process.stderr.write(`smoke:plugin failed: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  }
}
