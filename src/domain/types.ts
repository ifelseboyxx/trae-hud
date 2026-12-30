import type { HudConfig } from './config.ts';

/** `context_display`: the host's own footer percentage, measured against the raw context window. */
export interface ContextDisplay {
  readonly rawContextWindow: number | null;
  readonly effectiveContextWindow: number | null;
  readonly usedPercentage: number | null;
}

/** `context_usage`: the host's latest context measurement, including whether auto-compaction is due. */
export interface ContextUsageInfo {
  readonly usedPercentage: number | null;
  readonly autoCompactLimitReached: boolean;
}

/** TRAE CLI Statusline Payload (Command provider stdin, schema v1); only the fields the HUD reads. */
export interface StatuslinePayload {
  readonly schema_version?: number;
  readonly version?: string;
  readonly session_id?: string;
  readonly session_name?: string;
  readonly cwd?: string;
  readonly workspace?: { readonly current_dir?: string } | null;
  readonly model?: { readonly id?: string; readonly display_name?: string } | null;
  readonly effort?: { readonly level?: string } | null;
  readonly permission_mode?: string;
  readonly status?: string;
  readonly context_window?: {
    readonly context_window_size?: number | null;
    readonly used_percentage?: number | null;
  } | null;
  readonly context_display?: ContextDisplay | null;
  readonly context_usage?: ContextUsageInfo | null;
  readonly terminal?: { readonly columns?: number | null; readonly lines?: number | null } | null;
}

/** How many colors the terminal shows: none, the xterm 256-color palette, or 24-bit truecolor. */
export type ColorDepth = 'none' | 'ansi256' | 'truecolor';

export type ToolStatus = 'running' | 'completed' | 'error';

export interface RunningTool {
  readonly id: string;
  readonly name: string;
  readonly target: string;
  readonly startMs: number;
}

export interface CountEntry {
  readonly name: string;
  readonly count: number;
  readonly errors: number;
  readonly lastMs: number;
}

export interface McpServerEntry {
  readonly name: string;
  readonly calls: number;
  readonly running: number;
  readonly lastError: boolean;
  readonly lastMs: number;
}

export interface AgentEntry {
  readonly id: string;
  /** The subagent's own thread, once the Rollout names it. */
  readonly threadId: string | null;
  readonly type: string;
  readonly description: string;
  readonly model: string;
  readonly status: ToolStatus;
  readonly background: boolean;
  readonly startMs: number;
  readonly endMs: number | null;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  readonly content: string;
  readonly status: TodoStatus;
}

/** Everything the Rollout scan contributes to the HUD. */
export interface RolloutActivity {
  readonly running: readonly RunningTool[];
  readonly completed: readonly CountEntry[];
  readonly skills: readonly CountEntry[];
  readonly mcps: readonly McpServerEntry[];
  readonly agents: readonly AgentEntry[];
  readonly todos: readonly TodoItem[];
  /** Session start from the Rollout header. */
  readonly startedAtMs: number | null;
  /** Prompt size of the latest main-thread request. */
  readonly contextTokens: number | null;
  /** Token count at which TRAE CLI compacts the thread. */
  readonly autoCompactTokens: number | null;
  /** Time to first token of the latest completed turn. */
  readonly ttftMs: number | null;
  readonly compactions: number;
  /** Decode speed of the latest main-thread answer (visible output tokens over the message's streaming time). */
  readonly decodeTokensPerSec: number | null;
}

/**
 * The account's credit state as TRAE CLI's app server last reported it, plus the balance seen when the current
 * session started so the session's spend can be estimated.
 */
export interface CreditsInfo {
  readonly balance: number | null;
  readonly unlimited: boolean;
  /** Remaining share of the personal plan's current period, `null` when no plan is active. */
  readonly planRemainingPct: number | null;
  readonly planEndsAtSec: number | null;
  /** Balance at the session's first observation; the spend estimate is this minus the current balance. */
  readonly sessionStartBalance: number | null;
  readonly fetchedAtMs: number;
}

export interface GitStatusInfo {
  readonly branch: string;
  readonly dirty: boolean;
  readonly changedFiles: number;
  readonly staged: number;
  readonly modified: number;
  readonly deleted: number;
  readonly renamed: number;
  readonly untracked: number;
  readonly conflicted: number;
  readonly stash: number;
  readonly ahead: number;
  readonly behind: number;
  readonly diffAdded: number;
  readonly diffDeleted: number;
}

export interface ProgressAction {
  readonly kind: 'read' | 'search' | 'edit' | 'run' | 'tool' | 'think' | 'reply';
  readonly target: string;
}

export interface ProgressJobBase {
  readonly name: string;
  readonly title: string;
  readonly startedAtMs: number;
  /** Last sign of life from the agent. */
  readonly lastAtMs: number;
  readonly action: ProgressAction | null;
  readonly steps: number;
  readonly reason: string;
}

export type ProgressJob = ProgressJobBase &
  (
    | { readonly state: 'queued' | 'running'; readonly endedAtMs: null }
    | {
        readonly state: 'success' | 'failed' | 'timeout' | 'timeout_partial' | 'cancelled';
        readonly endedAtMs: number;
      }
  );

/** One Agent Progress v1 file: the jobs of a single dispatch. */
export interface ProgressFile {
  readonly pid: number;
  /** Dispatching client, or an empty string when the writer could not tell. */
  readonly caller: string;
  readonly sessionId: string | undefined;
  readonly cwd: string;
  readonly closedAtMs: number | null;
  readonly jobs: readonly ProgressJob[];
}

export interface ProgressRun extends ProgressFile {
  readonly isDispatcherAlive: boolean;
}

/** Everything one render pass reads; built by the collectors, consumed by the pure render layer. */
export interface HudRenderInput {
  readonly data: StatuslinePayload;
  readonly config: HudConfig;
  readonly activity: RolloutActivity | null;
  readonly git: GitStatusInfo | null;
  readonly credits: CreditsInfo | null;
  readonly agentProgress?: readonly ProgressRun[];
  readonly termWidth: number;
  readonly nowMs: number;
}
