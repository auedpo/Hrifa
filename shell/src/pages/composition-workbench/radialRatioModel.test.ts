import { describe, expect, it } from 'vitest';
import { ratioNote } from '../../lib/harmonic-field';
import { edoPitch, monzoPitch, pitchToMidicents } from '../../lib/pitch-output/pitch';
import {
  RADIAL_BAR_HEIGHT,
  RADIAL_BELOW_ARC_PX,
  RADIAL_DEADZONE_PX,
  RADIAL_HUB_R,
  RADIAL_WHEEL_STEP_PX,
  clampRadialCenter,
  computeRadialGeometry,
  computeUnfoldedLanding,
  hitTestRadialOffset,
  jumpPrimeRing,
  parseRadialTypedInput,
  pitchToHarmonicNote,
  placeRadialMenuBesideNote,
  polarPoint,
  radialLabelSpec,
  ringGroupsFor,
  stepWheelAccumulator,
} from './radialRatioModel';

describe('radialRatioModel', () => {
  it('computes unfolded landings in monzo pitch-space (above multiplies, below divides)', () => {
    const c4 = monzoPitch({});
    const fifth = ratioNote(3, 2);

    const above = computeUnfoldedLanding(c4, fifth, 'above');
    expect(above.pitch).toEqual(monzoPitch({ '2': -1, '3': 1 }));
    expect(above.label).toBe('3/2');
    expect(above.monzoText).toBe('[2^-1 3^1]');
    expect(above.pitchMidicents).toBeCloseTo(6701.955, 2);
    expect(above.clockCents).toBeCloseTo(701.955, 2);

    const below = computeUnfoldedLanding(c4, fifth, 'below');
    expect(below.pitch).toEqual(monzoPitch({ '2': 1, '3': -1 }));
    expect(below.label).toBe('2/3');
    expect(below.monzoText).toBe('[2^1 3^-1]');
    expect(below.pitchMidicents).toBeCloseTo(5298.045, 2);
    expect(below.clockCents).toBeCloseTo(498.045, 2);
  });

  it('stacks cleanly above an existing octave-shifted ratio without octave folding', () => {
    const g4 = monzoPitch({ '2': -1, '3': 1 });
    const fifth = ratioNote(3, 2);
    const stacked = computeUnfoldedLanding(g4, fifth, 'above');
    expect(stacked.pitch).toEqual(monzoPitch({ '2': -2, '3': 2 }));
    expect(stacked.label).toBe('9/4');
    expect(stacked.pitchMidicents).toBeGreaterThan(7400);
    // 9/4 mod 1200c = 9/8 (~203.91 c), clock dot reflects pitch class
    expect(stacked.clockCents).toBeCloseTo(203.91, 2);
    expect(stacked.clockDegrees).toBeCloseTo((203.91 / 1200) * 360, 1);
  });

  it('maps exact integer-octave EDO pitches to monzos and non-octave EDO pitches to cents', () => {
    const c4Edo = pitchToHarmonicNote(edoPitch(12, 0));
    expect(c4Edo.m).toEqual({});

    const c5Edo = pitchToHarmonicNote(edoPitch(12, 12));
    expect(c5Edo.m).toEqual({ '2': 1 });

    const d4Edo = pitchToHarmonicNote(edoPitch(12, 2));
    expect(d4Edo.m).toBeNull();
    expect(d4Edo.c).toBeCloseTo(200, 6);

    const exactFromC4 = computeUnfoldedLanding(edoPitch(12, 0), ratioNote(5, 4), 'above');
    expect(exactFromC4.pitch).toEqual(monzoPitch({ '2': -2, '5': 1 }));

    const temperedFromD4 = computeUnfoldedLanding(edoPitch(12, 2), ratioNote(3, 2), 'above');
    expect(temperedFromD4.pitch.kind).toBe('cents');
    expect(pitchToMidicents(temperedFromD4.pitch)).toBeCloseTo(6901.955, 4);
  });

  it('positions 600c at 6 o clock (180 deg) on the hub clock ring', () => {
    const tritone = { m: null, c: 600 };
    const landed = computeUnfoldedLanding(monzoPitch({}), tritone, 'above');
    expect(landed.clockCents).toBeCloseTo(600, 6);
    expect(landed.clockDegrees).toBeCloseTo(180, 6);
    const pt = polarPoint(100, 38, landed.clockDegrees);
    expect(pt.x).toBeCloseTo(100, 6);
    expect(pt.y).toBeCloseTo(138, 6);
  });

  it('auto-sizes 2-4 rings inside viewport bounds and scales gracefully when tight', () => {
    const large = computeRadialGeometry({ width: 960, height: 600 });
    expect(large.ringCount).toBe(4);
    expect(large.scale).toBe(1);

    const medium = computeRadialGeometry({ width: 760, height: 460 });
    expect(medium.ringCount).toBe(3);
    expect(medium.scale).toBe(1);

    const compact = computeRadialGeometry({ width: 320, height: 320 });
    expect(compact.ringCount).toBe(2);
    expect(compact.scale).toBeGreaterThan(0);
    expect(compact.scale).toBeLessThanOrEqual(1);
  });

  it('places the menu beside the note column and clamps inside viewport edges', () => {
    const vp = { width: 900, height: 500 };
    const rightSide = placeRadialMenuBesideNote(
      { left: 100, top: 220, width: 80, height: 18 },
      vp,
      150
    );
    expect(rightSide.cx).toBeGreaterThan(180 + 150);

    const leftSide = placeRadialMenuBesideNote(
      { left: 700, top: 220, width: 80, height: 18 },
      vp,
      150
    );
    expect(leftSide.cx).toBeLessThan(700 - 150);

    const clamped = clampRadialCenter(895, 5, vp, 150);
    expect(clamped.cx).toBeLessThanOrEqual(900 - 160);
    expect(clamped.cy).toBeGreaterThanOrEqual(150 + RADIAL_BAR_HEIGHT + 10);
  });

  it('jumps cleanly across prime odd-limit rings and projects clock relative to anchor when enabled', () => {
    const firstPrime = jumpPrimeRing(0, 1);
    expect(ringGroupsFor(firstPrime, 1)[0].label).toBe('17');
    const secondPrime = jumpPrimeRing(firstPrime, 1);
    expect(ringGroupsFor(secondPrime, 1)[0].label).toBe('19');
    expect(jumpPrimeRing(firstPrime, -1)).toBe(0);

    const g4 = monzoPitch({ '2': -1, '3': 1 });
    const majThird = ratioNote(5, 4);
    const abs = computeUnfoldedLanding(g4, majThird, 'above');
    expect(abs.clockCents).toBeCloseTo(1088.2687, 2);

    const rel = computeUnfoldedLanding(g4, majThird, 'above', { anchorAsUnison: true });
    expect(rel.pitch).toEqual(monzoPitch({ '2': -3, '3': 1, '5': 1 }));
    expect(rel.relativeLabel).toBe('5/4');
    expect(rel.clockCents).toBeCloseTo(386.3137, 2);
  });

  it('rotates dense band labels along the radial spoke without rendering upside down', () => {
    const sparse = radialLabelSpec(200, 48, 82, 90, 4, '3/2', 1);
    expect(sparse.rotateDeg).toBeNull();

    const denseRight = radialLabelSpec(200, 48, 82, 45, 24, '17/16', 1);
    expect((2 * Math.PI * 65) / 24).toBeLessThan(RADIAL_BELOW_ARC_PX);
    expect(denseRight.rotateDeg).toBe(-45);
    expect(denseRight.compact).toBe(true);

    const denseLeft = radialLabelSpec(200, 48, 82, 225, 24, '17/16', 1);
    expect(denseLeft.rotateDeg).toBe(315);
  });

  it('hit-tests offset flick vectors respecting deadzone, ring band, and wedge angle', () => {
    const geo = computeRadialGeometry({ width: 900, height: 520 }, 3);
    const groups = ringGroupsFor(0, geo.ringCount);
    expect(groups.map((g) => g.label)).toEqual(['3–5', '7–9', '11–15']);

    // Inside deadzone -> null
    expect(hitTestRadialOffset(10, 10, geo.bands, groups, 1, RADIAL_DEADZONE_PX)).toBeNull();

    // Right at 12 o'clock on band 1 (midR = 44 + 4 + 17 = 65 px, straight up => dy = -65)
    const firstBandMid = (geo.bands[0][0] + geo.bands[0][1]) / 2;
    expect(RADIAL_HUB_R).toBe(44);
    const hit0 = hitTestRadialOffset(0.1, -firstBandMid, geo.bands, groups, 1);
    expect(hit0?.bandIdx).toBe(0);
    expect(hit0?.ratio).toBe(groups[0].ratios[0]);

    // Straight down (180 deg) lands near the middle ratio (e.g. around tritone/fifth boundary)
    const hitMid = hitTestRadialOffset(0, firstBandMid, geo.bands, groups, 1);
    expect(hitMid?.bandIdx).toBe(0);
    expect(hitMid?.ratio).toBe(groups[0].ratios[Math.floor(groups[0].ratios.length / 2)]);
  });

  it('accumulates wheel delta cleanly: scroll up (deltaY < 0) steps more complex (+1)', () => {
    let state = stepWheelAccumulator(0, -20);
    expect(state.steps).toBe(0);
    state = stepWheelAccumulator(state.accum, -20);
    expect(state.steps).toBe(1);
    expect(state.accum).toBe(0);

    const down = stepWheelAccumulator(0, RADIAL_WHEEL_STEP_PX * 2);
    expect(down.steps).toBe(-2);
  });

  it('parses floating ratio and cents input', () => {
    expect(parseRadialTypedInput('')).toEqual({ status: 'empty' });
    const ratio = parseRadialTypedInput('7/6');
    expect(ratio).toMatchObject({
      status: 'ok',
      label: '7/6',
      note: { m: { '2': -1, '3': -1, '7': 1 } },
    });
    const cents = parseRadialTypedInput('350c');
    expect(cents).toMatchObject({ status: 'ok' });
    expect((cents as { note: { c: number } }).note.c).toBeCloseTo(350, 6);
    expect(parseRadialTypedInput('abc').status).toBe('invalid');
  });
});
