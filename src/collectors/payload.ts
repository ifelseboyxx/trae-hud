import { asRecord, isFiniteNum, nonEmptyStr } from '../domain/guards.ts';
import type { ContextDisplay, ContextUsageInfo, StatuslinePayload } from '../domain/types.ts';

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function num(value: unknown): number | null {
  return isFiniteNum(value) ? value : null;
}

function contextDisplay(value: unknown): ContextDisplay | null {
  const d = asRecord(value);
  if (!d) return null;
  return {
    rawContextWindow: num(d.rawContextWindow),
    effectiveContextWindow: num(d.effectiveContextWindow),
    usedPercentage: num(d.usedPercentage),
  };
}

function contextUsage(value: unknown): ContextUsageInfo | null {
  const u = asRecord(value);
  if (!u) return null;
  return { usedPercentage: num(u.usedPercentage), autoCompactLimitReached: u.autoCompactLimitReached === true };
}

/** The project a frame belongs to: the workspace directory, falling back to the process cwd. */
export function projectDirOf(data: StatuslinePayload): string | undefined {
  return nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd);
}

/** Projects the untrusted Statusline Payload JSON onto `StatuslinePayload`, dropping anything with the wrong type. */
export function parsePayload(text: string): StatuslinePayload {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  const d = asRecord(raw);
  if (!d) return {};
  const workspace = asRecord(d.workspace);
  const model = asRecord(d.model);
  const effort = asRecord(d.effort);
  const ctx = asRecord(d.context_window);
  const terminal = asRecord(d.terminal);
  return {
    schema_version: num(d.schema_version) ?? undefined,
    version: str(d.version),
    session_id: str(d.session_id),
    session_name: str(d.session_name),
    cwd: str(d.cwd),
    workspace: workspace ? { current_dir: str(workspace.current_dir) } : null,
    model: model ? { id: str(model.id), display_name: str(model.display_name) } : null,
    effort: effort ? { level: str(effort.level) } : null,
    permission_mode: str(d.permission_mode),
    status: str(d.status),
    context_window: ctx
      ? { context_window_size: num(ctx.context_window_size), used_percentage: num(ctx.used_percentage) }
      : null,
    context_display: contextDisplay(d.context_display),
    context_usage: contextUsage(d.context_usage),
    terminal: terminal ? { columns: num(terminal.columns), lines: num(terminal.lines) } : null,
  };
}
