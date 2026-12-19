import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { collectRollout } from '../rollout.ts';

let root: string;
let cacheDir: string;
let file: string;

function use(id: string, name: string): string {
  const payload = { type: 'function_call', call_id: id, name, arguments: '{}' };
  return `${JSON.stringify({ type: 'response_item', payload })}\n`;
}

function result(id: string): string {
  const payload = { type: 'function_call_output', call_id: id, output: 'ok' };
  return `${JSON.stringify({ type: 'response_item', payload })}\n`;
}

function scan(rolloutPath: string = file): ReturnType<typeof collectRollout> {
  return collectRollout({ rolloutPath, trustedRoot: root, cacheDir, nowMs: Date.now() });
}

void describe('collectRollout', () => {
  beforeEach(() => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-rollout-'));
    root = path.join(base, 'cli');
    cacheDir = path.join(base, 'cache');
    fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
    file = path.join(root, 'sessions', 's.jsonl');
  });

  afterEach(() => {
    fs.rmSync(path.dirname(root), { recursive: true, force: true });
  });

  void it('resumes from the cached offset and only consumes complete lines', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running.length, 1);

    // A half-written line must wait for its newline.
    const partial = result('t1');
    fs.appendFileSync(file, partial.slice(0, 20));
    assert.equal(scan()?.running.length, 1);
    fs.appendFileSync(file, partial.slice(20));
    const after = scan();
    assert.equal(after?.running.length, 0);
    assert.deepEqual(
      after?.completed.map((c) => [c.name, c.count]),
      [['Read', 1]],
    );

    fs.appendFileSync(file, use('t2', 'Read') + result('t2'));
    assert.deepEqual(
      scan()?.completed.map((c) => [c.name, c.count]),
      [['Read', 2]],
    );
  });

  void it('rescans from scratch when the Rollout is replaced', () => {
    fs.writeFileSync(file, use('t1', 'Read') + result('t1') + use('t2', 'Edit') + result('t2'));
    assert.equal(scan()?.completed.length, 2);
    const replacement = `${file}.new`;
    fs.writeFileSync(replacement, use('t3', 'Grep') + result('t3'));
    fs.renameSync(replacement, file);
    assert.deepEqual(
      scan()?.completed.map((c) => c.name),
      ['Grep'],
    );
  });

  void it('discards a cache with a corrupt nested field and rescans the Rollout', () => {
    fs.writeFileSync(file, use('t1', 'Read') + result('t1') + use('t2', 'Edit'));
    assert.equal(scan()?.completed.length, 1);
    const [cacheFile] = fs.readdirSync(cacheDir).filter((name) => name.startsWith('rollout-'));
    assert.ok(cacheFile !== undefined, 'the first scan writes a cache');
    const cachePath = path.join(cacheDir, cacheFile);
    const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { state: Record<string, unknown> };
    fs.writeFileSync(cachePath, JSON.stringify({ ...cache, state: { ...cache.state, agents: null } }));

    const after = scan();
    assert.deepEqual(
      after?.completed.map((c) => [c.name, c.count]),
      [['Read', 1]],
    );
    assert.deepEqual(
      after?.running.map((t) => t.name),
      ['Edit'],
    );
    assert.deepEqual(after?.agents, []);
  });

  for (const [reason, invalid] of [
    ['unsafe', 'Read\u001b[31m'],
    ['too long', 'x'.repeat(65)],
  ] as const) {
    void it(`rescans when a cached tool name is ${reason}`, () => {
      fs.writeFileSync(file, use('t1', 'Read') + result('t1'));
      assert.equal(scan()?.completed[0]?.name, 'Read');
      const [name] = fs.readdirSync(cacheDir);
      assert.ok(name);
      const cache = path.join(cacheDir, name);
      const saved = fs.readFileSync(cache, 'utf8');
      fs.writeFileSync(cache, saved.replace('"Read":', `${JSON.stringify(invalid)}:`));
      assert.equal(scan()?.completed[0]?.name, 'Read');
    });
  }

  void it('ignores Rollouts outside the trusted TRAE CLI directory', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running[0]?.name, 'Read');
    const outside = path.join(path.dirname(root), 'outside.jsonl');
    fs.writeFileSync(outside, use('t1', 'Read'));
    assert.equal(scan(outside), null);
  });
  void it('ignores missing Rollouts', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running[0]?.name, 'Read');
    assert.equal(scan(path.join(root, 'sessions', 'missing.jsonl')), null);
  });
  void it('retains prototype-named calls and counts on cache reload', () => {
    fs.writeFileSync(file, use('__proto__', 'constructor'));
    assert.equal(scan()?.running[0]?.id, '__proto__');
    fs.appendFileSync(file, result('__proto__') + use('c2', 'toString') + result('c2'));
    assert.deepEqual(
      scan()
        ?.completed.map((c) => [c.name, c.count])
        .sort(),
      [
        ['constructor', 1],
        ['toString', 1],
      ],
    );
  });

  void it('matches a pending task across scans without listing it as a running tool', () => {
    const create = {
      type: 'function_call',
      call_id: 'create',
      name: 'TaskCreate',
      arguments: '{"subject":"Read notes"}',
    };
    fs.writeFileSync(file, `${JSON.stringify({ type: 'response_item', payload: create })}\n`);
    assert.deepEqual(scan()?.running, []);
    const output = { type: 'function_call_output', call_id: 'create', output: 'Task 1 created (status: pending).' };
    fs.appendFileSync(file, `${JSON.stringify({ type: 'response_item', payload: output })}\n`);
    assert.deepEqual(scan()?.todos, [{ content: 'Read notes', status: 'pending' }]);
  });

  void it('rescans when a rewrite shrinks an incomplete tail but stays past the consumed offset', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running[0]?.name, 'Read');
    fs.appendFileSync(file, 'x'.repeat(256));
    assert.equal(scan()?.running[0]?.name, 'Read');
    fs.writeFileSync(file, use('t1', 'Edit') + result('t1'));
    assert.equal(scan()?.completed[0]?.name, 'Edit');
  });

  void it('rescans when the previous boundary changes during an in-place rewrite', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running[0]?.name, 'Read');
    fs.writeFileSync(file, use('t1', 'Edit') + result('t1'));
    assert.equal(scan()?.completed[0]?.name, 'Edit');
  });

  void it('rescans when a growing Rollout rewrites its first records', () => {
    const history = (name: string) =>
      use('t1', name) + result('t1') + JSON.stringify({ padding: 'x'.repeat(8192) }) + '\n';
    fs.writeFileSync(file, history('Read'));
    assert.equal(scan()?.completed[0]?.name, 'Read');
    fs.writeFileSync(file, history('Grep') + use('t2', 'Edit'));
    const updated = scan();
    assert.equal(updated?.completed[0]?.name, 'Grep');
    assert.equal(updated?.running[0]?.name, 'Edit');
  });

  void it('rescans a same-length rewrite between unchanged scan boundaries', () => {
    const padding = JSON.stringify({ padding: 'x'.repeat(4096) }) + '\n';
    fs.writeFileSync(file, padding + use('t1', 'Read') + padding);
    assert.equal(scan()?.running[0]?.name, 'Read');
    fs.writeFileSync(file, padding + use('t1', 'Edit') + padding);
    fs.utimesSync(file, 1, 1);
    assert.equal(scan()?.running[0]?.name, 'Edit');
  });

  void it('preserves multi-chunk lines and following records', () => {
    const payload = { type: 'function_call', call_id: 'long', padding: '界'.repeat(1 << 20), name: 'Read' };
    const line = JSON.stringify({ type: 'response_item', payload });
    fs.writeFileSync(file, line + '\n' + result('long') + use('next', 'Edit'));
    const activity = scan();
    assert.equal(activity?.completed[0]?.name, 'Read');
    assert.equal(activity?.running[0]?.name, 'Edit');
  });

  void it('treats a read error as missing activity', (t) => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running.length, 1);
    fs.appendFileSync(file, result('t1'));
    t.mock.method(fs, 'readSync', () => {
      throw new Error('read error');
    });
    assert.equal(scan(), null);
  });
});
