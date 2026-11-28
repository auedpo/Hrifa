import {
  RELATIVE_RING_STEP,
  centsNote,
  fmtRatio,
  mkNote,
  mod,
  mulNotes,
  parseTypedStep,
  primeRingIndex,
  relativeRingAt,
  type Direction,
  type Note,
  type RingGroup,
  type RingRatio,
} from '../../lib/harmonic-field';
import {
  centsPitch,
  monzoPitch,
  pitchToCents,
  pitchToMidicents,
  type Pitch,
} from '../../lib/pitch-output/pitch';

/** Deadzone radius (px) from pointerdown separating click-to-pin (<= 20 px) from offset flick-to-commit (> 20 px). */
export const RADIAL_DEADZONE_PX = 20;
/** Center hub radius (px) holding the anchor readout, clock ring, and deadzone. */
export const RADIAL_HUB_R = 44;
/** Band widths (px) from innermost band 1 outward to band 4. */
export const RADIAL_BAND_WIDTHS = [34, 36, 38, 40] as const;
/** Gap (px) between hub and bands and between consecutive bands. */
export const RADIAL_BAND_GAP = 4;
/** Padding around the outermost ring inside the SVG viewBox. */
export const RADIAL_OUTER_PAD = 6;
/** Band cell arc threshold (px) below which labels rotate along the radial spoke. */
export const RADIAL_BELOW_ARC_PX = 36;
/** Compact label threshold (px) for denser rings or long fraction strings. */
export const RADIAL_COMPACT_ARC_PX = 24;
/** Vertical wheel delta threshold (px) per odd-limit ring step (handles high-DPI trackpads smoothly). */
export const RADIAL_WHEEL_STEP_PX = 40;
/** Floating ratio/cents bar dimensions above the radial menu. */
export const RADIAL_BAR_WIDTH = 304;
export const RADIAL_BAR_HEIGHT = 56;

export type RadialBandSpan = readonly [number, number];

export interface RadialGeometry {
  ringCount: 2 | 3 | 4;
  hubR: number;
  bands: RadialBandSpan[];
  outerR: number;
  center: number;
  size: number;
  scale: number;
}

export interface RadialNoteBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RadialViewport {
  width: number;
  height: number;
}

export interface UnfoldedLanding {
  note: Note;
  pitch: Pitch;
  pitchMidicents: number;
  label: string;
  relativeLabel: string;
  monzoText: string;
  clockCents: number;
  clockDegrees: number;
  ratioCentsDelta: number;
}

export interface RadialTypedStep {
  note: Note;
  label: string;
}

export interface RadialOffsetHit {
  bandIdx: number;
  ratio: RingRatio;
}

/** Converts a workbench canonical `Pitch` into a harmonic-field `Note` for unfolded ratio multiplication. */
export function pitchToHarmonicNote(pitch: Pitch): Note {
  switch (pitch.kind) {
    case 'monzo':
      return mkNote(pitch.monzo);
    case 'edo': {
      if (pitch.edo > 0 && pitch.step % pitch.edo === 0) {
        const octaves = pitch.step / pitch.edo;
        return mkNote(octaves === 0 ? {} : { '2': octaves });
      }
      return centsNote((pitch.step * 1200) / pitch.edo);
    }
    case 'cents':
      return centsNote(pitch.cents);
  }
}

/** Formats a canonical `Pitch` succinctly for the hub & readout (`3/2`, `3/2 (+1 oct)`, or `+700.0 c`). */
export function formatAnchorPitch(pitch: Pitch): string {
  switch (pitch.kind) {
    case 'monzo':
      return fmtRatio(mkNote(pitch.monzo));
    case 'edo':
      if (pitch.edo > 0 && pitch.step % pitch.edo === 0) {
        return fmtRatio(pitchToHarmonicNote(pitch));
      }
      return `${pitch.step}\\${pitch.edo}`;
    case 'cents':
      return `${Number(pitch.cents.toFixed(1))} c`;
  }
}

/** Formats a monzo dictionary canonically as `[2^-1 3^1]` or `1/1` when empty. */
export function formatMonzoText(monzo: Record<string, number> | null | undefined): string {
  if (!monzo) {
    return 'cents';
  }
  const entries = Object.entries(monzo)
    .filter(([, exp]) => exp !== 0)
    .sort(([a], [b]) => Number(a) - Number(b));
  if (entries.length === 0) {
    return '1/1';
  }
  return `[${entries.map(([prime, exp]) => `${prime}^${exp}`).join(' ')}]`;
}

/**
 * Unfolded pitch-space landing (`mulNotes` without repeat folding): above multiplies by `step`,
 * below divides by `step`. Returns canonical `Pitch` (exact `monzo` when both sides are exact) and
 * hub clock angle mod 1200c (`600c` = 6 o'clock). When `anchorAsUnison` is true, projects the
 * clock angle and `relativeLabel` relative to the clicked note as `1/1`.
 */
export function computeUnfoldedLanding(
  anchor: Pitch,
  step: Note,
  dir: Direction,
  options?: { anchorAsUnison?: boolean }
): UnfoldedLanding {
  const from = pitchToHarmonicNote(anchor);
  const sign = dir === 'above' ? 1 : -1;
  const landed = mulNotes(from, step, sign);
  const relative = mulNotes(mkNote({}), step, sign);
  const pitch: Pitch = landed.m ? monzoPitch(landed.m) : centsPitch(landed.c);
  const pitchMidicents = pitchToMidicents(pitch);
  const clockSourceCents = options?.anchorAsUnison ? relative.c : landed.c;
  const clockCents = mod(clockSourceCents, 1200);
  const clockDegrees = (clockCents / 1200) * 360;
  const label = landed.m ? fmtRatio(landed) : `${Number(landed.c.toFixed(1))} c`;
  const relativeLabel = relative.m
    ? fmtRatio(relative)
    : `${sign < 0 ? '-' : '+'}${Number(Math.abs(relative.c).toFixed(1))} c`;
  return {
    note: landed,
    pitch,
    pitchMidicents,
    label,
    relativeLabel,
    monzoText: formatMonzoText(landed.m),
    clockCents,
    clockDegrees,
    ratioCentsDelta: sign * step.c,
  };
}

/** Jumps to the next (`dir = 1`) or previous (`dir = -1`) prime odd-limit ring start index. */
export function jumpPrimeRing(currentRingStart: number, dir: 1 | -1, count = 1): number {
  return primeRingIndex(RELATIVE_RING_STEP, currentRingStart, dir, count);
}

function buildBandsForCount(count: 2 | 3 | 4): { bands: RadialBandSpan[]; outerR: number } {
  const bands: RadialBandSpan[] = [];
  let ri = RADIAL_HUB_R + RADIAL_BAND_GAP;
  for (let i = 0; i < count; i += 1) {
    const ro = ri + RADIAL_BAND_WIDTHS[i];
    bands.push([ri, ro]);
    ri = ro + RADIAL_BAND_GAP;
  }
  const outerR = bands[bands.length - 1][1] + RADIAL_OUTER_PAD;
  return { bands, outerR };
}

/** Auto-sizes 2–4 concentric rings to fit `viewport` comfortably (shrinking uniform scale only below 2 rings). */
export function computeRadialGeometry(
  viewport: RadialViewport,
  preferredRings?: 2 | 3 | 4
): RadialGeometry {
  const availW = Math.max(200, viewport.width - 20);
  const availH = Math.max(200, viewport.height - RADIAL_BAR_HEIGHT - 24);
  const availR = Math.min(availW, availH) / 2;

  let chosen: 2 | 3 | 4 = preferredRings ?? 2;
  if (preferredRings === undefined) {
    for (const candidate of [4, 3, 2] as const) {
      if (buildBandsForCount(candidate).outerR <= availR) {
        chosen = candidate;
        break;
      }
    }
  }
  const { bands, outerR } = buildBandsForCount(chosen);
  const scale = Math.min(1, availR / outerR);
  return {
    ringCount: chosen,
    hubR: RADIAL_HUB_R,
    bands,
    outerR,
    center: outerR,
    size: outerR * 2,
    scale,
  };
}

/** Returns `ringCount` consecutive odd-limit `RingGroup` bands starting at `ringStart`. */
export function ringGroupsFor(ringStart: number, ringCount: number): RingGroup[] {
  const start = Math.max(0, Math.floor(ringStart));
  const groups: RingGroup[] = [];
  for (let i = 0; i < ringCount; i += 1) {
    groups.push(relativeRingAt(RELATIVE_RING_STEP, start + i));
  }
  return groups;
}

/** Polar point inside SVG box `(C, C)`, clockwise in degrees from 12 o'clock. */
export function polarPoint(C: number, r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: C + r * Math.sin(rad), y: C - r * Math.cos(rad) };
}

/** Even-odd annular ring SVG path. */
export function annulusPath(C: number, ri: number, ro: number): string {
  return [ro, ri]
    .map((r) => `M${C - r} ${C}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`)
    .join('');
}

/** Annular sector SVG path between clockwise degree bounds `[a0, a1]`. */
export function sectorPath(C: number, ri: number, ro: number, a0: number, a1: number): string {
  const sweep = a1 - a0;
  if (sweep >= 359.99) {
    return annulusPath(C, ri, ro);
  }
  const large = sweep > 180 ? 1 : 0;
  const o0 = polarPoint(C, ro, a0);
  const o1 = polarPoint(C, ro, a1);
  const i0 = polarPoint(C, ri, a0);
  const i1 = polarPoint(C, ri, a1);
  return `M${o0.x} ${o0.y}A${ro} ${ro} 0 ${large} 1 ${o1.x} ${o1.y}L${i1.x} ${i1.y}A${ri} ${ri} 0 ${large} 0 ${i0.x} ${i0.y}Z`;
}

/** Mid-cell label metadata: rotates along radial spoke when `arcPx < RADIAL_BELOW_ARC_PX` (never upside down). */
export function radialLabelSpec(
  C: number,
  ri: number,
  ro: number,
  midDeg: number,
  cellCount: number,
  label: string,
  scale = 1
): { x: number; y: number; rotateDeg: number | null; compact: boolean } {
  const midR = (ri + ro) / 2;
  const pt = polarPoint(C, midR, midDeg);
  const arcPx = ((2 * Math.PI * midR) / Math.max(1, cellCount)) * scale;
  const radial = arcPx < RADIAL_BELOW_ARC_PX;
  const rotateDeg = radial ? (midDeg < 180 ? midDeg - 90 : midDeg + 90) : null;
  const compact = arcPx < RADIAL_COMPACT_ARC_PX || label.length >= 5;
  return { x: pt.x, y: pt.y, rotateDeg, compact };
}

/** Clamps radial menu center inside `viewport` while keeping room above for the floating ratio bar. */
export function clampRadialCenter(
  cx: number,
  cy: number,
  viewport: RadialViewport,
  scaledOuterR: number
): { cx: number; cy: number } {
  const pad = 10;
  const halfW = Math.max(scaledOuterR + pad, RADIAL_BAR_WIDTH / 2 + pad);
  const topNeed = scaledOuterR + RADIAL_BAR_HEIGHT + pad;
  const minX = Math.min(halfW, viewport.width / 2);
  const maxX = Math.max(minX, viewport.width - halfW);
  const minY = Math.min(topNeed, viewport.height / 2);
  const maxY = Math.max(minY, viewport.height - scaledOuterR - pad);
  return {
    cx: Math.min(Math.max(cx, minX), maxX),
    cy: Math.min(Math.max(cy, minY), maxY),
  };
}

/**
 * Places the radial menu beside the clicked note's vertical stack (right when note sits in the
 * left 55% of the viewport, else left), leaving the anchor note and its stacked ghost visible.
 */
export function placeRadialMenuBesideNote(
  noteBox: RadialNoteBox,
  viewport: RadialViewport,
  scaledOuterR: number
): { cx: number; cy: number } {
  const noteCenterX = noteBox.left + noteBox.width / 2;
  const noteCenterY = noteBox.top + noteBox.height / 2;
  const openRight = noteCenterX < viewport.width * 0.55;
  const gap = 24;
  const rawCx = openRight
    ? noteBox.left + noteBox.width + scaledOuterR + gap
    : noteBox.left - scaledOuterR - gap;
  return clampRadialCenter(rawCx, noteCenterY, viewport, scaledOuterR);
}

/** Hit-tests an offset flick vector `(dx, dy)` in CSS pixels against scaled concentric rings and wedges. */
export function hitTestRadialOffset(
  dx: number,
  dy: number,
  bands: readonly RadialBandSpan[],
  groups: readonly RingGroup[],
  scale = 1,
  deadzonePx = RADIAL_DEADZONE_PX
): RadialOffsetHit | null {
  const dist = Math.hypot(dx, dy);
  if (dist <= deadzonePx || bands.length === 0) {
    return null;
  }
  const scaledR = dist / (scale > 0 ? scale : 1);
  const bandIdx = bands.findIndex(([ri, ro]) => scaledR >= ri && scaledR <= ro);
  if (bandIdx < 0 || !groups[bandIdx] || groups[bandIdx].ratios.length === 0) {
    return null;
  }
  const deg = mod((Math.atan2(dx, -dy) * 180) / Math.PI, 360);
  const ratios = groups[bandIdx].ratios;
  const cellIdx = Math.min(ratios.length - 1, Math.floor((deg / 360) * ratios.length));
  return { bandIdx, ratio: ratios[cellIdx] };
}

/**
 * Accumulates wheel `deltaY` and emits odd-limit ring steps (`+1` more complex, `-1` simpler).
 * Scroll up (`deltaY < 0`) steps MORE complex (`+1`); scroll down (`deltaY > 0`) steps simpler (`-1`).
 */
export function stepWheelAccumulator(
  accum: number,
  deltaY: number,
  threshold = RADIAL_WHEEL_STEP_PX
): { accum: number; steps: number } {
  let nextAccum = accum + deltaY;
  let steps = 0;
  while (Math.abs(nextAccum) >= threshold) {
    if (nextAccum < 0) {
      steps += 1;
      nextAccum += threshold;
    } else {
      steps -= 1;
      nextAccum -= threshold;
    }
  }
  return { accum: nextAccum, steps };
}

/** Parses floating bar input (`7/6`, `350`, `350c`, `-100c`) into a valid harmonic-field step, `'empty'`, or `'invalid'`. */
export function parseRadialTypedInput(
  raw: string
):
  | { status: 'empty' }
  | { status: 'invalid'; message: string }
  | ({ status: 'ok' } & RadialTypedStep) {
  if (raw.trim() === '') {
    return { status: 'empty' };
  }
  const parsed = parseTypedStep(raw);
  if (!parsed.ok) {
    return { status: 'invalid', message: parsed.message };
  }
  return { status: 'ok', note: parsed.ratio, label: parsed.label };
}

/** Summarizes anchor cents offset from 1/1 for non-ratio anchors (`pitchToCents`). */
export function anchorCentsValue(pitch: Pitch): number {
  return pitchToCents(pitch);
}
