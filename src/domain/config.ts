import { isFiniteNum, isRecord } from './guards.ts';

export const LINE_IDS = ['identity', 'usage', 'activity', 'tools', 'skills', 'mcps', 'agents', 'todos'] as const;
export type LineId = (typeof LINE_IDS)[number];

export const SEGMENT_IDS = ['model', 'git', 'duration', 'badges', 'cost', 'perf', 'context', 'quota'] as const;
export type SegmentId = (typeof SEGMENT_IDS)[number];
export type Segments = Readonly<Record<SegmentId, boolean>>;

export const PRESET_IDS = ['full', 'compact', 'agents', 'minimal', 'zen', 'supplement'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

/** The Command provider's UI tree output shows at most four footer rows. */
export const MAX_LINES = 4;

export interface HudConfig {
  readonly preset: PresetId;
  readonly lines: readonly LineId[];
  readonly segments: Segments;
  readonly maxAgentChips: number;
  /** Ask TRAE CLI's app server for the credit balance in the background; the only HUD feature that goes online. */
  readonly creditsPolling: boolean;
  readonly creditsTtlSec: number;
}

/** Fallback width when neither the host nor the terminal reports one. */
export const DEFAULT_TERM_WIDTH = 120;

/** Below this width git flags and context capacity degrade. */
export const NARROW_WIDTH = 100;

const ALL_SEGMENTS: Segments = {
  model: true,
  git: true,
  duration: true,
  badges: true,
  cost: true,
  perf: true,
  context: true,
  quota: true,
};

const CORE_SEGMENTS: Segments = {
  ...ALL_SEGMENTS,
  duration: false,
  badges: false,
  cost: false,
  perf: false,
};

export interface PresetSpec {
  readonly lines: readonly LineId[];
  readonly segments: Segments;
}

// TRAE CLI's built-in footer already shows model and context, so companion surfaces can leave them out.
const SUPPLEMENT_SEGMENTS: Segments = { ...ALL_SEGMENTS, model: false, context: false };

export const PRESETS: Readonly<Record<PresetId, PresetSpec>> = {
  full: { lines: ['identity', 'usage', 'activity', 'tools'], segments: ALL_SEGMENTS },
  compact: { lines: ['identity', 'usage', 'activity'], segments: ALL_SEGMENTS },
  agents: { lines: ['identity', 'usage', 'agents', 'tools'], segments: ALL_SEGMENTS },
  minimal: { lines: ['identity', 'usage'], segments: CORE_SEGMENTS },
  zen: { lines: ['identity'], segments: CORE_SEGMENTS },
  supplement: { lines: ['identity', 'usage', 'activity', 'tools'], segments: SUPPLEMENT_SEGMENTS },
};

const DEFAULT_MAX_AGENT_CHIPS = 8;
const MAX_AGENT_CHIPS_LIMIT = 20;
const DEFAULT_CREDITS_TTL_SEC = 300;
// Each refresh starts a TRAE CLI app server process, so the floor keeps polling cheap.
const MIN_CREDITS_TTL_SEC = 60;
const MAX_CREDITS_TTL_SEC = 3_600;

export function defaultConfig(preset: PresetId = 'full'): HudConfig {
  const spec = PRESETS[preset];
  return {
    preset,
    lines: spec.lines,
    segments: spec.segments,
    maxAgentChips: DEFAULT_MAX_AGENT_CHIPS,
    creditsPolling: true,
    creditsTtlSec: DEFAULT_CREDITS_TTL_SEC,
  };
}

function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

export function isLineId(value: unknown): value is LineId {
  return isOneOf(LINE_IDS, value);
}

export function isSegmentId(value: unknown): value is SegmentId {
  return isOneOf(SEGMENT_IDS, value);
}

export function isPresetId(value: unknown): value is PresetId {
  return isOneOf(PRESET_IDS, value);
}

/** Tolerant parse: unknown keys and invalid values fall back to the preset defaults. */
export function resolveConfig(raw: unknown): HudConfig {
  if (!isRecord(raw)) return defaultConfig();
  const base = defaultConfig(isPresetId(raw.preset) ? raw.preset : 'full');

  const lines = Array.isArray(raw.lines) ? [...new Set(raw.lines.filter(isLineId))].slice(0, MAX_LINES) : base.lines;

  const segments: Record<SegmentId, boolean> = { ...base.segments };
  if (isRecord(raw.segments)) {
    for (const [key, value] of Object.entries(raw.segments)) {
      if (isSegmentId(key) && typeof value === 'boolean') segments[key] = value;
    }
  }

  const chips = raw.maxAgentChips;
  const ttl = raw.creditsTtlSec;
  return {
    preset: base.preset,
    lines,
    segments,
    maxAgentChips:
      isFiniteNum(chips) && Number.isInteger(chips) && chips >= 0 && chips <= MAX_AGENT_CHIPS_LIMIT
        ? chips
        : base.maxAgentChips,
    creditsPolling: typeof raw.creditsPolling === 'boolean' ? raw.creditsPolling : base.creditsPolling,
    creditsTtlSec:
      isFiniteNum(ttl) && Number.isInteger(ttl) && ttl >= MIN_CREDITS_TTL_SEC && ttl <= MAX_CREDITS_TTL_SEC
        ? ttl
        : base.creditsTtlSec,
  };
}
