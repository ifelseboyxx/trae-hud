import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { defaultConfig, LINE_IDS, MAX_LINES, PRESET_IDS } from '../../domain/config.ts';
import type { ColorDepth, HudRenderInput, StatuslinePayload } from '../../domain/types.ts';
import { stripAnsi, visibleLen } from '../ansi.ts';
import { lineBudget } from '../context.ts';
import { formatErrorLine, formatHud } from '../format-hud.ts';
import { previewFixture } from '../preview-fixture.ts';

const NOW = Date.parse('2026-12-03T10:00:00.000Z');

function input(overrides: Partial<HudRenderInput> = {}): HudRenderInput {
  return { ...previewFixture(NOW), config: defaultConfig('full'), termWidth: 120, nowMs: NOW, ...overrides };
}

function render(
  preset: (typeof PRESET_IDS)[number],
  termWidth: number,
  colorDepth: ColorDepth = 'truecolor',
): string[] {
  return formatHud(input({ config: defaultConfig(preset), termWidth }), { colorDepth });
}

function plain(overrides: Partial<HudRenderInput>): string[] {
  return formatHud(input(overrides), { colorDepth: 'none' });
}

function withData(data: Partial<StatuslinePayload>): Pick<HudRenderInput, 'data'> {
  return { data: { ...previewFixture(NOW).data, ...data } };
}

void describe('formatHud', () => {
  void it('never exceeds the line budget for any preset or width', () => {
    for (const preset of PRESET_IDS) {
      for (let width = 40; width <= 220; width += 7) {
        for (const line of render(preset, width)) {
          assert.ok(
            visibleLen(line) <= lineBudget(width),
            `${preset}@${width}: ${visibleLen(line)} cols > ${lineBudget(width)}: ${stripAnsi(line)}`,
          );
        }
      }
    }
  });

  for (const id of LINE_IDS) {
    void it(`keeps the ${id} line inside the actual terminal, even on very narrow panes`, () => {
      const fixture = previewFixture(NOW);
      const activity = {
        ...fixture.activity,
        running: ['Read', 'Edit', 'Bash', 'Write'].map((name) => ({
          id: name,
          name,
          startMs: NOW,
          target: '中文路径'.repeat(6),
        })),
        todos: [{ content: 'Done', status: 'completed' as const }],
      };
      const config = { ...defaultConfig(), lines: [id] };
      for (const termWidth of [180, 60, 40, 25, 21, 20, 16, 7, 2, 1]) {
        const lines = formatHud(input({ activity, config, termWidth }));
        assert.equal(lines.length, termWidth === 1 ? 0 : 1);
        for (const line of lines) {
          assert.ok(visibleLen(line) < termWidth, `${id}@${termWidth}: ${stripAnsi(line)}`);
          if (id === 'tools' && termWidth >= 40) assert.match(stripAnsi(line), /\(\+2 running\)$/);
        }
      }
    });
  }

  for (const [errors, summary, detail] of [
    [0, '✓ Tools (2): Bash ×2', '✓ Bash ×2'],
    [1, '✗ Tools (2, 1 failed): Bash ×2', '✗ Bash ×2 (1 failed)'],
    [2, '✗ Tools (2): Bash ×2', '✗ Bash ×2'],
  ] as const) {
    void it(`reports a failure count of ${errors} for two calls in the summary and tools line`, () => {
      const activity = {
        ...previewFixture(NOW).activity,
        completed: [{ name: 'Bash', count: 2, errors, lastMs: NOW }],
        running: [],
        mcps: [],
        agents: [],
        skills: [],
        todos: [],
      };
      const config = { ...defaultConfig(), lines: ['activity', 'tools'] as const };
      assert.deepEqual(plain({ activity, config }), [summary, detail]);
    });
  }

  void it('keeps every row flush, never blank, and at most four rows', () => {
    for (const preset of PRESET_IDS) {
      for (const width of [40, 80, 120, 200]) {
        const lines = render(preset, width, 'none');
        assert.ok(lines.length <= MAX_LINES, `${preset}@${width}: ${lines.length} rows`);
        for (const line of lines) assert.equal(line, line.trim(), `${preset}@${width}: ${JSON.stringify(line)}`);
      }
    }
  });

  void it('renders the full layout with every module at a wide width', () => {
    const lines = render('full', 220, 'none');
    assert.equal(lines.length, 4);
    assert.equal(
      lines[0],
      '[DeepSeek-V4.1-Flash (MAX) ✦ xhigh] │ trae-hud git:(main ↑1) 6f +503 -149 │ ◷ 47m │ Agents 1/2 │ [cmp:1] │ Credits ~12.4 │ 118.4 token/s · TTFT 1.6s',
    );
    assert.equal(lines[1], 'Context ███░░░░░░░ 34% (340k/1M) │ Plan: 76% left (22d7h) · Balance 7,642');
    assert.match(lines[2] ?? '', /^◐ Tools \(33\): Bash, Read ×14, Edit ×6 \+4 │ ◐ MCPs \(2\): context7, github │/);
    assert.match(lines[3] ?? '', /^◐ Bash: pnpm verify \| ✓ Read ×14 \|/);
  });

  void it('shows no more rows than the host reports it has', () => {
    assert.equal(plain(withData({ terminal: { columns: 120, lines: 2 } })).length, 2);
  });

  void it('degrades git, context and plan detail on narrow panes instead of wrapping', () => {
    const [identity] = render('full', 80, 'none');
    assert.match(identity ?? '', /git:\(main\) 6f │/);
    assert.equal(render('full', 44, 'none')[1], 'Context ███░░░░░░░ 34% │ Plan: 76% left');
  });

  void it('folds context and the plan into the single zen row', () => {
    const lines = render('zen', 160, 'none');
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? '', /Ctx 34% │ Plan 76%$/);
  });

  void it('hides plan, balance and the session estimate without credits data', () => {
    const [identity, usage] = plain({ credits: null, termWidth: 220 });
    assert.doesNotMatch(identity ?? '', /Credits/);
    assert.equal(usage, 'Context ███░░░░░░░ 34% (340k/1M)');
  });

  void it('shows the balance alone when the account has no plan, and unlimited credits as such', () => {
    const credits = previewFixture(NOW).credits;
    assert.equal(
      plain({ credits: { ...credits, planRemainingPct: null } })[1],
      'Context ███░░░░░░░ 34% (340k/1M) │ Balance 7,642',
    );
    assert.match(
      plain({ credits: { ...credits, planRemainingPct: null, unlimited: true } })[1] ?? '',
      /Credits unlimited$/,
    );
  });

  void it('switches the capacity to the auto-compact limit near it', () => {
    const activity = { ...previewFixture(NOW).activity, contextTokens: 760_000 };
    const data = withData({
      context_display: { rawContextWindow: 1_000_000, effectiveContextWindow: 950_000, usedPercentage: 76 },
    });
    assert.match(plain({ ...data, activity })[1] ?? '', /^Context ████████░░ 76% compact \(760k\/909k\) │/);
  });

  void it('follows the host percentage and falls back to the legacy context window', () => {
    const data = withData({
      context_display: null,
      context_window: { context_window_size: 200_000, used_percentage: 12 },
    });
    assert.match(plain({ ...data, activity: null })[1] ?? '', /^Context █░░░░░░░░░ 12% \(24k\/200k\)/);
  });

  void it('badges a permission bypass', () => {
    const [identity] = plain({ ...withData({ permission_mode: 'bypass_permissions' }), termWidth: 220 });
    assert.match(identity ?? '', /│ ⏵⏵ YOLO │ Agents 1\/2 │/);
  });

  void it('stays quiet without a Rollout, git or credits before the first turn', () => {
    const data: StatuslinePayload = {
      model: { id: 'DeepSeek-V4.1-Flash', display_name: 'DeepSeek-V4.1-Flash' },
      context_display: { rawContextWindow: 1_000_000, effectiveContextWindow: 950_000, usedPercentage: 0 },
    };
    const lines = plain({ data, activity: null, git: null, credits: null });
    assert.deepEqual(lines, ['[DeepSeek-V4.1-Flash]', 'Context ░░░░░░░░░░ 0% (0/1M)']);
  });

  void it('emits no escape sequences when color is off', () => {
    for (const line of render('full', 120, 'none')) assert.doesNotMatch(line, new RegExp(String.fromCharCode(0x1b)));
  });

  void it('draws the brackets in palette green and the model in the theme model color', () => {
    const [identity = ''] = render('full', 120, 'truecolor');
    assert.ok(identity.startsWith('\u001b[32m[\u001b[38;2;246;226;183m'), JSON.stringify(identity.slice(0, 40)));
  });

  void it('fills the context bar green while healthy, yellow from half full, red from 80%', () => {
    const fills = [34, 50, 80].map((pct) => {
      const data = withData({
        context_display: { rawContextWindow: 100_000, effectiveContextWindow: 95_000, usedPercentage: pct },
      });
      const usage = formatHud(input({ ...data, activity: null }), { colorDepth: 'truecolor' })[1];
      return /Context\S* (\S+?)█/.exec(usage ?? '')?.[1];
    });
    assert.deepEqual(fills, ['\u001b[32m', '\u001b[33m', '\u001b[31m']);
  });

  void it('sanitizes and shortens a render failure into one row', () => {
    assert.equal(formatErrorLine(new Error('bad\u001b[31m input')), 'trae-hud: bad input');
  });
});
