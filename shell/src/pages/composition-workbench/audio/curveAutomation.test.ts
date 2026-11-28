import { describe, expect, it } from 'vitest';
import { musicalPosition } from '../musicalTime';
import { collectAutomationRamps, evaluateCurveAt } from './curveAutomation';

describe('curveAutomation', () => {
  const points = [
    { atQuarters: 0, value: 0 },
    { atQuarters: 2, value: 1 },
    { atQuarters: 4, value: 0.25 },
  ];

  it('evaluates piecewise-linear curve values and clamps outside endpoints', () => {
    expect(evaluateCurveAt([], 1)).toBeUndefined();
    expect(evaluateCurveAt(points, -1)).toBe(0);
    expect(evaluateCurveAt(points, 1)).toBeCloseTo(0.5);
    expect(evaluateCurveAt(points, 3)).toBeCloseTo(0.625);
    expect(evaluateCurveAt(points, 8)).toBe(0.25);
  });

  it('collects lookahead automation ramps for channel and insert parameters', () => {
    const tempoMap = [{ at: musicalPosition(0), bpm: 120 }];
    const ramps = collectAutomationRamps(
      [
        {
          busId: 't1',
          paramPath: 'insert:ins-1:cutoffHz',
          points: [
            { atQuarters: 0, value: 400 },
            { atQuarters: 2, value: 2400 },
          ],
        },
      ],
      1,
      2.5,
      10,
      0.5,
      tempoMap
    );
    expect(ramps.length).toBeGreaterThanOrEqual(2);
    expect(ramps[0]).toMatchObject({
      busId: 't1',
      paramPath: 'insert:ins-1:cutoffHz',
      value: 1400,
      atAudioTime: 10,
    });
    expect(ramps[1]).toMatchObject({ value: 2400, atAudioTime: 10.5 });
  });
});
