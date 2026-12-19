import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { findExecutable } from '../executable.ts';

const NAME = 'trae-hud-probe';
const FILE = process.platform === 'win32' ? `${NAME}.exe` : NAME;

let dir: string;

function plant(where: string, mode = 0o755): string {
  fs.mkdirSync(where, { recursive: true });
  const file = path.join(where, FILE);
  fs.writeFileSync(file, '#!/bin/sh\n', { mode });
  return file;
}

void describe('findExecutable', () => {
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-exe-')));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('returns the absolute path from the first PATH directory that has the command', () => {
    const first = plant(path.join(dir, 'a'));
    plant(path.join(dir, 'b'));
    const PATH = [path.join(dir, 'missing'), path.join(dir, 'a'), path.join(dir, 'b')].join(path.delimiter);
    assert.equal(findExecutable(NAME, { PATH }), first);
  });

  void it('never resolves through relative PATH entries or the working directory', () => {
    const repo = path.join(dir, 'repo');
    plant(repo);
    const cwd = process.cwd();
    process.chdir(repo);
    try {
      assert.equal(findExecutable(NAME, { PATH: ['.', '', 'repo'].join(path.delimiter) }), null);
      assert.equal(findExecutable(NAME, {}), null);
    } finally {
      process.chdir(cwd);
    }
  });

  void it('skips a file without execute permission', { skip: process.platform === 'win32' }, () => {
    plant(path.join(dir, 'a'), 0o644);
    const usable = plant(path.join(dir, 'b'));
    const PATH = [path.join(dir, 'a'), path.join(dir, 'b')].join(path.delimiter);
    assert.equal(findExecutable(NAME, { PATH }), usable);
  });
});
