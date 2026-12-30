import type { CreditsInfo, GitStatusInfo, RolloutActivity, StatuslinePayload } from '../domain/types.ts';

const MIN = 60_000;

/** Deterministic sample session used by `preview` and render tests. */
export function previewFixture(nowMs: number): {
  readonly data: StatuslinePayload;
  readonly activity: RolloutActivity;
  readonly git: GitStatusInfo;
  readonly credits: CreditsInfo;
} {
  const nowSec = nowMs / 1000;
  return {
    data: {
      schema_version: 1,
      version: '0.223.0',
      session_id: '01a289b3-bce8-7182-b24a-393ccca8e1a9',
      session_name: 'Port the HUD',
      cwd: '/Users/me/work/trae-hud',
      workspace: { current_dir: '/Users/me/work/trae-hud' },
      model: { id: 'DeepSeek-V4.1-Flash', display_name: 'DeepSeek-V4.1-Flash (MAX)' },
      effort: { level: 'xhigh' },
      permission_mode: 'default',
      status: 'Working',
      context_window: { context_window_size: 950_000, used_percentage: 33 },
      context_display: { rawContextWindow: 1_000_000, effectiveContextWindow: 950_000, usedPercentage: 34 },
      context_usage: { usedPercentage: 34, autoCompactLimitReached: false },
      terminal: { columns: 160, lines: 4 },
    },
    activity: {
      running: [{ id: 't9', name: 'Bash', target: 'pnpm verify', startMs: nowMs - 12_000 }],
      completed: [
        { name: 'Read', count: 14, errors: 0, lastMs: nowMs - MIN },
        { name: 'Edit', count: 6, errors: 0, lastMs: nowMs - 2 * MIN },
        { name: 'Grep', count: 5, errors: 0, lastMs: nowMs - 3 * MIN },
        { name: 'Bash', count: 4, errors: 1, lastMs: nowMs - 4 * MIN },
        { name: 'Write', count: 2, errors: 0, lastMs: nowMs - 5 * MIN },
        { name: 'WebFetch', count: 1, errors: 0, lastMs: nowMs - 9 * MIN },
      ],
      skills: [
        { name: 'tdd', count: 2, errors: 0, lastMs: nowMs - 6 * MIN },
        { name: 'codebase-design', count: 1, errors: 0, lastMs: nowMs - 20 * MIN },
      ],
      mcps: [
        { name: 'context7', calls: 3, running: 1, lastError: false, lastMs: nowMs },
        { name: 'github', calls: 2, running: 0, lastError: false, lastMs: nowMs - 8 * MIN },
      ],
      agents: [
        {
          id: 'a1',
          threadId: null,
          type: 'Explore',
          description: 'Map rollout host contract',
          model: '',
          status: 'running',
          background: false,
          startMs: nowMs - 2 * MIN,
          endMs: null,
        },
        {
          id: 'a2',
          threadId: null,
          type: 'general-purpose',
          description: 'Audit settings writer',
          model: '',
          status: 'completed',
          background: false,
          startMs: nowMs - 15 * MIN,
          endMs: nowMs - 9 * MIN,
        },
      ],
      todos: [
        { content: 'Scaffold collectors', status: 'completed' },
        { content: 'Render identity and usage rows', status: 'completed' },
        { content: 'Wire statusline with backup', status: 'in_progress' },
        { content: 'Write README', status: 'pending' },
      ],
      startedAtMs: nowMs - 47 * MIN,
      contextTokens: 340_215,
      autoCompactTokens: 909_040,
      ttftMs: 1_600,
      compactions: 1,
      decodeTokensPerSec: 118.4,
    },
    git: {
      branch: 'main',
      dirty: true,
      changedFiles: 6,
      staged: 2,
      modified: 3,
      deleted: 0,
      renamed: 0,
      untracked: 1,
      conflicted: 0,
      stash: 1,
      ahead: 1,
      behind: 0,
      diffAdded: 503,
      diffDeleted: 149,
    },
    credits: {
      balance: 7_642.25,
      unlimited: false,
      planRemainingPct: 76,
      planEndsAtSec: Math.floor(nowSec + 22 * 86_400 + 7 * 3_600),
      sessionStartBalance: 7_654.65,
      fetchedAtMs: nowMs - MIN,
    },
  };
}
