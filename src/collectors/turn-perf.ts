import { MS_PER_SEC } from '../domain/format.ts';
import { asRecord, isFiniteNum, isNullableNum, isRecord, posInt } from '../domain/guards.ts';

const DECODE_MIN_DURATION_MS = 200;
const DECODE_MIN_TOKENS = 16;

/** JSON-serializable per-turn usage folded from `token_count` and turn events; part of the persisted parser state. */
export interface TurnPerfState {
  contextTokens: number | null;
  autoCompactTokens: number | null;
  ttftMs: number | null;
  decodeTokensPerSec: number | null;
  /** Model requests in the current turn; decode speed is only measurable when there was exactly one. */
  turnRequests: number;
  turnOutputTokens: number;
  turnToolCalls: number;
}

export function emptyTurnPerf(): TurnPerfState {
  return {
    contextTokens: null,
    autoCompactTokens: null,
    ttftMs: null,
    decodeTokensPerSec: null,
    turnRequests: 0,
    turnOutputTokens: 0,
    turnToolCalls: 0,
  };
}

const isCount = (value: unknown): value is number => isFiniteNum(value) && Number.isInteger(value) && value >= 0;

/** Parses the persisted perf state; any field of the wrong shape rejects it, so the Rollout is rescanned. */
export function parseTurnPerf(raw: unknown): TurnPerfState | null {
  if (!isRecord(raw)) return null;
  const {
    contextTokens,
    autoCompactTokens,
    ttftMs,
    decodeTokensPerSec,
    turnRequests,
    turnOutputTokens,
    turnToolCalls,
  } = raw;
  if (
    !isNullableNum(contextTokens) ||
    !isNullableNum(autoCompactTokens) ||
    !isNullableNum(ttftMs) ||
    !isNullableNum(decodeTokensPerSec) ||
    !isCount(turnRequests) ||
    !isCount(turnOutputTokens) ||
    !isCount(turnToolCalls)
  ) {
    return null;
  }
  return {
    contextTokens,
    autoCompactTokens,
    ttftMs,
    decodeTokensPerSec,
    turnRequests,
    turnOutputTokens,
    turnToolCalls,
  };
}

/**
 * Folds one `token_count` event. After a compaction the host reports one request with zero input tokens; that is a
 * placeholder, not an empty context, so it clears the reading instead of showing 0%.
 */
export function recordTokenCount(perf: TurnPerfState, payload: Record<string, unknown>): void {
  const info = asRecord(payload.info);
  if (!info) return;
  const limit = posInt(info.auto_compact_token_limit);
  if (limit > 0) perf.autoCompactTokens = limit;
  const last = asRecord(info.last_token_usage);
  if (!last) return;
  const input = posInt(last.input_tokens);
  perf.contextTokens = input > 0 ? input : null;
  if (input === 0) return;
  perf.turnRequests += 1;
  perf.turnOutputTokens += posInt(last.output_tokens);
}

export function recordTurnStart(perf: TurnPerfState): void {
  perf.turnRequests = 0;
  perf.turnOutputTokens = 0;
  perf.turnToolCalls = 0;
}

export function recordToolCall(perf: TurnPerfState): void {
  perf.turnToolCalls += 1;
}

/**
 * Only turns that finish normally report a time to first token; an interrupted turn keeps the previous one.
 * The Rollout carries no per-request timing, so decode speed comes from turns made of a single model request
 * without tools: everything after the first token of such a turn is decoding.
 */
export function recordTurnComplete(perf: TurnPerfState, payload: Record<string, unknown>): void {
  const ttft = payload.time_to_first_token_ms;
  if (!isFiniteNum(ttft) || ttft < 0) return;
  perf.ttftMs = ttft;
  const duration = payload.duration_ms;
  if (perf.turnRequests !== 1 || perf.turnToolCalls > 0 || !isFiniteNum(duration)) return;
  const decodeMs = duration - ttft;
  if (decodeMs >= DECODE_MIN_DURATION_MS && perf.turnOutputTokens >= DECODE_MIN_TOKENS) {
    perf.decodeTokensPerSec = perf.turnOutputTokens / (decodeMs / MS_PER_SEC);
  }
}

/** A compaction rewrites the prompt; its size is unknown until the next request. */
export function resetContextBaseline(perf: TurnPerfState): void {
  perf.contextTokens = null;
}
