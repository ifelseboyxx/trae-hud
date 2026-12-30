export declare function parsePayload(text: string): StatuslinePayload;

export declare const LINE_IDS: readonly ["identity", "usage", "activity", "tools", "skills", "mcps", "agents", "todos"];

export type LineId = (typeof LINE_IDS)[number];

export declare const SEGMENT_IDS: readonly ["model", "git", "duration", "badges", "cost", "perf", "context", "quota"];

export type SegmentId = (typeof SEGMENT_IDS)[number];

export type Segments = Readonly<Record<SegmentId, boolean>>;

export declare const PRESET_IDS: readonly ["full", "compact", "agents", "minimal", "zen", "supplement"];

export type PresetId = (typeof PRESET_IDS)[number];

export declare const MAX_LINES = 4;

export interface HudConfig {
	readonly preset: PresetId;
	readonly lines: readonly LineId[];
	readonly segments: Segments;
	readonly maxAgentChips: number;
	/** Ask TRAE CLI's app server for the credit balance in the background; the only HUD feature that goes online. */
	readonly creditsPolling: boolean;
	readonly creditsTtlSec: number;
}

export declare const DEFAULT_TERM_WIDTH = 120;

export declare const NARROW_WIDTH = 100;

export interface PresetSpec {
	readonly lines: readonly LineId[];
	readonly segments: Segments;
}

export declare const PRESETS: Readonly<Record<PresetId, PresetSpec>>;

export declare function defaultConfig(preset?: PresetId): HudConfig;

export declare function isLineId(value: unknown): value is LineId;

export declare function isSegmentId(value: unknown): value is SegmentId;

export declare function isPresetId(value: unknown): value is PresetId;

export declare function resolveConfig(raw: unknown): HudConfig;

export interface ContextDisplay {
	readonly rawContextWindow: number | null;
	readonly effectiveContextWindow: number | null;
	readonly usedPercentage: number | null;
}

export interface ContextUsageInfo {
	readonly usedPercentage: number | null;
	readonly autoCompactLimitReached: boolean;
}

export interface StatuslinePayload {
	readonly schema_version?: number;
	readonly version?: string;
	readonly session_id?: string;
	readonly session_name?: string;
	readonly cwd?: string;
	readonly workspace?: {
		readonly current_dir?: string;
	} | null;
	readonly model?: {
		readonly id?: string;
		readonly display_name?: string;
	} | null;
	readonly effort?: {
		readonly level?: string;
	} | null;
	readonly permission_mode?: string;
	readonly status?: string;
	readonly context_window?: {
		readonly context_window_size?: number | null;
		readonly used_percentage?: number | null;
	} | null;
	readonly context_display?: ContextDisplay | null;
	readonly context_usage?: ContextUsageInfo | null;
	readonly terminal?: {
		readonly columns?: number | null;
		readonly lines?: number | null;
	} | null;
}

export type ColorDepth = "none" | "ansi256" | "truecolor";

export type ToolStatus = "running" | "completed" | "error";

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

export type TodoStatus = "pending" | "in_progress" | "completed";

export interface TodoItem {
	readonly content: string;
	readonly status: TodoStatus;
}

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
	readonly kind: "read" | "search" | "edit" | "run" | "tool" | "think" | "reply";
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

export type ProgressJob = ProgressJobBase & ({
	readonly state: "queued" | "running";
	readonly endedAtMs: null;
} | {
	readonly state: "success" | "failed" | "timeout" | "timeout_partial" | "cancelled";
	readonly endedAtMs: number;
});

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

export interface FormatOptions {
	readonly colorDepth: ColorDepth;
}

export declare function formatHud(input: HudRenderInput, options?: FormatOptions): string[];
