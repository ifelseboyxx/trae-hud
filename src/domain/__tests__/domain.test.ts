import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveConfig } from '../config.ts';
import { fmtBalance, fmtCountdown, fmtCredits, fmtDuration, fmtLatencyMs, fmtTokens } from '../format.ts';
import { normalizeEffort, shortModelName } from '../model.ts';
import { estimateSessionSpend, formatRemainingPct, resolvePlan } from '../quota.ts';
import { sanitizeTerminalLabel } from '../text.ts';
import type { CreditsInfo } from '../types.ts';

const NOW_SEC = 1_800_000_000;

function credits(overrides: Partial<CreditsInfo>): CreditsInfo {
  return {
    balance: 7_654.65,
    unlimited: false,
    planRemainingPct: 76,
    planEndsAtSec: NOW_SEC + 3600,
    sessionStartBalance: 7_660,
    fetchedAtMs: NOW_SEC * 1000,
    ...overrides,
  };
}

void describe('plan and credits', () => {
  void it('shows what is left of the plan and the time until it ends', () => {
    assert.deepEqual(resolvePlan(credits({}), NOW_SEC), { remainingPct: 76, remainingSec: 3600 });
    assert.deepEqual(resolvePlan(credits({ planEndsAtSec: NOW_SEC - 10 }), NOW_SEC), {
      remainingPct: 76,
      remainingSec: 0,
    });
    assert.equal(resolvePlan(credits({ planRemainingPct: null }), NOW_SEC), null);
  });

  void it('estimates the session spend from the balance drop and never reports a negative spend', () => {
    assert.equal(estimateSessionSpend(credits({}))?.toFixed(2), '5.35');
    assert.equal(estimateSessionSpend(credits({ sessionStartBalance: 7_000 })), 0);
    assert.equal(estimateSessionSpend(credits({ sessionStartBalance: null })), null);
    assert.equal(estimateSessionSpend(credits({ unlimited: true })), null);
  });

  void it('formats edge percentages honestly', () => {
    assert.equal(formatRemainingPct(100).text, '100%');
    assert.equal(formatRemainingPct(99.4).text, '99%');
    assert.equal(formatRemainingPct(0.3).text, '<1%');
  });
});

void describe('formatting', () => {
  void it('formats durations, countdowns and token counts', () => {
    assert.deepEqual([fmtDuration(45), fmtDuration(720), fmtDuration(3900)], ['45s', '12m', '1h 5m']);
    assert.deepEqual([fmtCountdown(600), fmtCountdown(11_640), fmtCountdown(367_200)], ['10m', '3h14m', '4d6h']);
    assert.deepEqual(
      [fmtTokens(812), fmtTokens(68_006), fmtTokens(1_000_000), fmtTokens(1_500_000)],
      ['812', '68k', '1M', '1.5M'],
    );
  });

  void it('formats a balance as whole credits with separators', () => {
    assert.deepEqual([fmtBalance(7_654.65), fmtBalance(999), fmtBalance(1_234_567)], ['7,654', '999', '1,234,567']);
  });

  void it('formats credits at two decimals without trailing zeros', () => {
    assert.deepEqual(
      [fmtCredits(12.4), fmtCredits(0.93), fmtCredits(0.9300000000000002), fmtCredits(0)],
      ['12.4', '0.93', '0.93', '0'],
    );
  });
});

void describe('model identity', () => {
  void it('uses the host display name and falls back to the model id', () => {
    assert.equal(
      shortModelName({ model: { id: 'DeepSeek-V4.1-Flash', display_name: ' DeepSeek-V4.1-Flash   (MAX) ' } }),
      'DeepSeek-V4.1-Flash (MAX)',
    );
    assert.equal(shortModelName({ model: { id: 'deepseek-v4.1-flash' } }), 'deepseek-v4.1-flash');
  });

  void it('keeps whole graphemes in the display name and fallback ID at the length limit', () => {
    const prefix = 'a'.repeat(31);
    const name = `${prefix}\u{20000}`;
    assert.equal(shortModelName({ model: { display_name: name } }), name);
    assert.equal(shortModelName({ model: { id: name, display_name: '\u001b[31m' } }), name);
    assert.equal(shortModelName({ model: { id: `${name}x` } }), `${prefix}…`);
  });

  void it('accepts every host effort level and rejects others', () => {
    assert.deepEqual(['minimal', 'Low', 'medium', 'high', 'XHigh', 'max', 'ultra'].map(normalizeEffort), [
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultra',
    ]);
    assert.equal(normalizeEffort('turbo'), null);
  });
});

void describe('config', () => {
  void it('drops invalid values and keeps valid overrides', () => {
    const config = resolveConfig({
      preset: 'minimal',
      lines: ['identity', 'bogus', 'identity', 'todos'],
      segments: { cost: false, nope: true },
      maxAgentChips: 99,
    });
    assert.equal(config.preset, 'minimal');
    assert.deepEqual(config.lines, ['identity', 'todos']);
    assert.equal(config.segments.cost, false);
    assert.equal(config.maxAgentChips, 8);
    assert.equal(resolveConfig('garbage').preset, 'full');
  });

  void it('keeps only the first four lines the host can show', () => {
    assert.deepEqual(resolveConfig({ lines: ['identity', 'usage', 'activity', 'tools', 'todos'] }).lines, [
      'identity',
      'usage',
      'activity',
      'tools',
    ]);
  });

  void it('accepts a credits refresh interval only within its range', () => {
    assert.equal(resolveConfig({ creditsTtlSec: 120 }).creditsTtlSec, 120);
    assert.equal(resolveConfig({ creditsTtlSec: 5 }).creditsTtlSec, 300);
    assert.equal(resolveConfig({ creditsPolling: false }).creditsPolling, false);
  });
});

void describe('sanitizeTerminalLabel', () => {
  void it('strips CSI, OSC, C1 and bidi controls', () => {
    const esc = String.fromCharCode(0x1b);
    const raw = `a${esc}[31mb${esc}]8;;http://evil${esc}\\c‮d\u009b2Je\n f`;
    assert.equal(sanitizeTerminalLabel(raw), 'abcde f');
  });

  void it('strips zero-width and other invisible format characters but keeps visible text', () => {
    assert.equal(sanitizeTerminalLabel('café 日本 ✓'), 'café 日本 ✓');
    for (const ch of ['\u200b', '\u200c', '\u200d', '\u2060', '\u00ad', '\ufeff', '\u180e', '\u{e0001}']) {
      const code = `U+${ch.codePointAt(0)?.toString(16)}`;
      assert.equal(sanitizeTerminalLabel(`r${ch}m -rf`), 'rm -rf', code);
    }
  });
});

void describe('fmtLatencyMs', () => {
  void it('formats milliseconds, seconds, and minutes compactly', () => {
    assert.deepEqual([0.2, 831, 1_000, 1_640, 59_900, 125_000].map(fmtLatencyMs), [
      '1ms',
      '831ms',
      '1s',
      '1.6s',
      '59.9s',
      '2m5s',
    ]);
  });
});
