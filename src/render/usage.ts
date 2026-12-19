import { fmtBalance, fmtCountdown, fmtPct, fmtTokens, MS_PER_SEC } from '../domain/format.ts';
import { formatRemainingPct, type PlanDisplay, resolvePlan } from '../domain/quota.ts';
import type { CreditsInfo, HudRenderInput } from '../domain/types.ts';
import {
  BOLD,
  BRAND,
  colorForRemainingPct,
  colorForUsedPct,
  DOT_SEP,
  MINT,
  MUTED,
  renderBar,
  RESET,
  SEP,
  truncateToWidth,
  visibleLen,
  WARNING,
} from './ansi.ts';
import { lineBudget, resolveContext } from './context.ts';

function formatContext(input: HudRenderInput, withCapacity: boolean): string {
  const ctx = resolveContext(input.data, input.activity);
  if (ctx === null) return '';
  const pct = `${colorForUsedPct(ctx.pct)}${BOLD}${fmtPct(ctx.pct)}${RESET}`;
  let cap = '';
  if (withCapacity && ctx.used !== null) {
    if (ctx.compactLimit !== null) {
      cap = ` ${WARNING}compact${RESET} ${MUTED}(${fmtTokens(ctx.used)}/${fmtTokens(ctx.compactLimit)})${RESET}`;
    } else if (ctx.size !== null) {
      cap = ` ${MUTED}(${fmtTokens(ctx.used)}/${fmtTokens(ctx.size)})${RESET}`;
    }
  }
  return `${BRAND}Context${RESET} ${renderBar(ctx.pct)} ${pct}${cap}`;
}

function formatPlan(plan: PlanDisplay, withReset: boolean): string {
  const { text, isFull } = formatRemainingPct(plan.remainingPct);
  const reset =
    withReset && plan.remainingSec !== null && plan.remainingSec > 0
      ? ` ${MUTED}(${fmtCountdown(plan.remainingSec)})${RESET}`
      : '';
  const color = isFull ? MINT : colorForRemainingPct(plan.remainingPct);
  return `${BRAND}Plan:${RESET} ${color}${BOLD}${text}${RESET} ${MUTED}left${RESET}${reset}`;
}

function formatBalance(credits: CreditsInfo): string {
  if (credits.unlimited) return `${MUTED}Credits${RESET} ${MINT}unlimited${RESET}`;
  return credits.balance === null ? '' : `${MUTED}Balance${RESET} ${MINT}${fmtBalance(credits.balance)}${RESET}`;
}

/** Plan period and account balance, as TRAE CLI's `/status` reports them. */
function formatAccount(input: HudRenderInput, withReset: boolean, withBalance: boolean): string {
  const credits = input.credits;
  if (credits === null) return '';
  const plan = resolvePlan(credits, input.nowMs / MS_PER_SEC);
  const parts: string[] = [];
  if (plan !== null) parts.push(formatPlan(plan, withReset));
  if (withBalance || plan === null) {
    const balance = formatBalance(credits);
    if (balance.length > 0) parts.push(balance);
  }
  return parts.join(DOT_SEP);
}

/** Degrades in steps until it fits: drop the context capacity, then the balance, then the plan countdown. */
export function buildUsageLine(input: HudRenderInput): string {
  const { config } = input;
  const budget = lineBudget(input.termWidth);
  const steps: ReadonlyArray<{ cap: boolean; balance: boolean; reset: boolean }> = [
    { cap: true, balance: true, reset: true },
    { cap: false, balance: true, reset: true },
    { cap: false, balance: false, reset: true },
    { cap: false, balance: false, reset: false },
  ];

  let line = '';
  for (const step of steps) {
    const items: string[] = [];
    if (config.segments.context) {
      const ctx = formatContext(input, step.cap);
      if (ctx.length > 0) items.push(ctx);
    }
    if (config.segments.quota) {
      const account = formatAccount(input, step.reset, step.balance);
      if (account.length > 0) items.push(account);
    }
    line = items.join(SEP);
    if (visibleLen(line) <= budget) return line;
  }
  return truncateToWidth(line, budget);
}
