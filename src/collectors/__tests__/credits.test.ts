import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { type CreditsSnapshot, readCredits, storeCreditsSnapshot } from '../credits.ts';

const TTL_SEC = 300;
const SESSION_START_MS = 1_000_000;

let dir: string;
let env: NodeJS.ProcessEnv;

function snapshot(balance: number | null, fetchedAtMs: number): CreditsSnapshot {
  return { balance, unlimited: false, planRemainingPct: 80, planEndsAtSec: null, fetchedAtMs };
}

function refreshDue(nowMs: number): boolean {
  return readCredits({ cacheDir: dir, env, sessionId: 'session-1', nowMs, ttlSec: TTL_SEC }).refreshDue;
}

void describe('readCredits', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-credits-'));
    env = { HOME: dir, TRAE_HOME: path.join(dir, 'trae') };
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('asks for a refresh until a snapshot fetched after the session start arrives', () => {
    storeCreditsSnapshot(dir, env, snapshot(500, SESSION_START_MS - 1000));
    assert.equal(refreshDue(SESSION_START_MS), true);
    storeCreditsSnapshot(dir, env, snapshot(500, SESSION_START_MS + 500));
    assert.equal(refreshDue(SESSION_START_MS + 1000), false);
  });

  void it('waits out the TTL for an account without a numeric balance', () => {
    assert.equal(refreshDue(SESSION_START_MS), true);
    storeCreditsSnapshot(dir, env, snapshot(null, SESSION_START_MS + 500));
    assert.equal(refreshDue(SESSION_START_MS + 1000), false);
    assert.equal(refreshDue(SESSION_START_MS + 120_000), false);
    assert.equal(refreshDue(SESSION_START_MS + 500 + TTL_SEC * 1000), true);
  });
});
