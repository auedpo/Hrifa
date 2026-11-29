export interface WheelDeltaLike {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
}

const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 400;
const LINEAR_THRESHOLD_PX = 32;
const COARSE_COMPRESSION = 0.65;
const MAX_NORMALIZED_DELTA_PX = 240;

function scaleAxis(raw: number, modeScale: number): number {
  if (!Number.isFinite(raw) || raw === 0) {
    return 0;
  }
  const px = raw * modeScale;
  const mag = Math.abs(px);
  if (mag < LINEAR_THRESHOLD_PX) {
    return px;
  }
  const scaled = Math.min(
    MAX_NORMALIZED_DELTA_PX,
    LINEAR_THRESHOLD_PX + (mag - LINEAR_THRESHOLD_PX) * COARSE_COMPRESSION
  );
  return Math.sign(px) * scaled;
}

/**
 * Normalizes wheel deltas across pixel/line/page `deltaMode`s, smooth high-res trackpads, and
 * coarse discrete mouse wheels so scrolling and zooming feel consistent across hardware.
 */
export function normalizeWheelDelta(event: WheelDeltaLike): { dx: number; dy: number } {
  const modeScale =
    event.deltaMode === 1 ? LINE_HEIGHT_PX : event.deltaMode === 2 ? PAGE_HEIGHT_PX : 1;
  return {
    dx: scaleAxis(event.deltaX, modeScale),
    dy: scaleAxis(event.deltaY, modeScale),
  };
}

/**
 * Converts a normalized vertical wheel delta into continuous step counts (wheel-up / negative dy
 * increments positively; Shift applies 0.1x fine precision).
 */
export function wheelDeltaToSteps(dy: number, fine: boolean): number {
  if (!Number.isFinite(dy) || dy === 0) {
    return 0;
  }
  return (-dy / 48) * (fine ? 0.1 : 1);
}
