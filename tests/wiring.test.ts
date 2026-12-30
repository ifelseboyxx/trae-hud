import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { createTempDirTracker, REPO_ROOT, writeJson } from './helpers.ts';

const FAKE_APP_SERVER = path.join(REPO_ROOT, 'src/cli/__tests__/fixtures/fake-app-server.mts');

const tracker = createTempDirTracker();
let home: string;
let env: NodeJS.ProcessEnv;
let entry: string;

function invoke(profile: string, ...args: string[]) {
  return spawnSync(process.execPath, [entry, ...args], {
    env: { ...env, TRAE_HOME: path.join(home, profile) },
    cwd: home,
    encoding: 'utf8',
    timeout: 20_000,
  });
}

function cli(profile: string, ...args: string[]): string {
  const result = invoke(profile, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

/** The fake app server keeps the user config as JSON in place of TOML. */
function userConfig(profile: string): string {
  return path.join(home, profile, 'traecli.toml');
}

function original(profile: string) {
  return { model: 'kept', tui: { statusline: { type: 'command', command: profile } } };
}

function readConfig(profile: string): unknown {
  return JSON.parse(fs.readFileSync(userConfig(profile), 'utf8'));
}

// TRAE CLI is found through PATH; a POSIX shell stub stands in for it. Windows cannot spawn a script stub
// without a shell, so the unit tests with an injected command cover wiring there.
void describe('installed CLI wiring', { skip: process.platform === 'win32' }, () => {
  beforeEach(() => {
    home = fs.realpathSync(tracker.makeTempDir('wiring-'));
    const bin = path.join(home, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'traecli'), `#!/bin/sh\nexec '${process.execPath}' '${FAKE_APP_SERVER}' "$@"\n`, {
      mode: 0o755,
    });
    env = {
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
      HOME: home,
      USERPROFILE: home,
      XDG_CACHE_HOME: path.join(home, 'cache'),
      AGENT_PROGRESS_DIR: path.join(home, 'agent-progress'),
      XDG_CONFIG_HOME: path.join(home, 'config'),
    };
    entry = path.join(REPO_ROOT, 'dist/cli.mjs');
  });
  afterEach(() => tracker.cleanup());

  void it('restores each profile even after another profile purges shared caches', () => {
    for (const profile of ['work', 'personal']) {
      writeJson(userConfig(profile), original(profile));
      assert.match(cli(profile, 'wire'), /wired/);
    }
    for (const profile of ['work', 'personal']) {
      assert.match(cli(profile, 'unwire', '--purge'), /restored/);
      assert.deepEqual(readConfig(profile), original(profile));
    }
  });

  void it('recognizes a renamed installation and keeps the original backup across repeated setup', () => {
    const dist = path.join(home, 'custom', 'dist');
    fs.cpSync(path.join(REPO_ROOT, 'dist'), dist, { recursive: true });
    entry = path.join(dist, 'cli.mjs');
    writeJson(userConfig('work'), original('work'));
    assert.match(cli('work', 'wire'), /wired/);
    assert.match(cli('work', 'status'), /this install/);
    assert.match(cli('work', 'wire'), /unchanged/);
    assert.match(cli('work', 'unwire'), /restored/);
    assert.deepEqual(readConfig('work'), original('work'));
  });

  void it('names a project layer that overrides the wired statusline', () => {
    assert.match(cli('work', 'wire'), /wired/);
    env.FAKE_PROJECT_LAYER = JSON.stringify({ tui: { statusline: { type: 'builtin' } } });
    assert.match(cli('work', 'status'), /override: +project .* sets \[tui\.statusline\] \(foreign\)/);
  });

  void it('keeps user configuration and unknown files when the XDG roots coincide', () => {
    env.XDG_CONFIG_HOME = env.XDG_CACHE_HOME;
    cli('work', 'configure', 'zen');
    const dir = path.join(home, 'cache', 'trae-hud');
    writeJson(path.join(dir, 'notes.json'), {});
    cli('work', 'wire');
    cli('work', 'unwire');
    assert.match(cli('work', 'configure', '--show'), /"preset": "zen"/);
    cli('work', 'unwire', '--purge');
    assert.equal(fs.existsSync(path.join(dir, 'config.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'notes.json')), true);
  });

  void it('refuses a linked cache before touching the config or the backup', () => {
    writeJson(userConfig('work'), original('work'));
    assert.match(cli('work', 'wire'), /wired/);
    const before = fs.readFileSync(userConfig('work'));
    const cache = path.join(home, 'cache', 'trae-hud');
    const target = path.join(home, 'other');
    fs.mkdirSync(cache, { recursive: true });
    fs.renameSync(cache, target);
    fs.symlinkSync(target, cache, 'junction');
    assert.equal(invoke('work', 'unwire').status, 1);
    assert.deepEqual(fs.readFileSync(userConfig('work')), before);
    fs.unlinkSync(cache);
    fs.renameSync(target, cache);
    assert.match(cli('work', 'unwire'), /restored/);
  });

  void it('refuses overlap with the host before changing the config, cache or Hud config', () => {
    assert.match(cli('work', 'wire'), /wired/);
    assert.match(cli('work', 'unwire', '--purge'), /removed/);
    for (const root of ['cache', 'config']) {
      const profile = path.join(root, 'trae-hud');
      const file = path.join(home, profile, 'git-1234567890abcdef.json');
      writeJson(file, {});
      assert.equal(invoke(profile, 'wire').status, 1);
      assert.equal(invoke(profile, 'unwire', '--purge').status, 1);
      assert.equal(fs.existsSync(userConfig(profile)), false);
      assert.equal(fs.existsSync(file), true);
    }
    assert.equal(invoke('config', 'configure', 'zen').status, 1);
  });

  void it('restricts only Hud Home during setup', () => {
    writeJson(userConfig('work'), original('work'));
    const host = path.dirname(userConfig('work'));
    const config = path.join(home, 'config', 'trae-hud');
    fs.mkdirSync(config, { recursive: true });
    fs.chmodSync(host, 0o750);
    fs.chmodSync(config, 0o755);
    assert.match(cli('work', 'wire'), /wired/);
    assert.equal(fs.statSync(host).mode & 0o777, 0o750);
    assert.equal(fs.statSync(config).mode & 0o777, 0o700);
  });

  void it('restores a manually detached statusline after reinstallation', () => {
    writeJson(userConfig('work'), original('work'));
    assert.match(cli('work', 'wire'), /wired/);
    writeJson(userConfig('work'), { model: 'kept' });
    assert.match(cli('work', 'unwire', '--purge'), /restore-pending/);
    assert.match(cli('work', 'status'), /wire followed by unwire/);
    assert.match(cli('work', 'wire'), /wired/);
    assert.match(cli('work', 'unwire'), /restored/);
    assert.deepEqual(readConfig('work'), { model: 'kept', tui: original('work').tui });
  });

  void it('refuses to overwrite null config even on reset', () => {
    cli('work', 'configure', 'zen');
    const file = path.join(home, 'config/trae-hud/config.json');
    fs.writeFileSync(file, 'null');
    assert.equal(invoke('work', 'configure', '--reset').status, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), 'null');
  });

  void it('only wires on an explicit invocation with no extra arguments', () => {
    assert.match(cli('work', 'wire', '--help'), /Usage/);
    assert.equal(invoke('work', 'wire', '--dry-run').status, 1);
    assert.equal(fs.existsSync(userConfig('work')), false);
    assert.match(cli('work', 'wire'), /wired/);
  });

  void it('stores credits from the app server', () => {
    env.FAKE_RATE_LIMITS = JSON.stringify({
      rateLimits: { credits: { hasCredits: true, unlimited: false, balance: '7654.65' } },
      personalPlan: { type: 'active', remainingPercent: 100, endsAt: 1_799_590_089 },
    });
    assert.match(cli('work', 'refresh-credits'), /credits refreshed/);
    const cache = path.join(home, 'cache', 'trae-hud');
    const stored = fs.readdirSync(cache).filter((name) => name.startsWith('credits-'));
    assert.equal(stored.length, 1);
  });
});
