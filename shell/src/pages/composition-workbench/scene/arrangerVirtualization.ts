import type { ArrangerEntry } from './arrangerLanes';

export const ARRANGER_VERTICAL_OVERSCAN_PX = 240;
export const ARRANGER_VIRTUALIZE_MIN_ROWS = 12;

export function computeShownEntryHeightsPx(
  entries: readonly ArrangerEntry[],
  bandRem: number,
  getLaneRem: (laneId: string) => number,
  remPx: number
): number[] {
  return entries.map((entry) =>
    entry.kind === 'band'
      ? bandRem * remPx
      : getLaneRem(entry.lane.id) * entry.lane.subLanes * remPx
  );
}

export interface VerticalWindow {
  start: number;
  end: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  totalHeightPx: number;
}

/**
 * Computes the inclusive-start / exclusive-end row slice `[start, end)` plus spacer heights for
 * vertically virtualizing large multi-track Arranger projects without changing scroll geometry.
 */
export function computeArrangerVerticalWindow(
  rowHeightsPx: readonly number[],
  scrollTop: number,
  viewportHeight: number,
  overscanPx = ARRANGER_VERTICAL_OVERSCAN_PX
): VerticalWindow {
  const count = rowHeightsPx.length;
  let totalHeightPx = 0;
  for (let i = 0; i < count; i += 1) {
    totalHeightPx += Math.max(0, rowHeightsPx[i] ?? 0);
  }

  if (viewportHeight <= 0 || count <= ARRANGER_VIRTUALIZE_MIN_ROWS) {
    return {
      start: 0,
      end: count,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx,
    };
  }

  const maxScrollTop = Math.max(0, totalHeightPx - viewportHeight);
  const clampedScrollTop = Math.min(maxScrollTop, Math.max(0, scrollTop));
  const minY = Math.max(0, clampedScrollTop - overscanPx);
  const maxY = clampedScrollTop + viewportHeight + overscanPx;

  let start = 0;
  let topSpacerPx = 0;
  let cursor = 0;
  while (start < count) {
    const h = Math.max(0, rowHeightsPx[start] ?? 0);
    if (cursor + h > minY) {
      break;
    }
    cursor += h;
    topSpacerPx += h;
    start += 1;
  }

  let end = start;
  while (end < count && cursor < maxY) {
    cursor += Math.max(0, rowHeightsPx[end] ?? 0);
    end += 1;
  }
  if (end === start && start < count) {
    end = start + 1;
    cursor += Math.max(0, rowHeightsPx[start] ?? 0);
  }

  const bottomSpacerPx = Math.max(0, totalHeightPx - cursor);
  return {
    start,
    end,
    topSpacerPx,
    bottomSpacerPx,
    totalHeightPx,
  };
}
