import { MUTED, RESET, truncateToWidth, visibleLen } from './ansi.ts';

export interface Packable {
  readonly full: string;
  /** Rendering squeezed into `maxCols` columns (used when even one item does not fit). */
  readonly fit: (maxCols: number) => string;
}

export function plainItem(full: string): Packable {
  return { full, fit: (maxCols) => truncateToWidth(full, maxCols) };
}

export function formatOverflow(hidden: number): string {
  return `${MUTED}+${hidden} more${RESET}`;
}

/**
 * Packs as many items as fit into `budget` columns, ending with `+N more` when some are hidden.
 * Items are assumed to be in priority order.
 */
export function packLine(
  prefix: string,
  separator: string,
  items: readonly Packable[],
  budget: number,
  maxItems: number = Number.POSITIVE_INFINITY,
): string {
  const total = items.length;
  if (total === 0 || maxItems <= 0) return '';
  const prefixCols = visibleLen(prefix);
  const sepCols = visibleLen(separator);
  const widths = items.map((item) => visibleLen(item.full));

  if (total <= maxItems) {
    const fullCols = prefixCols + widths.reduce((sum, w, i) => sum + w + (i > 0 ? sepCols : 0), 0);
    if (fullCols <= budget) return `${prefix}${items.map((item) => item.full).join(separator)}`;
  }

  let shown = 0;
  let cols = prefixCols;
  const limit = Math.min(maxItems, total - 1);
  for (let k = 1; k <= limit; k += 1) {
    cols += (k > 1 ? sepCols : 0) + (widths[k - 1] ?? 0);
    if (cols + sepCols + visibleLen(formatOverflow(total - k)) > budget) break;
    shown = k;
  }

  const first = items[0];
  if (shown === 0 && first) {
    const suffix = total > 1 ? `${separator}${formatOverflow(total - 1)}` : '';
    const avail = budget - prefixCols - visibleLen(suffix);
    if (avail >= 4) return `${prefix}${first.fit(avail)}${suffix}`;
    return truncateToWidth(`${prefix}${first.full}${suffix}`, budget);
  }
  const head = items.slice(0, shown).map((item) => item.full);
  return `${prefix}${[...head, formatOverflow(total - shown)].join(separator)}`;
}

export interface Part {
  readonly text: string;
  /** Lower values are dropped first when the line overflows. */
  readonly priority: number;
  readonly suffix?: { readonly text: string; readonly priority: number };
}

function activeSuffix(part: Part): { readonly text: string; readonly priority: number } | null {
  return part.suffix !== undefined && part.suffix.text.length > 0 ? part.suffix : null;
}

function nextDropPriority(part: Part): number {
  const suffix = activeSuffix(part);
  return suffix !== null ? Math.min(part.priority, suffix.priority) : part.priority;
}

function renderPart(part: Part): string {
  const suffix = activeSuffix(part);
  return suffix !== null ? `${part.text}${suffix.text}` : part.text;
}

export function fitParts(prefix: string, separator: string, parts: readonly Part[], budget: number): string {
  let kept = parts.filter((p) => p.text.length > 0);
  const render = (list: readonly Part[]): string => `${prefix}${list.map(renderPart).join(separator)}`;
  while (kept.length > 0 && visibleLen(render(kept)) > budget) {
    let lowestIdx = 0;
    let lowest = kept[0];
    if (lowest === undefined) break;
    for (let i = 1; i < kept.length; i += 1) {
      const candidate = kept[i];
      if (candidate !== undefined && nextDropPriority(candidate) < nextDropPriority(lowest)) {
        lowestIdx = i;
        lowest = candidate;
      }
    }
    const suffix = activeSuffix(lowest);
    if (suffix !== null && (suffix.priority < lowest.priority || kept.length === 1)) {
      const withoutSuffix: Part = { text: lowest.text, priority: lowest.priority };
      kept = kept.map((p, i) => (i === lowestIdx ? withoutSuffix : p));
    } else if (kept.length === 1) {
      break;
    } else {
      kept = kept.filter((_, i) => i !== lowestIdx);
    }
  }
  if (kept.length === 0) return '';
  const line = render(kept);
  return visibleLen(line) <= budget ? line : truncateToWidth(line, budget);
}
