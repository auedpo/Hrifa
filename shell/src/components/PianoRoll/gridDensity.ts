import type { PianoRollGridLine } from './model';

/** A grid line as drawn: `subdivision` marks the dotted lines finer than a beat. */
export type PianoRollDrawnGridLine = PianoRollGridLine & { subdivision: boolean };

/** Least pixels between two drawn grid lines, at whatever level the grid is drawn. */
export const MIN_LINE_GAP = 10;
/** Least pixels between the subdivision lines the roll chooses itself (no grid unit picked). */
const AUTO_UNIT_GAP = 28;
/** Finest automatic subdivision in quarter notes (1/16384 quarter = 1/65536 whole note, past Bitwig's 1/32768). */
export const MIN_ADAPTIVE_SUBDIVISION = 1 / 16384;
/** Pixels one digit of a bar number takes (ruler text), and the room kept around each label. */
export const LABEL_DIGIT_PIXELS = 8;
export const LABEL_PADDING_PIXELS = 16;

const EPSILON = 1e-9;

/**
 * The subdivision (quarter notes) the grid uses for snapping and automatic lines when no fixed unit
 * is active (Bitwig-style binary adaptive grid): starts from `beatQuarters` and halves by powers of
 * two (`1/2`, `1/4`, ..., down to `MIN_ADAPTIVE_SUBDIVISION`) while spacing keeps at least
 * `AUTO_UNIT_GAP` pixels.
 */
export function adaptiveSubdivision(pixelsPerQuarter: number, beatQuarters = 1): number {
  let unit = beatQuarters;
  while (
    unit / 2 >= MIN_ADAPTIVE_SUBDIVISION - EPSILON &&
    (unit / 2) * pixelsPerQuarter >= AUTO_UNIT_GAP
  ) {
    unit /= 2;
  }
  return unit;
}

export interface GridMeter {
  numerator: number;
  denominator: number;
}

export interface GridDensityInput {
  meter: GridMeter;
  /** The selected grid unit in quarter notes; unset means automatic. */
  gridUnit?: number;
  pixelsPerQuarter: number;
  /** The time range lines are wanted for, in quarter notes. */
  from: number;
  to: number;
  /** The whole timeline in quarter notes: lines stop there, and bar numbers are sized for it. */
  extent: number;
  /** When true, beat and subdivision lines at wide spacing carry `bar.beat` / `bar.beat.sub` labels. */
  subLabels?: boolean;
}

/** The level a zoom draws lines at, from the finest to the coarsest. */
export interface GridLevel {
  kind: 'subdivision' | 'beat' | 'bar';
  /** Quarter notes between two lines of this level (for `bar`, the stride in bars times a bar). */
  spacing: number;
  /** Bars between two bar lines: 1 down to bar level, then 2, 4, 8, 16... */
  barStride: number;
}

function meterLengths(meter: GridMeter) {
  const beat = 4 / Math.max(1, meter.denominator);
  return { beat, bar: Math.max(1, meter.numerator) * beat };
}

/** The smallest power of two (1, 2, 4, 8...) whose `base` pixels reach `needed`. */
function powerOfTwoStep(base: number, needed: number) {
  let step = 1;
  while (step * base < needed && step < 2 ** 30) {
    step *= 2;
  }
  return step;
}

/**
 * The one decision of what the grid draws: the finest level whose lines keep at least
 * `MIN_LINE_GAP` pixels apart. Levels, finest first: the subdivision (the selected unit when it is
 * finer than a beat, otherwise an automatic one while it has 28 px), the beat, the bar, then every
 * 2nd, 4th, 8th, 16th... bar. Zooming out never moves to a finer level.
 */
export function gridLevel(
  meter: GridMeter,
  gridUnit: number | undefined,
  pixelsPerQuarter: number
): GridLevel {
  const { beat, bar } = meterLengths(meter);
  const unit = gridUnit !== undefined && gridUnit > 0 ? gridUnit : undefined;
  if (gridUnit === undefined) {
    const auto = adaptiveSubdivision(pixelsPerQuarter, beat);
    if (auto < beat - EPSILON) {
      return { kind: 'subdivision', spacing: auto, barStride: 1 };
    }
  } else if (unit !== undefined && unit * pixelsPerQuarter >= MIN_LINE_GAP) {
    // W-125: a chosen grid draws its own lines, finer or coarser than a beat (1/4 triplet, 1/2, 1/1).
    if (unit < beat - EPSILON) {
      return { kind: 'subdivision', spacing: unit, barStride: 1 };
    }
    // Anything but exactly one bar draws its own lines; `gridDensity` adds every bar line.
    if (wholeMultiple(unit, bar) !== 1) {
      return { kind: 'beat', spacing: unit, barStride: 1 };
    }
  }
  // Too dense (or exactly a bar): beat lines only where they are also lines of the grid.
  const beatsOnGrid = unit === undefined || wholeMultiple(beat, unit) > 0;
  if (beatsOnGrid && beat < bar - EPSILON && beat * pixelsPerQuarter >= MIN_LINE_GAP) {
    return { kind: 'beat', spacing: beat, barStride: 1 };
  }
  const barStride = powerOfTwoStep(bar * pixelsPerQuarter, MIN_LINE_GAP);
  return { kind: 'bar', spacing: bar * barStride, barStride };
}

/** How many `b` fit in `a` when `a` is a whole multiple of `b`, otherwise 0. */
function wholeMultiple(a: number, b: number) {
  const ratio = Math.round(a / b);
  return ratio >= 1 && Math.abs(a / b - ratio) < 1e-6 ? ratio : 0;
}

/** How many digits the widest bar number of a timeline of `extent` quarter notes has. */
function labelDigits(extent: number, barLength: number) {
  const bars = Math.max(1, Math.ceil(extent / barLength - EPSILON));
  return String(bars).length;
}

/**
 * Bars between two printed bar numbers: 1, 2, 4, 8... the fewest that keep a label's widest
 * number (its digits at the timeline's length, plus padding) from touching the next. Labels sit on
 * bars 1 + k * step. Independent of the line level, and never finer than it.
 */
export function barLabelStep(meter: GridMeter, pixelsPerQuarter: number, extent: number) {
  const { bar } = meterLengths(meter);
  const width = labelDigits(extent, bar) * LABEL_DIGIT_PIXELS + LABEL_PADDING_PIXELS;
  return powerOfTwoStep(bar * pixelsPerQuarter, width);
}

/**
 * Width of one alternating background shade band (in quarter notes) for a timeline view: shows
 * alternating bands only at multi-bar zoom levels (`> 1 bar`, e.g. `2 bars`, `4 bars`, `8 bars`),
 * returning `null` at 1-bar or finer zoom so bar/beat/subdivision views stay uncluttered.
 */
export function adaptiveBandQuarters(
  meter: GridMeter,
  pixelsPerQuarter: number,
  minBandPx = 96
): number | null {
  const { bar } = meterLengths(meter);
  if (!(pixelsPerQuarter > 0) || bar * pixelsPerQuarter >= minBandPx) {
    return null;
  }
  const stride = powerOfTwoStep(bar * pixelsPerQuarter, minBandPx);
  return stride > 1 ? bar * stride : null;
}

export interface AdaptiveBand {
  /** Zero-based band index (only odd bands are returned for alternating shading). */
  index: number;
  /** Start position in quarter notes. */
  start: number;
  /** Duration in quarter notes, clamped to `extent`. */
  width: number;
}

/** Odd-indexed alternating shade bands visible inside `[from, to]` clamped to `[0, extent]`. */
export function adaptiveBands(input: {
  meter: GridMeter;
  pixelsPerQuarter: number;
  from: number;
  to: number;
  extent: number;
  minBandPx?: number;
}): AdaptiveBand[] {
  const bandQuarters = adaptiveBandQuarters(
    input.meter,
    input.pixelsPerQuarter,
    input.minBandPx ?? 96
  );
  const from = Math.max(0, input.from);
  const to = Math.min(Math.max(0, input.extent), input.to);
  if (bandQuarters === null || !(bandQuarters > 0) || to <= from) {
    return [];
  }
  let first = Math.max(1, Math.floor(from / bandQuarters));
  if (first % 2 === 0) {
    first = Math.max(1, first - 1);
  }
  const bands: AdaptiveBand[] = [];
  for (let index = first; index * bandQuarters < to - EPSILON; index += 2) {
    const bandStart = index * bandQuarters;
    const bandEnd = Math.min(input.extent, bandStart + bandQuarters);
    if (bandEnd > bandStart + EPSILON) {
      bands.push({ index, start: bandStart, width: bandEnd - bandStart });
    }
  }
  return bands;
}

/** Human-readable Bitwig grid denomination label for a `GridLevel` (e.g. `4 bars`, `1/16`, `1/32768`). */
export function formatGridLevel(level: GridLevel): string {
  if (level.kind === 'bar') {
    return level.barStride === 1 ? '1 bar' : `${level.barStride} bars`;
  }
  const denom = 4 / level.spacing;
  const rounded = Math.round(denom);
  if (Math.abs(denom - rounded) < 1e-4 && rounded >= 1) {
    return `1/${rounded}`;
  }
  return `${Number(level.spacing.toPrecision(3))}q`;
}

function keyOf(at: number) {
  return Math.round(at * 10_000_000);
}

/**
 * The grid lines for a window: bounded by the window's pixel width over `MIN_LINE_GAP`, whatever the
 * timeline's length. Bar lines carry the bar number as `label` only on bars 1 + k * labelStep; when
 * `subLabels` is true, widely spaced beats and subdivisions also carry musical coordinates.
 */
export function gridDensity(input: GridDensityInput): PianoRollDrawnGridLine[] {
  const { meter, pixelsPerQuarter, extent, subLabels = false } = input;
  const { beat, bar } = meterLengths(meter);
  const from = Math.max(0, input.from);
  const to = Math.min(Math.max(0, extent), input.to);
  if (!(pixelsPerQuarter > 0) || to < from) {
    return [];
  }
  const level = gridLevel(meter, input.gridUnit, pixelsPerQuarter);
  const labelStep = barLabelStep(meter, pixelsPerQuarter, extent);
  const lines = new Map<number, PianoRollDrawnGridLine>();

  function add(at: number) {
    const key = keyOf(at);
    if (lines.has(key)) {
      return;
    }
    const bars = at / bar;
    const barIndex = Math.round(bars);
    if (Math.abs(bars - barIndex) < EPSILON) {
      lines.set(key, {
        at,
        kind: 'bar',
        subdivision: false,
        ...(barIndex % labelStep === 0 ? { label: String(barIndex + 1) } : {}),
      });
      return;
    }
    const barNum = Math.floor(bars + EPSILON) + 1;
    const inBar = at - (barNum - 1) * bar;
    const beatsInBar = inBar / beat;
    const beatIndex = Math.round(beatsInBar);
    const isBeat = Math.abs(beatsInBar - beatIndex) < EPSILON;
    if (isBeat) {
      lines.set(key, {
        at,
        kind: 'beat',
        subdivision: false,
        ...(subLabels && beat * pixelsPerQuarter >= 64
          ? { label: `${barNum}.${beatIndex + 1}` }
          : {}),
      });
      return;
    }
    const beatNum = Math.floor(beatsInBar + EPSILON) + 1;
    const inBeat = inBar - (beatNum - 1) * beat;
    const subIndex = Math.round(inBeat / level.spacing);
    lines.set(key, {
      at,
      kind: 'beat',
      subdivision: true,
      ...(subLabels && level.kind === 'subdivision' && level.spacing * pixelsPerQuarter >= 72
        ? { label: `${barNum}.${beatNum}.${subIndex + 1}` }
        : {}),
    });
  }

  function multiples(spacing: number) {
    const first = Math.max(0, Math.ceil(from / spacing - EPSILON));
    const last = Math.floor(to / spacing + EPSILON);
    for (let step = first; step <= last; step += 1) {
      add(step * spacing);
    }
  }

  multiples(level.spacing);
  if (input.gridUnit === undefined) {
    if (level.kind === 'subdivision') {
      multiples(beat);
    }
  } else if (level.kind !== 'bar' && bar * pixelsPerQuarter >= MIN_LINE_GAP) {
    // W-125: a chosen grid adds bar lines only; beats show where they land on a grid line.
    multiples(bar);
  }
  return [...lines.values()].sort((left, right) => left.at - right.at);
}
