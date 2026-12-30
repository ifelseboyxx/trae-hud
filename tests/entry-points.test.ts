import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { visibleLen } from '../src/render/ansi.ts';
import { createTempDirTracker, REPO_ROOT, writeJson } from './helpers.ts';

const CLI_ENTRY = path.join(REPO_ROOT, 'src', 'cli-entry.ts');
const HUD_ENTRY = path.join(REPO_ROOT, 'src', 'hud-entry.ts');
const SPAWN_TIMEOUT_MS = 10_000;
// The HUD gives up on stdin after 2 s; the rest is CI scheduling headroom.
const STDIN_EXIT_DEADLINE_MS = 8_000;

const tracker = createTempDirTracker();
let home: string;

function isolatedEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: home,
    USERPROFILE: home,
    XDG_CACHE_HOME: path.join(home, 'cache'),
    AGENT_PROGRESS_DIR: path.join(home, 'agent-progress'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    TRAE_HOME: path.join(home, '.trae'),
    NODE_NO_WARNINGS: '1',
    NO_COLOR: '1',
    ...extra,
  };
}

function cli(args: readonly string[], cwd: string, extra: NodeJS.ProcessEnv = {}): string {
  const res = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd,
    env: isolatedEnv(extra),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout;
}

void describe('entry points', () => {
  void it('the status line reads a payload redirected from a file', () => {
    const payloadFile = path.join(home, 'payload.json');
    // A cwd makes the render run git after reading stdin; a closed fd 0 would be reused by that child's stdio.
    const payload = { cwd: home, model: { display_name: 'FromFile' } };
    fs.writeFileSync(payloadFile, JSON.stringify(payload));
    const fd = fs.openSync(payloadFile, 'r');
    try {
      const res = spawnSync(process.execPath, [HUD_ENTRY], {
        cwd: home,
        env: isolatedEnv(),
        stdio: [fd, 'pipe', 'pipe'],
        encoding: 'utf8',
        timeout: SPAWN_TIMEOUT_MS,
      });
      assert.equal(res.status, 0, res.stderr);
      assert.ok(res.stdout.includes('FromFile'), res.stdout);
    } finally {
      fs.closeSync(fd);
    }
  });

  void it('the status line prints one UI tree root for TRAE CLI', () => {
    const payload = JSON.stringify({ model: { display_name: 'Tree' }, terminal: { columns: 80, lines: 4 } });
    const res = spawnSync(process.execPath, [HUD_ENTRY], {
      cwd: home,
      env: isolatedEnv(),
      input: payload,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    const tree = JSON.parse(res.stdout) as { type: string; children: Array<string | { children: string[] }> };
    assert.equal(tree.type, 'text');
    assert.equal(res.stdout.endsWith('\n'), true);
    assert.equal(res.stdout.trimEnd().includes('\n'), false);
  });

  beforeEach(() => {
    home = fs.realpathSync(tracker.makeTempDir('trae-hud-entry-'));
    // A detached credits refresh would outlive the render and keep the temp dir busy on Windows.
    writeJson(path.join(home, 'config', 'trae-hud', 'config.json'), { creditsPolling: false });
  });

  afterEach(() => {
    tracker.cleanup();
  });

  void it('preview sizes fixture rows to TRAE_HUD_WIDTH', () => {
    const widths = cli(['preview', '--no-color'], home, { TRAE_HUD_WIDTH: '60' })
      .trimEnd()
      .split('\n')
      .map((line) => visibleLen(line));
    assert.ok(widths.length > 0);
    assert.ok(Math.max(...widths) <= 59, `rows up to ${Math.max(...widths)} cols at width 60`);
  });

  void it('the status line exits after the stdin timeout even when the host keeps the pipe open', async () => {
    const child = spawn(process.execPath, [HUD_ENTRY], {
      cwd: home,
      env: isolatedEnv({ TRAE_HUD_WIDTH: '80' }),
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stdin.write(JSON.stringify({ model: { display_name: 'Open' } }));

    const exited = Promise.all([once(child, 'exit'), once(child.stdout, 'end')]).then(() => 'exited');
    let timer: NodeJS.Timeout | undefined;
    const hung = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve('hung'), STDIN_EXIT_DEADLINE_MS);
    });
    const outcome = await Promise.race([exited, hung]);
    clearTimeout(timer);
    child.stdin.destroy();
    child.kill();

    assert.equal(outcome, 'exited');
    assert.equal(child.exitCode, 0);
    const tree = JSON.parse(stdout) as { type: string; children: unknown[] };
    assert.equal(tree.type, 'text');
    assert.match(JSON.stringify(tree.children), /\[Open\]/);
  });
});
