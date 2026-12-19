import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { hudCacheDir, hudConfigPath } from '../paths.ts';

void describe('Hud Home paths', () => {
  void it('uses absolute XDG bases', () => {
    const base = path.join(os.tmpdir(), 'xdg');
    assert.equal(hudCacheDir({ XDG_CACHE_HOME: base }), path.join(base, 'trae-hud'));
    assert.equal(hudConfigPath({ XDG_CONFIG_HOME: base }), path.join(base, 'trae-hud', 'config.json'));
  });

  void it('ignores relative XDG bases instead of resolving them against the cwd', () => {
    const env = { XDG_CACHE_HOME: 'rel/cache', XDG_CONFIG_HOME: './rel/config' };
    assert.equal(hudCacheDir(env), path.join(os.homedir(), '.cache', 'trae-hud'));
    assert.equal(hudConfigPath(env), path.join(os.homedir(), '.config', 'trae-hud', 'config.json'));
  });
});
