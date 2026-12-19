import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { configureHud } from '../configure.ts';
import {
  buildStatusLineCommand,
  makeWireTarget,
  statuslineOverrides,
  unwireStatusLine,
  type WireTarget,
  wireStatusLine,
} from '../wire.ts';

const FAKE_APP_SERVER = path.join(import.meta.dirname, 'fixtures', 'fake-app-server.mts');

let dir: string;
let target: WireTarget;

function userConfig(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(target.configPath, 'utf8')) as Record<string, unknown>;
}

function statusline(): unknown {
  const tui = userConfig().tui as Record<string, unknown> | undefined;
  return tui?.statusline;
}

function writeUserConfig(config: Record<string, unknown>): void {
  fs.writeFileSync(target.configPath, JSON.stringify(config));
}

function owned(t: WireTarget = target): Record<string, unknown> {
  const command = buildStatusLineCommand(t.nodePath, t.entryPath, t.platform);
  return { type: 'command', command, command_format: 'ui_tree', refresh_interval: 1 };
}

void describe('wire / unwire', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-wire-'));
    const home = path.join(dir, 'trae');
    fs.mkdirSync(home);
    target = {
      configPath: path.join(home, 'traecli.toml'),
      backupPath: path.join(dir, 'config', 'statusline-0123456789abcdef.json'),
      nodePath: '/usr/bin/node',
      entryPath: "/opt/it's/trae-hud/src/hud-entry.ts",
      platform: 'linux',
      traecli: [process.execPath, FAKE_APP_SERVER],
      env: { ...process.env, TRAE_HOME: home },
    };
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('backs up a foreign statusline, preserves other keys, and restores it on unwire', async () => {
    const foreign = { type: 'command', command: 'other-hud', padding: 1 };
    writeUserConfig({ model: 'kept', tui: { theme: 'dark', statusline: foreign } });

    assert.equal(await wireStatusLine(target), 'wired');
    assert.deepEqual(statusline(), { ...foreign, ...owned() });
    assert.equal(userConfig().model, 'kept');
    assert.equal(await wireStatusLine(target), 'unchanged');

    assert.equal(await unwireStatusLine(target), 'restored');
    assert.deepEqual(userConfig(), { model: 'kept', tui: { theme: 'dark', statusline: foreign } });
    assert.equal(fs.existsSync(target.backupPath), false);
  });

  void it('creates the config when there is none and removes its own table when there was nothing to restore', async () => {
    assert.equal(await wireStatusLine(target), 'wired');
    assert.deepEqual(statusline(), owned());
    assert.equal(await unwireStatusLine(target), 'removed');
    assert.equal(statusline(), undefined);
  });

  void it('switches its own ANSI command to the UI tree format', async () => {
    const command = buildStatusLineCommand(target.nodePath, target.entryPath, target.platform);
    assert.equal(await wireStatusLine(target), 'wired');
    writeUserConfig({ tui: { statusline: { type: 'command', command, command_format: 'ansi' } } });
    assert.equal(await wireStatusLine(target), 'updated');
    assert.deepEqual(statusline(), owned());
  });

  void it('keeps the original table recoverable when the user deletes it before rewiring', async () => {
    const foreign = { type: 'command', command: 'other-hud' };
    writeUserConfig({ tui: { statusline: foreign } });
    assert.equal(await wireStatusLine(target), 'wired');
    writeUserConfig({ model: 'kept' });
    assert.equal(await unwireStatusLine(target), 'restore-pending');
    assert.deepEqual(userConfig(), { model: 'kept' });
    assert.equal(await wireStatusLine(target), 'wired');
    assert.equal(await unwireStatusLine(target), 'restored');
    assert.deepEqual(statusline(), foreign);
  });

  void it('refuses to replace a new foreign table while the original backup is outstanding', async () => {
    writeUserConfig({ tui: { statusline: { type: 'command', command: 'original' } } });
    assert.equal(await wireStatusLine(target), 'wired');
    const before = fs.readFileSync(target.backupPath);
    const other = { type: 'command', command: 'new' };
    writeUserConfig({ tui: { statusline: other } });
    await assert.rejects(wireStatusLine(target), /unrestored/);
    assert.deepEqual(statusline(), other);
    assert.deepEqual(fs.readFileSync(target.backupPath), before);
  });

  void it('treats an older trae-hud install as its own on upgrade instead of backing it up', async () => {
    const foreign = { type: 'command', command: 'other-hud' };
    writeUserConfig({ tui: { statusline: foreign } });
    const oldInstall: WireTarget = {
      ...target,
      entryPath: '/home/u/.trae/plugins/cache/trae-hud/terminal-hud/0.1.0/dist/hud.mjs',
    };
    assert.equal(await wireStatusLine(oldInstall), 'wired');
    const upgraded: WireTarget = { ...oldInstall, entryPath: oldInstall.entryPath.replace('0.1.0', '0.2.0') };
    assert.equal(await wireStatusLine(upgraded), 'updated');
    assert.equal(await unwireStatusLine(upgraded), 'restored');
    assert.deepEqual(statusline(), foreign);
  });

  void it('can detach the exact current command without a record', async () => {
    await wireStatusLine(target);
    fs.unlinkSync(target.backupPath);
    assert.equal(await unwireStatusLine(target), 'removed');
    assert.equal(statusline(), undefined);
  });

  void it('refuses to run while another live installer holds the wiring', async () => {
    fs.mkdirSync(path.dirname(target.backupPath), { recursive: true });
    fs.mkdirSync(`${target.backupPath}.lock.${process.pid}.abcdef`);
    await assert.rejects(wireStatusLine(target), /in progress/);
    assert.equal(fs.existsSync(target.configPath), false);
  });

  void it('quotes for /bin/sh on POSIX and for cmd.exe on Windows', () => {
    assert.equal(
      buildStatusLineCommand('/usr/bin/node', "/opt/it's/trae-hud/dist/hud.mjs", 'darwin'),
      `'/usr/bin/node' '/opt/it'\\''s/trae-hud/dist/hud.mjs'`,
    );
    assert.equal(
      buildStatusLineCommand(
        'C:\\Program Files\\nodejs\\node.exe',
        "C:\\Users\\o'neil\\trae-hud\\dist\\hud.mjs",
        'win32',
      ),
      `"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\o'neil\\trae-hud\\dist\\hud.mjs"`,
    );
  });

  void it('does not claim foreign commands that merely mention trae-hud', async () => {
    const lookalike = { type: 'command', command: "bash -c 'node ~/.trae/plugins/cache/trae-hud/x/dist/hud.mjs'" };
    writeUserConfig({ tui: { statusline: lookalike } });
    assert.equal(await unwireStatusLine(target), 'not-owned');
    assert.deepEqual(statusline(), lookalike);
  });

  void it('leaves invalid backup data and the active table intact', async () => {
    writeUserConfig({ tui: { statusline: { type: 'command', command: 'old' } } });
    assert.equal(await wireStatusLine(target), 'wired');
    const before = fs.readFileSync(target.configPath);
    fs.writeFileSync(target.backupPath, '[]');
    await assert.rejects(unwireStatusLine(target), /backup/);
    assert.deepEqual(fs.readFileSync(target.configPath), before);
    assert.equal(fs.readFileSync(target.backupPath, 'utf8'), '[]');
  });

  void it('refuses to write when TRAE CLI reads its user config from another file', async () => {
    const foreign = { type: 'command', command: 'other-hud' };
    writeUserConfig({ tui: { statusline: foreign } });
    const elsewhere: WireTarget = { ...target, configPath: path.join(dir, 'elsewhere', 'traecli.toml') };
    await assert.rejects(wireStatusLine(elsewhere), /Check TRAE_HOME/);
    assert.deepEqual(statusline(), foreign);
    assert.equal(fs.existsSync(elsewhere.backupPath), false);
  });

  void it('matches the user layer through a symlinked Trae Home', { skip: process.platform === 'win32' }, async () => {
    const link = path.join(dir, 'link');
    fs.symlinkSync(path.dirname(target.configPath), link);
    const linked: WireTarget = { ...target, configPath: path.join(link, 'traecli.toml') };
    writeUserConfig({ tui: { statusline: { type: 'command', command: 'other-hud' } } });
    assert.equal(await wireStatusLine(linked), 'wired');
    assert.equal(await unwireStatusLine(linked), 'restored');
    assert.deepEqual(statusline(), { type: 'command', command: 'other-hud' });
  });

  void it(
    'finds its backup when Trae Home is spelled through a symlink on one side',
    {
      skip: process.platform === 'win32',
    },
    async () => {
      const link = path.join(dir, 'link');
      fs.symlinkSync(path.dirname(target.configPath), link);
      const viaLink = {
        ...makeWireTarget(path.join(link, 'traecli.toml'), path.join(dir, 'config'), target.entryPath, target.env),
        traecli: target.traecli,
      };
      const direct = {
        ...makeWireTarget(target.configPath, path.join(dir, 'config'), target.entryPath, target.env),
        traecli: target.traecli,
      };
      const foreign = { type: 'command', command: 'other-hud' };
      writeUserConfig({ tui: { statusline: foreign } });
      assert.equal(await wireStatusLine(viaLink), 'wired');
      assert.equal(await unwireStatusLine(direct), 'restored');
      assert.deepEqual(statusline(), foreign);
    },
  );

  void it('backs up a foreign table set after a wiring that had nothing to back up', async () => {
    assert.equal(await wireStatusLine(target), 'wired');
    const foreign = { type: 'command', command: 'set-later' };
    writeUserConfig({ tui: { statusline: foreign } });
    assert.equal(await wireStatusLine(target), 'wired');
    assert.equal(await unwireStatusLine(target), 'restored');
    assert.deepEqual(statusline(), foreign);
  });

  void it('refuses a backup whose saved statusline is not a table', async () => {
    writeUserConfig({ tui: { statusline: { type: 'command', command: 'old' } } });
    assert.equal(await wireStatusLine(target), 'wired');
    const record = JSON.parse(fs.readFileSync(target.backupPath, 'utf8')) as Record<string, unknown>;
    fs.writeFileSync(target.backupPath, JSON.stringify({ ...record, previous: { statusline: 'garbage' } }));
    const before = fs.readFileSync(target.configPath);
    await assert.rejects(unwireStatusLine(target), /backup/);
    assert.deepEqual(fs.readFileSync(target.configPath), before);
  });

  void it('refuses to write when the user layer has no version', async () => {
    const foreign = { type: 'command', command: 'other-hud' };
    writeUserConfig({ tui: { statusline: foreign } });
    const unversioned: WireTarget = { ...target, env: { ...target.env, FAKE_OMIT_USER_VERSION: '1' } };
    await assert.rejects(wireStatusLine(unversioned), /no version/);
    assert.deepEqual(statusline(), foreign);
  });

  void it('refuses to write when config/read reports no layers', async () => {
    const foreign = { type: 'command', command: 'other-hud' };
    writeUserConfig({ tui: { statusline: foreign } });
    const blind: WireTarget = { ...target, env: { ...target.env, FAKE_OMIT_LAYERS: '1' } };
    await assert.rejects(wireStatusLine(blind), /config\/read/);
    assert.deepEqual(statusline(), foreign);
    assert.equal(fs.existsSync(blind.backupPath), false);
  });

  void it('reports a missing TRAE CLI without touching Hud Home', async () => {
    const missing: WireTarget = { ...target, traecli: [path.join(dir, 'no-such-traecli')] };
    await assert.rejects(wireStatusLine(missing), /Cannot start traecli app-server/);
    assert.equal(fs.existsSync(missing.backupPath), false);
    const unknown: WireTarget = { ...target, traecli: ['trae-hud-no-such-command'] };
    await assert.rejects(wireStatusLine(unknown), /trae-hud-no-such-command was not found on PATH/);
  });
});

void describe('statuslineOverrides', () => {
  void it('lists layers other than the user layer that set the statusline', () => {
    const result = {
      layers: [
        { name: { type: 'project', dotTraeFolder: '/w/.trae' }, config: { tui: { statusline: { type: 'builtin' } } } },
        { name: { type: 'user', file: '/h/traecli.toml' }, config: { tui: { statusline: { type: 'command' } } } },
        { name: { type: 'system', file: '/etc/trae/traecli.toml' }, config: null },
      ],
    };
    assert.deepEqual(statuslineOverrides(result), [{ source: 'project /w/.trae', statusline: { type: 'builtin' } }]);
    assert.deepEqual(statuslineOverrides('garbage'), []);
    const escaped = {
      name: { type: 'project', dotTraeFolder: '/w/\u001b]0;pwned\u0007x/.trae' },
      config: result.layers[0]?.config,
    };
    assert.deepEqual(statuslineOverrides({ layers: [escaped] }), [
      { source: 'project /w/x/.trae', statusline: { type: 'builtin' } },
    ]);
  });
});

void describe('configureHud', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-config-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('switches presets, toggles lines and segments, and validates keys', () => {
    const file = path.join(dir, 'config.json');
    const none = { enable: [], disable: [], set: [], reset: false };
    configureHud(file, { ...none, disable: ['cost'] });
    assert.equal(configureHud(file, { ...none }).segments.cost, false);

    const minimal = configureHud(file, { ...none, preset: 'minimal', enable: ['agents'] });
    assert.deepEqual(minimal.lines, ['identity', 'usage', 'agents']);
    assert.equal(minimal.segments.cost, false);

    assert.equal(configureHud(file, { ...none, set: ['maxAgentChips=4'] }).maxAgentChips, 4);
    assert.throws(() => configureHud(file, { ...none, set: ['maxAgentChips=99'] }), /out of range/);
    assert.throws(() => configureHud(file, { ...none, set: ['costCurrency=usd'] }), /Unknown key/);
    assert.throws(() => configureHud(file, { ...none, enable: ['nope'] }), /Unknown line or segment/);
    assert.throws(() => configureHud(file, { ...none, preset: 'dense' }), /Unknown preset/);
  });

  void it('refuses a fifth line but lets one request swap a line in', () => {
    const file = path.join(dir, 'config.json');
    const none = { enable: [], disable: [], set: [], reset: false };
    assert.deepEqual(configureHud(file, { ...none, preset: 'full' }).lines, ['identity', 'usage', 'activity', 'tools']);
    assert.throws(() => configureHud(file, { ...none, enable: ['todos'] }), /at most 4 status rows/);
    assert.deepEqual(configureHud(file, { ...none, disable: ['tools'], enable: ['todos'] }).lines, [
      'identity',
      'usage',
      'activity',
      'todos',
    ]);
  });

  void it('sets the credits refresh options', () => {
    const file = path.join(dir, 'config.json');
    const none = { enable: [], disable: [], set: [], reset: false };
    const config = configureHud(file, { ...none, set: ['creditsPolling=false', 'creditsTtlSec=600'] });
    assert.deepEqual([config.creditsPolling, config.creditsTtlSec], [false, 600]);
    assert.throws(() => configureHud(file, { ...none, set: ['creditsPolling=no'] }), /true or false/);
    assert.throws(() => configureHud(file, { ...none, set: ['creditsTtlSec=5'] }), /out of range/);
  });
});
