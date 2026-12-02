import { describe, expect, it } from 'vitest';
import { meterBarQuarters, meterBeatQuarters, meterGridBeats } from './meterClicks';

describe('meterGridBeats', () => {
  it('lists the beats in a half-open range, accent on the bar start', () => {
    const beats = meterGridBeats('4/4', 0, 5);
    expect(beats.map((beat) => beat.quarters)).toEqual([0, 1, 2, 3, 4]);
    expect(beats.map((beat) => beat.accented)).toEqual([true, false, false, false, true]);
  });

  it('includes a beat on the start edge and leaves out one on the end edge', () => {
    expect(meterGridBeats('4/4', 2, 4).map((beat) => beat.quarters)).toEqual([2, 3]);
  });

  it('adjacent ranges neither drop nor double a beat, even with float edges', () => {
    const edge = 0.1 * 3 * 10;
    const left = meterGridBeats('4/4', 0, edge + 1e-12);
    const right = meterGridBeats('4/4', edge + 1e-12, 6);
    expect([...left, ...right].map((beat) => beat.quarters)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('floor-mods negative positions (the count-in bar)', () => {
    const beats = meterGridBeats('4/4', -4, 0);
    expect(beats.map((beat) => beat.quarters)).toEqual([-4, -3, -2, -1]);
    expect(beats.map((beat) => beat.accented)).toEqual([true, false, false, false]);
  });

  it('6/8 beats are eighths, six per bar', () => {
    expect(meterBeatQuarters('6/8')).toBe(0.5);
    expect(meterBarQuarters('6/8')).toBe(3);
    const beats = meterGridBeats('6/8', 0, 3.5);
    expect(beats.map((beat) => beat.accented)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it('returns nothing for an empty range', () => {
    expect(meterGridBeats('4/4', 3, 3)).toEqual([]);
  });

  it('a chunk edge a hair past a beat neither drops nor doubles it (6/8 and 3/2; M6 review)', () => {
    const count = (meter: string, edge: number, beatQ: number) =>
      [...meterGridBeats(meter, 0, edge), ...meterGridBeats(meter, edge, 8)].filter(
        (beat) => Math.abs(beat.quarters - beatQ) < 1e-6
      ).length;
    for (const nudge of [-1.5e-9, -0.7e-9, 0, 0.7e-9, 1.5e-9]) {
      expect(count('6/8', 3 + nudge, 3)).toBe(1);
      expect(count('3/2', 4 + nudge, 4)).toBe(1);
    }
  });
});
