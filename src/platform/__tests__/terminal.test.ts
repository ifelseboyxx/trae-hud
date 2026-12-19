import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_TERM_WIDTH } from '../../domain/config.ts';
import { colorDepth, resolveTermWidth } from '../terminal.ts';

void describe('resolveTermWidth', () => {
  void it('prefers the override, then the payload columns, then the live terminal, then COLUMNS, then the default', () => {
    assert.equal(resolveTermWidth({ TRAE_HUD_WIDTH: '90', COLUMNS: '70' }, 100, 80), 90);
    assert.equal(resolveTermWidth({ COLUMNS: '70' }, 100, 80), 100);
    assert.equal(resolveTermWidth({ COLUMNS: '70' }, null, 80), 80);
    assert.equal(resolveTermWidth({ COLUMNS: '70' }, null, undefined), 70);
    assert.equal(resolveTermWidth({ TRAE_HUD_WIDTH: 'wide' }, null, undefined), DEFAULT_TERM_WIDTH);
  });

  void it('honors narrow widths from every source', () => {
    assert.equal(resolveTermWidth({ TRAE_HUD_WIDTH: '7' }, null, undefined), 7);
    assert.equal(resolveTermWidth({}, 7, undefined), 7);
    assert.equal(resolveTermWidth({}, null, 7), 7);
    assert.equal(resolveTermWidth({ COLUMNS: '7' }, null, undefined), 7);
  });

  void it('ignores payload columns that are not a positive integer', () => {
    assert.equal(resolveTermWidth({}, 0, 80), 80);
    assert.equal(resolveTermWidth({}, Number.NaN, 80), 80);
  });
});

void describe('colorDepth', () => {
  void it('uses truecolor only when COLORTERM advertises it, else xterm-256', () => {
    assert.equal(colorDepth({ COLORTERM: 'truecolor' }), 'truecolor');
    assert.equal(colorDepth({ COLORTERM: '24bit' }), 'truecolor');
    assert.equal(colorDepth({ COLORTERM: 'yes', TERM: 'xterm-256color' }), 'ansi256');
    assert.equal(colorDepth({}), 'ansi256');
  });

  void it('turns color off for NO_COLOR and dumb terminals', () => {
    assert.equal(colorDepth({ NO_COLOR: '1', COLORTERM: 'truecolor' }), 'none');
    assert.equal(colorDepth({ TERM: 'dumb', COLORTERM: 'truecolor' }), 'none');
  });
});
