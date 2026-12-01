import { describe, expect, it } from 'vitest';
import {
  adaptiveBandQuarters,
  adaptiveBands,
  adaptiveSubdivision,
  barLabelStep,
  formatGridLevel,
  gridDensity,
  gridLevel,
  LABEL_DIGIT_PIXELS,
  LABEL_PADDING_PIXELS,
  MIN_ADAPTIVE_SUBDIVISION,
  MIN_LINE_GAP,
  type GridMeter,
} from './gridDensity';

const METERS: GridMeter[] = [
  { numerator: 4, denominator: 4 },
  { numerator: 3, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 7, denominator: 8 },
  { numerator: 5, denominator: 4 },
  { numerator: 2, denominator: 2 },
  { numerator: 1, denominator: 4 },
];
// Automatic, then 1/32, 1/16, 1/8, 1/4, 1/2, 1/1 and a triplet.
const UNITS = [undefined, 0.125, 0.25, 0.5, 1, 2, 4, 1 / 3];
// 192 px per quarter down to a quarter of a pixel, geometrically.
const ZOOMS = Array.from({ length: 61 }, (_, index) => 192 * (0.25 / 192) ** (index / 60));
const BAR_LIMIT = 72_000;

const barQuarters = (meter: GridMeter) => (meter.numerator * 4) / meter.denominator;
const rank = (level: ReturnType<typeof gridLevel>) =>
  ({ subdivision: 0, beat: 1, bar: 2 })[level.kind] * 100 + Math.log2(level.barStride);

describe('gridLevel', () => {
  it('coarsens monotonically as the zoom goes out, for every meter and grid unit', () => {
    METERS.forEach((meter) => {
      UNITS.forEach((unit) => {
        let previousRank = -1;
        let previousSpacing = 0;
        ZOOMS.forEach((zoom) => {
          const level = gridLevel(meter, unit, zoom);
          expect(rank(level)).toBeGreaterThanOrEqual(previousRank);
          expect(level.spacing).toBeGreaterThanOrEqual(previousSpacing - 1e-9);
          // The finest level that keeps lines apart: never closer than the minimum gap.
          expect(level.spacing * zoom).toBeGreaterThanOrEqual(MIN_LINE_GAP - 1e-6);
          previousRank = rank(level);
          previousSpacing = level.spacing;
        });
      });
    });
  });

  it('reads 4/4 at 1, 2, 4, 8 and 16 bars as the view goes far out', () => {
    const meter = { numerator: 4, denominator: 4 };
    const stride = (zoom: number) => gridLevel(meter, undefined, zoom).barStride;
    expect(gridLevel(meter, undefined, 112).kind).toBe('subdivision');
    expect(gridLevel(meter, undefined, 64)).toMatchObject({ kind: 'subdivision', spacing: 0.5 });
    expect(gridLevel(meter, undefined, 40).kind).toBe('beat');
    expect(gridLevel(meter, undefined, 8)).toMatchObject({ kind: 'bar', barStride: 1 });
    expect(stride(2)).toBe(2);
    expect(stride(1)).toBe(4);
    expect(stride(0.5)).toBe(8);
    expect(stride(0.25)).toBe(16);
  });

  it('keeps the selected unit while it has room, finer or coarser than a beat (W-125)', () => {
    const meter = { numerator: 4, denominator: 4 };
    expect(gridLevel(meter, 0.25, 64)).toMatchObject({ kind: 'subdivision', spacing: 0.25 });
    expect(gridLevel(meter, 0.125, 64).kind).toBe('beat');
    expect(gridLevel(meter, 2, 64)).toMatchObject({ kind: 'beat', spacing: 2 });
    expect(gridLevel(meter, 4, 64)).toMatchObject({ kind: 'bar', spacing: 4 });
  });

  it('too dense: falls back to beats only for a unit that divides the beat, else to bars (W-125)', () => {
    const meter = { numerator: 4, denominator: 4 };
    // 12 px per quarter: a 1/16 or a 1/4 triplet is under 10 px, a beat is not.
    expect(gridLevel(meter, 0.25, 12)).toMatchObject({ kind: 'beat', spacing: 1 });
    expect(gridLevel(meter, 2 / 3, 12)).toMatchObject({ kind: 'bar', spacing: 4 });
    expect(gridLevel(meter, 4 / 3, 6)).toMatchObject({ kind: 'bar', spacing: 4 });
  });

  it('adaptiveSubdivision follows the same gap as the automatic level', () => {
    expect(adaptiveSubdivision(192)).toBe(0.25);
    expect(adaptiveSubdivision(112)).toBe(0.25);
    expect(adaptiveSubdivision(64)).toBe(0.5);
    expect(adaptiveSubdivision(56)).toBe(0.5);
    expect(adaptiveSubdivision(30)).toBe(1);
  });
});

describe('barLabelStep', () => {
  it('grows monotonically as the zoom goes out and is a power of two', () => {
    METERS.forEach((meter) => {
      let previous = 0;
      ZOOMS.forEach((zoom) => {
        const step = barLabelStep(meter, zoom, BAR_LIMIT * barQuarters(meter));
        expect(step).toBeGreaterThanOrEqual(previous);
        expect(Math.log2(step) % 1).toBe(0);
        previous = step;
      });
    });
  });

  it('never lets two numbers touch, 5-digit bar numbers included', () => {
    METERS.forEach((meter) => {
      const bar = barQuarters(meter);
      ZOOMS.forEach((zoom) => {
        const step = barLabelStep(meter, zoom, BAR_LIMIT * bar);
        const width = String(BAR_LIMIT).length * LABEL_DIGIT_PIXELS + LABEL_PADDING_PIXELS;
        expect(step * bar * zoom).toBeGreaterThanOrEqual(width - 1e-6);
      });
    });
  });

  it('is sized for the timeline, so it does not change while scrolling', () => {
    const meter = { numerator: 4, denominator: 4 };
    // 99 bars needs two digits, 72000 needs five.
    expect(barLabelStep(meter, 3, 99 * 4)).toBeLessThan(barLabelStep(meter, 3, 72_000 * 4));
  });
});

describe('gridDensity', () => {
  const windowOf = (zoom: number, scrollBars: number, meter: GridMeter, width = 1200) => {
    const bar = barQuarters(meter);
    const from = scrollBars * bar - width / zoom;
    return { from: Math.max(0, from), to: scrollBars * bar + (2 * width) / zoom };
  };

  it('returns a bounded count over a zoom sweep, at the start, the middle and the end', () => {
    METERS.forEach((meter) => {
      const extent = BAR_LIMIT * barQuarters(meter);
      UNITS.forEach((unit) => {
        ZOOMS.forEach((zoom) => {
          [0, 36_000, 71_990].forEach((scrollBars) => {
            const window = windowOf(zoom, scrollBars, meter);
            const lines = gridDensity({
              meter,
              gridUnit: unit,
              pixelsPerQuarter: zoom,
              ...window,
              extent,
            });
            const pixels = (Math.min(window.to, extent) - window.from) * zoom;
            expect(lines.length).toBeLessThanOrEqual((2 * pixels) / MIN_LINE_GAP + 4);
            expect(lines.length).toBeLessThanOrEqual(600);
          });
        });
      });
    });
  });

  it('is sorted, without duplicates, inside the window, with each bar line on a bar', () => {
    const meter = { numerator: 3, denominator: 4 };
    [64, 12, 3, 0.5].forEach((zoom) => {
      const window = windowOf(zoom, 500, meter);
      const lines = gridDensity({
        meter,
        gridUnit: 0.25,
        pixelsPerQuarter: zoom,
        ...window,
        extent: 100_000 * 3,
      });
      const positions = lines.map((line) => line.at);
      expect(positions).toEqual([...new Set(positions)].sort((a, b) => a - b));
      expect(positions.every((at) => at >= window.from - 1e-6 && at <= window.to + 1e-6)).toBe(
        true
      );
      lines
        .filter((line) => line.kind === 'bar')
        .forEach((line) => expect((line.at / 3) % 1).toBeCloseTo(0, 6));
    });
  });

  it('draws bars and beats with dotted subdivisions only at the finest levels', () => {
    const meter = { numerator: 4, denominator: 4 };
    const at = (zoom: number, unit?: number) =>
      gridDensity({
        meter,
        gridUnit: unit,
        pixelsPerQuarter: zoom,
        from: 0,
        to: 8,
        extent: 100,
      });
    const fine = at(64, 0.25);
    expect(fine.find((line) => line.at === 0.25)).toMatchObject({ subdivision: true });
    expect(fine.find((line) => line.at === 1)).toMatchObject({ kind: 'beat', subdivision: false });
    expect(fine.find((line) => line.at === 4)).toMatchObject({ kind: 'bar', subdivision: false });
    const beats = at(32);
    expect(beats.some((line) => line.subdivision)).toBe(false);
    expect(beats.map((line) => line.at)).toContain(1);
    const bars = at(4);
    expect(bars.every((line) => line.kind === 'bar')).toBe(true);
  });

  it('puts bar numbers on bars 1 + k * step, bar 1 included, and nowhere else', () => {
    const meter = { numerator: 4, denominator: 4 };
    ZOOMS.forEach((zoom) => {
      const extent = BAR_LIMIT * 4;
      const step = barLabelStep(meter, zoom, extent);
      const lines = gridDensity({
        meter,
        pixelsPerQuarter: zoom,
        from: 0,
        to: 1200 / zoom,
        extent,
      });
      const labelled = lines.filter((line) => line.label !== undefined);
      expect(labelled[0]).toMatchObject({ at: 0, label: '1' });
      labelled.forEach((line) => {
        expect(line.kind).toBe('bar');
        expect((Number(line.label) - 1) % step).toBe(0);
      });
      // Every bar that should carry a number in the window does.
      lines
        .filter((line) => line.kind === 'bar' && Math.round(line.at / 4) % step === 0)
        .forEach((line) => expect(line.label).toBeDefined());
    });
  });

  it('prints no two labels closer than a label is wide, down to 5 digits at the far end', () => {
    METERS.forEach((meter) => {
      const bar = barQuarters(meter);
      const extent = BAR_LIMIT * bar;
      ZOOMS.forEach((zoom) => {
        const window = windowOf(zoom, 55_041, meter);
        const lines = gridDensity({ meter, pixelsPerQuarter: zoom, ...window, extent });
        const labelled = lines.filter((line) => line.label !== undefined);
        const width = 5 * LABEL_DIGIT_PIXELS + LABEL_PADDING_PIXELS;
        labelled.slice(1).forEach((line, index) => {
          expect((line.at - labelled[index].at) * zoom).toBeGreaterThanOrEqual(width - 1e-6);
        });
      });
    });
  });

  it('reads like 55041 ... 55105 far out in 4/4', () => {
    const meter = { numerator: 4, denominator: 4 };
    const extent = BAR_LIMIT * 4;
    const zoom = 1; // a bar is 4 px: labels every 16 bars
    const lines = gridDensity({
      meter,
      pixelsPerQuarter: zoom,
      from: 55_040 * 4,
      to: 55_105 * 4 + 4,
      extent,
    });
    const labels = lines.filter((line) => line.label).map((line) => line.label);
    expect(labels[0]).toBe('55041');
    expect(labels).toContain('55105');
    expect(labels.every((label) => (Number(label) - 1) % 16 === 0)).toBe(true);
  });

  it('thins labels independently of lines: every bar drawn, every second numbered', () => {
    const meter = { numerator: 4, denominator: 4 };
    // 12 px per quarter: bars 48 px apart (lines at every bar), a 5-digit number needs 56.
    const lines = gridDensity({
      meter,
      pixelsPerQuarter: 12,
      from: 0,
      to: 40,
      extent: BAR_LIMIT * 4,
    });
    const bars = lines.filter((line) => line.kind === 'bar');
    expect(bars.map((line) => line.at)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(bars.map((line) => line.label)).toEqual([
      '1',
      undefined,
      '3',
      undefined,
      '5',
      undefined,
      '7',
      undefined,
      '9',
      undefined,
      '11',
    ]);
  });

  it('draws nothing for an empty or reversed window and stops at the timeline end', () => {
    const meter = { numerator: 4, denominator: 4 };
    expect(gridDensity({ meter, pixelsPerQuarter: 64, from: 10, to: 5, extent: 100 })).toEqual([]);
    const lines = gridDensity({ meter, pixelsPerQuarter: 64, from: 0, to: 1000, extent: 8 });
    expect(Math.max(...lines.map((line) => line.at))).toBeLessThanOrEqual(8);
  });
});

describe('deep Bitwig adaptive grid & alternating bands', () => {
  const meter = { numerator: 4, denominator: 4 };

  it('subdivides automatically down past 1/32768 at deep zoom levels', () => {
    expect(MIN_ADAPTIVE_SUBDIVISION).toBe(1 / 16384);
    expect(adaptiveSubdivision(262_144)).toBeCloseTo(1 / 8192, 9);
    const level = gridLevel(meter, undefined, 262_144);
    expect(level.kind).toBe('subdivision');
    expect(level.spacing).toBeCloseTo(1 / 8192, 9);
    expect(formatGridLevel(level)).toBe('1/32768');
    expect(formatGridLevel(gridLevel(meter, undefined, 1))).toBe('4 bars');
  });

  it('shows alternating shade bands only for multi-bar subdivisions (> 1 bar)', () => {
    expect(adaptiveBandQuarters(meter, 8)).toBe(16); // 4 bars
    expect(adaptiveBandQuarters(meter, 16)).toBe(8); // 2 bars
    expect(adaptiveBandQuarters(meter, 48)).toBeNull(); // 100% zoom: <= 1 bar, no bands
    expect(adaptiveBandQuarters(meter, 96)).toBeNull();
    expect(adaptiveBandQuarters(meter, 200)).toBeNull();

    expect(
      adaptiveBands({
        meter,
        pixelsPerQuarter: 16,
        from: 0,
        to: 32,
        extent: 32,
      })
    ).toEqual([
      { index: 1, start: 8, width: 8 },
      { index: 3, start: 24, width: 8 },
    ]);

    expect(
      adaptiveBands({
        meter,
        pixelsPerQuarter: 48,
        from: 0,
        to: 16,
        extent: 32,
      })
    ).toEqual([]);
  });

  it('emits beat and subdivision ruler labels only when subLabels is enabled', () => {
    const lines = gridDensity({
      meter,
      pixelsPerQuarter: 128,
      from: 0,
      to: 4,
      extent: 16,
      subLabels: true,
    });
    expect(lines.find((line) => line.at === 0)?.label).toBe('1');
    expect(lines.find((line) => line.at === 1)?.label).toBe('1.2');
    expect(lines.find((line) => line.at === 0.25)).toMatchObject({ subdivision: true });
  });
});

describe('gridDensity with a chosen grid (W-125, 4/4, one bar at 64 px per quarter)', () => {
  const meter = { numerator: 4, denominator: 4 };
  const bar = (gridUnit: number | undefined) =>
    gridDensity({ meter, gridUnit, pixelsPerQuarter: 64, from: 0, to: 4, extent: 64 }).map(
      (line) => [
        Math.round(line.at * 1000) / 1000,
        line.kind === 'bar' ? 'bar' : line.subdivision ? 'sub' : 'beat',
      ]
    );

  it('1/4 triplet: triplet lines and bars, a beat only where it lands on a triplet line', () => {
    expect(bar(2 / 3)).toEqual([
      [0, 'bar'],
      [0.667, 'sub'],
      [1.333, 'sub'],
      [2, 'beat'],
      [2.667, 'sub'],
      [3.333, 'sub'],
      [4, 'bar'],
    ]);
  });

  it('1/2 triplet: its own lines, no beat lines', () => {
    expect(bar(4 / 3)).toEqual([
      [0, 'bar'],
      [1.333, 'sub'],
      [2.667, 'sub'],
      [4, 'bar'],
    ]);
  });

  it('1/2: a line every half bar, the middle one at beat weight', () => {
    expect(bar(2)).toEqual([
      [0, 'bar'],
      [2, 'beat'],
      [4, 'bar'],
    ]);
  });

  it('1/1: bar lines only', () => {
    expect(bar(4)).toEqual([
      [0, 'bar'],
      [4, 'bar'],
    ]);
  });

  it('1/1 in 2/4 (two bars long) keeps every bar line and its number', () => {
    const lines = gridDensity({
      meter: { numerator: 2, denominator: 4 },
      gridUnit: 4,
      pixelsPerQuarter: 64,
      from: 0,
      to: 8,
      extent: 64,
    });
    expect(lines.map((line) => [line.at, line.kind, line.label])).toEqual([
      [0, 'bar', '1'],
      [2, 'bar', '2'],
      [4, 'bar', '3'],
      [6, 'bar', '4'],
      [8, 'bar', '5'],
    ]);
  });

  it('Auto is unchanged: binary subdivisions plus every beat', () => {
    expect(bar(undefined).map(([at]) => at)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
  });
});
