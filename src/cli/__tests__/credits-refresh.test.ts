import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { claimCreditsRefresh } from '../../collectors/credits.ts';
import { refreshCredits } from '../credits-refresh.ts';

const FAKE_APP_SERVER = path.join(import.meta.dirname, 'fixtures', 'fake-app-server.mts');
const NOW_MS = 1_000_000;
const LOCK_STALE_MS = 30_000;

let dir: string;
let env: NodeJS.ProcessEnv;

function refresh(): Promise<boolean> {
  return refreshCredits({ cacheDir: dir, env, command: [process.execPath, FAKE_APP_SERVER], nowMs: () => NOW_MS });
}

void describe('refreshCredits', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-hud-refresh-'));
    env = { ...process.env, TRAE_HOME: path.join(dir, 'trae') };
    delete env.FAKE_RATE_LIMITS;
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('holds off the next tick after a failed refresh until the lock goes stale', async () => {
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS), true);
    await assert.rejects(refresh(), /not logged in/);
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS + 1000), false);
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS + LOCK_STALE_MS), true);
  });

  void it('holds off the next tick when the account reports no credits or plan', async () => {
    env.FAKE_RATE_LIMITS = JSON.stringify({ rateLimits: {} });
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS), true);
    assert.equal(await refresh(), false);
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS + 1000), false);
  });

  void it('frees the lock once a snapshot is stored', async () => {
    env.FAKE_RATE_LIMITS = JSON.stringify({ rateLimits: { credits: { hasCredits: true, balance: '12.5' } } });
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS), true);
    assert.equal(await refresh(), true);
    assert.equal(claimCreditsRefresh(dir, env, NOW_MS + 1000), true);
  });
});
