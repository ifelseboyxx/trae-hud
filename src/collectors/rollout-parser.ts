import { asRecord, dictionary, isRecord, nonEmptyStr } from '../domain/guards.ts';
import { sanitizeTerminalLabel, truncateText } from '../domain/text.ts';
import type { CountEntry, RolloutActivity, RunningTool } from '../domain/types.ts';
import { type Counter, MAX_LABEL_LEN, MAX_TARGET_LEN, type ParserState } from './parser-state.ts';
import { applyTodoCall, TODO_TOOLS } from './rollout-todos.ts';
import {
  recordTokenCount,
  recordToolCall,
  recordTurnComplete,
  recordTurnStart,
  resetContextBaseline,
} from './turn-perf.ts';

const MAX_PENDING = 64;
const MAX_NAMES = 64;
const MAX_AGENTS = 20;
const MCP_TOOL_RE = /^mcp__(.+?)__(.+)$/;
// The host's own default when an Agent call names no subagent_type.
const DEFAULT_AGENT_TYPE = 'general-purpose';
// A tool interrupted by Esc or a declined approval reports this in place of its output.
const ABORTED_OUTPUT_RE = /^aborted by user\b/;

type Entry = Record<string, unknown>;

function label(value: unknown, max: number = MAX_LABEL_LEN): string {
  return typeof value === 'string' ? truncateText(sanitizeTerminalLabel(value), max) : '';
}

function baseName(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).pop() ?? filePath;
}

function toolTarget(name: string, input: Entry): string {
  switch (name) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return label(baseName(nonEmptyStr(input.file_path) ?? nonEmptyStr(input.notebook_path) ?? ''), MAX_TARGET_LEN);
    case 'Grep':
    case 'Glob':
      return label(input.pattern, MAX_TARGET_LEN);
    case 'Bash':
      return label(input.command, MAX_TARGET_LEN);
    case 'WebFetch': {
      const url = nonEmptyStr(input.url);
      if (url === undefined) return '';
      try {
        return label(new URL(url).hostname, MAX_TARGET_LEN);
      } catch {
        return '';
      }
    }
    case 'WebSearch':
      return label(input.query, MAX_TARGET_LEN);
    default:
      return '';
  }
}

function capRecord<T extends { lastMs: number }>(record: Record<string, T>, max: number): void {
  const keys = Object.keys(record);
  if (keys.length <= max) return;
  keys.sort((a, b) => (record[a]?.lastMs ?? 0) - (record[b]?.lastMs ?? 0));
  for (const key of keys.slice(0, keys.length - max)) delete record[key];
}

function bump<T extends Counter>(record: Record<string, T>, key: string, atMs: number, init: () => T): T {
  const entry = record[key] ?? init();
  entry.count += 1;
  entry.lastMs = atMs;
  record[key] = entry;
  capRecord(record, MAX_NAMES);
  return entry;
}

function newCounter(atMs: number): Counter {
  return { count: 0, errors: 0, lastMs: atMs };
}

function parseTimeMs(raw: unknown): number | null {
  const ms = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(ms) ? ms : null;
}

function parseArguments(raw: unknown): Entry {
  if (typeof raw !== 'string') return asRecord(raw) ?? {};
  try {
    return asRecord(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}

function agentStart(state: ParserState, id: string, input: Entry, atMs: number): void {
  state.agents.push({
    id,
    threadId: null,
    type: label(input.subagent_type) || DEFAULT_AGENT_TYPE,
    description: label(input.description),
    model: label(input.model),
    status: 'running',
    background: input.run_in_background === true,
    startMs: atMs,
    endMs: null,
  });
  if (state.agents.length > MAX_AGENTS) state.agents.splice(0, state.agents.length - MAX_AGENTS);
}

function toolStart(state: ParserState, payload: Entry, atMs: number): void {
  const id = nonEmptyStr(payload.call_id);
  const name = nonEmptyStr(payload.name);
  if (id === undefined || name === undefined) return;
  const input = parseArguments(payload.arguments);
  if (name === 'Agent') {
    agentStart(state, id, input, atMs);
    return;
  }
  if (name === 'Skill') {
    const skill = label(input.skill);
    if (skill.length > 0) bump(state.skills, skill, atMs, () => newCounter(atMs));
    return;
  }
  if (TODO_TOOLS.has(name)) {
    state.pending[id] = { kind: 'todo', name, input };
  } else {
    const mcp = MCP_TOOL_RE.exec(name);
    const server = mcp ? label(mcp[1]) : null;
    const displayName = mcp ? `${server}:${label(mcp[2])}` : label(name);
    state.pending[id] = {
      kind: 'tool',
      name: displayName,
      target: toolTarget(name, input),
      startMs: atMs,
      mcp: server,
      failed: false,
    };
  }
  const ids = Object.keys(state.pending);
  for (const stale of ids.slice(0, Math.max(0, ids.length - MAX_PENDING))) delete state.pending[stale];
}

function toolEnd(state: ParserState, payload: Entry, atMs: number): void {
  const id = nonEmptyStr(payload.call_id);
  if (id === undefined) return;
  const output = typeof payload.output === 'string' ? payload.output : '';
  const aborted = ABORTED_OUTPUT_RE.test(output);
  const pending = state.pending[id];
  if (pending === undefined) {
    const agent = state.agents.find((a) => a.id === id);
    // A background agent's call returns at once; it finishes through its completion notification.
    if (agent !== undefined && (!agent.background || aborted)) {
      agent.status = aborted ? 'error' : 'completed';
      agent.endMs = atMs;
    }
    return;
  }
  delete state.pending[id];
  if (pending.kind === 'todo') {
    if (!aborted) applyTodoCall(state, pending.name, pending.input, output);
    return;
  }
  const failed = pending.failed || aborted;
  if (pending.mcp !== null) {
    const server = bump(state.mcps, pending.mcp, atMs, () => ({ ...newCounter(atMs), lastError: false }));
    server.lastError = failed;
    if (failed) server.errors += 1;
    return;
  }
  const counter = bump(state.tools, pending.name, atMs, () => newCounter(atMs));
  if (failed) counter.errors += 1;
}

/** `item_completed` carries execution results the tool output does not state plainly. */
function itemCompleted(state: ParserState, payload: Entry, atMs: number): void {
  const item = asRecord(payload.item);
  if (!item) return;
  switch (item.type) {
    case 'CommandExecution': {
      const pending = state.pending[nonEmptyStr(item.id) ?? ''];
      if (pending?.kind === 'tool' && item.status === 'failed') pending.failed = true;
      return;
    }
    case 'CollabAgentToolCall': {
      const agent = state.agents.find((a) => a.id === item.id);
      const thread: unknown = Array.isArray(item.receiver_thread_ids) ? item.receiver_thread_ids[0] : undefined;
      if (agent !== undefined && typeof thread === 'string') agent.threadId = thread;
      return;
    }
    case 'UserMessage': {
      // A skill the user names with `$name` arrives as a content part; only the model's own use is a `Skill` call.
      const parts: unknown[] = Array.isArray(item.content) ? item.content : [];
      for (const part of parts) {
        const skill = asRecord(part);
        const name = skill?.type === 'skill' ? label(skill.name) : '';
        if (name.length > 0) bump(state.skills, name, atMs, () => newCounter(atMs));
      }
      return;
    }
    case 'TaskNotification': {
      const completion = asRecord(asRecord(item.task_notification)?.completion);
      const agent = state.agents.find((a) => a.threadId !== null && a.threadId === completion?.childThreadId);
      if (agent === undefined || agent.status !== 'running') return;
      agent.status = completion?.status === 'completed' ? 'completed' : 'error';
      agent.endMs = atMs;
      return;
    }
    default:
      return;
  }
}

function eventMsg(state: ParserState, payload: Entry, atMs: number): void {
  switch (payload.type) {
    case 'token_count':
      recordTokenCount(state.perf, payload);
      return;
    case 'task_started':
      recordTurnStart(state.perf);
      state.pending = dictionary();
      return;
    case 'turn_aborted':
      // An interrupted turn leaves nothing running.
      state.pending = dictionary();
      return;
    case 'task_complete':
      recordTurnComplete(state.perf, payload);
      state.pending = dictionary();
      return;
    case 'item_completed':
      itemCompleted(state, payload, atMs);
      return;
    default:
      return;
  }
}

function responseItem(state: ParserState, payload: Entry, atMs: number): void {
  if (payload.type === 'function_call') {
    recordToolCall(state.perf);
    toolStart(state, payload, atMs);
  } else if (payload.type === 'function_call_output') toolEnd(state, payload, atMs);
}

/** Folds Rollout JSONL lines into `ParserState`. Mutates `state` in place. */
export class RolloutParser {
  readonly state: ParserState;
  private readonly nowMs: number;

  constructor(state: ParserState, nowMs: number) {
    this.state = state;
    this.nowMs = nowMs;
  }

  line(raw: string): void {
    if (raw.trim().length === 0) return;
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isRecord(entry) || typeof entry.type !== 'string') return;
    const state = this.state;
    // Batched records omit their own timestamp; they belong to the moment of the record before them.
    const atMs = parseTimeMs(entry.timestamp) ?? state.lastMs ?? this.nowMs;
    state.lastMs = atMs;
    const payload = asRecord(entry.payload) ?? {};
    switch (entry.type) {
      case 'session_meta':
        state.startedAtMs ??= parseTimeMs(payload.timestamp) ?? atMs;
        return;
      case 'compacted':
        state.compactions += 1;
        resetContextBaseline(state.perf);
        return;
      case 'event_msg':
        eventMsg(state, payload, atMs);
        return;
      case 'response_item':
        responseItem(state, payload, atMs);
        return;
      default:
        return;
    }
  }
}

function toCountEntries(record: Record<string, Counter>): CountEntry[] {
  return Object.entries(record)
    .map(([name, c]) => ({ name, count: c.count, errors: c.errors, lastMs: c.lastMs }))
    .sort((a, b) => b.lastMs - a.lastMs);
}

/** Read-only projection of parser state for the render layer. */
export function toActivity(state: ParserState): RolloutActivity {
  const running: RunningTool[] = [];
  const runningByServer = new Map<string, number>();
  for (const [id, call] of Object.entries(state.pending)) {
    if (call.kind === 'todo') continue;
    if (call.mcp !== null) runningByServer.set(call.mcp, (runningByServer.get(call.mcp) ?? 0) + 1);
    else running.push({ id, name: call.name, target: call.target, startMs: call.startMs });
  }
  const mcpNames = new Set([...Object.keys(state.mcps), ...runningByServer.keys()]);
  const mcps = [...mcpNames]
    .map((name) => {
      const c = state.mcps[name];
      return {
        name,
        calls: c?.count ?? 0,
        running: runningByServer.get(name) ?? 0,
        lastError: c?.lastError ?? false,
        lastMs: c?.lastMs ?? Number.MAX_SAFE_INTEGER,
      };
    })
    .sort((a, b) => b.lastMs - a.lastMs);

  return {
    running: running.sort((a, b) => b.startMs - a.startMs),
    completed: toCountEntries(state.tools),
    skills: toCountEntries(state.skills),
    mcps,
    agents: state.agents.map(({ threadId: _threadId, ...agent }) => agent),
    todos: state.todos,
    startedAtMs: state.startedAtMs,
    contextTokens: state.perf.contextTokens,
    autoCompactTokens: state.perf.autoCompactTokens,
    ttftMs: state.perf.ttftMs,
    compactions: state.compactions,
    decodeTokensPerSec: state.perf.decodeTokensPerSec,
  };
}
