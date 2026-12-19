import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { claimLock } from '../refresh-lock.ts';

const STALE_MS = 30_000;

let dir: string;

void describe('claimLock', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-lock-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('takes a free lock once and refuses it while it is fresh', () => {
    const file = path.join(dir, 'lock.json');
    assert.equal(claimLock(file, 1000, STALE_MS), true);
    assert.equal(claimLock(file, 2000, STALE_MS), false);
    assert.equal(claimLock(file, 1000 + STALE_MS, STALE_MS), true);
  });

  void it('reports a lock it cannot clear as held instead of throwing', () => {
    const file = path.join(dir, 'lock.json');
    fs.mkdirSync(file);
    assert.equal(claimLock(file, 1000, STALE_MS), false);
  });
});
