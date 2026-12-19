import { nonEmptyStr } from './guards.ts';
import { sanitizeTerminalLabel, truncateText } from './text.ts';
import type { StatuslinePayload } from './types.ts';

const EFFORT_TIERS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type EffortTier = (typeof EFFORT_TIERS)[number];

export interface ModelIdentity {
  readonly name: string;
  readonly effort: EffortTier | null;
}

const MAX_NAME_LEN = 32;

/** The host's display name (`DeepSeek-V4.1-Flash (MAX)`), falling back to the model id. */
export function shortModelName(data: StatuslinePayload): string {
  const display = sanitizeTerminalLabel(nonEmptyStr(data.model?.display_name) ?? '');
  const name = display.length > 0 ? display : sanitizeTerminalLabel(nonEmptyStr(data.model?.id) ?? '');
  return truncateText(name, MAX_NAME_LEN);
}

export function normalizeEffort(raw: unknown): EffortTier | null {
  const value = nonEmptyStr(raw)?.trim().toLowerCase();
  if (value === undefined) return null;
  return (EFFORT_TIERS as readonly string[]).includes(value) ? (value as EffortTier) : null;
}

export function resolveModelIdentity(data: StatuslinePayload): ModelIdentity {
  return { name: shortModelName(data), effort: normalizeEffort(data.effort?.level) };
}
