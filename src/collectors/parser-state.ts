import { dictionary, isArrayOf, isFiniteNum, isNullableNum, isRecord, isRecordOf } from '../domain/guards.ts';
import { sanitizeTerminalLabel, truncateText } from '../domain/text.ts';
import type { AgentEntry, TodoItem, TodoStatus } from '../domain/types.ts';
import { emptyTurnPerf, parseTurnPerf, type TurnPerfState } from './turn-perf.ts';

export const PARSER_STATE_VERSION = 2;

export const MAX_LABEL_LEN = 64;
export const MAX_TARGET_LEN = 40;
export const MAX_TODO_LEN = 120;

const AGENT_STATUSES: readonly unknown[] = ['running', 'completed', 'error'] satisfies AgentEntry['status'][];
const TODO_STATUSES: readonly unknown[] = ['pending', 'in_progress', 'completed'] satisfies TodoStatus[];

/** A started tool call awaiting its output; `todo` calls only update the todo list. */
export type PendingCall =
  | { kind: 'todo'; name: string; input: Record<string, unknown> }
  | { kind: 'tool'; name: string; target: string; startMs: number; mcp: string | null; failed: boolean };

export interface Counter {
  count: number;
  errors: number;
  lastMs: number;
}

interface McpCounter extends Counter {
  lastError: boolean;
}

export interface MutableAgent {
  id: string;
  /** Child thread id, learned from the spawn item; background agents finish through it. */
  threadId: string | null;
  type: string;
  description: string;
  model: string;
  status: AgentEntry['status'];
  background: boolean;
  startMs: number;
  endMs: number | null;
}

/** JSON-serializable parser state, persisted between statusline ticks. */
export interface ParserState {
  v: number;
  startedAtMs: number | null;
  lastMs: number | null;
  pending: Record<string, PendingCall>;
  tools: Record<string, Counter>;
  skills: Record<string, Counter>;
  mcps: Record<string, McpCounter>;
  agents: MutableAgent[];
  todos: TodoItem[];
  taskIds: Record<string, number>;
  compactions: number;
  perf: TurnPerfState;
}

export function emptyParserState(): ParserState {
  return {
    v: PARSER_STATE_VERSION,
    startedAtMs: null,
    lastMs: null,
    pending: dictionary(),
    tools: dictionary(),
    skills: dictionary(),
    mcps: dictionary(),
    agents: [],
    todos: [],
    taskIds: dictionary(),
    compactions: 0,
    perf: emptyTurnPerf(),
  };
}

const isStr = (value: unknown): value is string => typeof value === 'string';
function fitsLabel(value: unknown, max: number): value is string {
  return isStr(value) && value === sanitizeTerminalLabel(value) && truncateText(value, max) === value;
}

const isLabel = (value: unknown): value is string => fitsLabel(value, MAX_LABEL_LEN);

function isPendingCall(value: unknown): value is PendingCall {
  if (!isRecord(value)) return false;
  if (value.kind === 'todo') return isLabel(value.name) && isRecord(value.input);
  return (
    value.kind === 'tool' &&
    fitsLabel(value.name, value.mcp === null ? MAX_LABEL_LEN : 2 * MAX_LABEL_LEN + 1) &&
    fitsLabel(value.target, MAX_TARGET_LEN) &&
    isFiniteNum(value.startMs) &&
    (value.mcp === null || isLabel(value.mcp)) &&
    typeof value.failed === 'boolean'
  );
}

function isCounter(value: unknown): value is Counter {
  return isRecord(value) && isFiniteNum(value.count) && isFiniteNum(value.errors) && isFiniteNum(value.lastMs);
}

function isMcpCounter(value: unknown): value is McpCounter {
  return isRecord(value) && isCounter(value) && typeof value.lastError === 'boolean';
}

function isAgent(value: unknown): value is MutableAgent {
  return (
    isRecord(value) &&
    isStr(value.id) &&
    (value.threadId === null || isStr(value.threadId)) &&
    isLabel(value.type) &&
    isLabel(value.description) &&
    isLabel(value.model) &&
    AGENT_STATUSES.includes(value.status) &&
    typeof value.background === 'boolean' &&
    isFiniteNum(value.startMs) &&
    isNullableNum(value.endMs)
  );
}

function isTodo(value: unknown): value is TodoItem {
  return isRecord(value) && fitsLabel(value.content, MAX_TODO_LEN) && TODO_STATUSES.includes(value.status);
}

/** Parses a cached state from disk; any field of the wrong shape rejects it, so the Rollout is rescanned. */
export function parseParserState(raw: unknown): ParserState | null {
  if (!isRecord(raw) || raw.v !== PARSER_STATE_VERSION) return null;
  const { startedAtMs, lastMs, pending, tools, skills, mcps, agents, todos, taskIds, compactions } = raw;
  const perf = parseTurnPerf(raw.perf);
  if (
    perf === null ||
    !isNullableNum(startedAtMs) ||
    !isNullableNum(lastMs) ||
    !isRecordOf(pending, isPendingCall) ||
    !isRecordOf(tools, isCounter) ||
    !Object.keys(tools).every(isLabel) ||
    !isRecordOf(skills, isCounter) ||
    !Object.keys(skills).every(isLabel) ||
    !isRecordOf(mcps, isMcpCounter) ||
    !Object.keys(mcps).every(isLabel) ||
    !isArrayOf(agents, isAgent) ||
    !isArrayOf(todos, isTodo) ||
    !isRecordOf(taskIds, isFiniteNum) ||
    !isFiniteNum(compactions)
  ) {
    return null;
  }
  return {
    v: PARSER_STATE_VERSION,
    startedAtMs,
    lastMs,
    pending: dictionary(pending),
    tools: dictionary(tools),
    skills: dictionary(skills),
    mcps: dictionary(mcps),
    agents,
    todos,
    taskIds: dictionary(taskIds),
    compactions,
    perf,
  };
}
