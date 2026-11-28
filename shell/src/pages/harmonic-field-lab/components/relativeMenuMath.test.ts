import { describe, expect, it } from 'vitest';
import { ratioNote } from '../../../lib/harmonic-field';
import {
  centsStep,
  clampRingStart,
  largestPrime,
  layoutFor,
  metaDotPos,
  metaRadius,
  metaRange,
  navMove,
  signedCents,
  spreadAngle,
  trueAngle,
  type MetaDot,
  type MetaGeometry,
} from './relativeMenuMath';

describe('relativeMenuMath', () => {
  it('clampRingStart and navMove handle ring-navigation keys and modifiers', () => {
    expect(clampRingStart(-3)).toBe(0);
    expect(clampRingStart(2.6)).toBe(3);

    expect(
      navMove({ code: 'Digit3', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false })
    ).toEqual({ dir: 1, prime: 0 });
    expect(
      navMove({ code: 'Digit2', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false })
    ).toEqual({ dir: -1, prime: 1 });
    expect(
      navMove({ code: 'Digit3', shiftKey: true, ctrlKey: true, metaKey: false, altKey: false })
    ).toEqual({ dir: 1, prime: 5 });
    expect(
      navMove({ code: 'Digit3', shiftKey: false, ctrlKey: false, metaKey: false, altKey: true })
    ).toBeNull();
    expect(
      navMove({ code: 'KeyA', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false })
    ).toBeNull();
  });

  it('computes largestPrime, centsStep, and signedCents', () => {
    expect(largestPrime('1/1')).toBe(2);
    expect(largestPrime('7/6')).toBe(7);
    expect(largestPrime('35/32')).toBe(7);

    expect(centsStep(6)).toBe(1);
    expect(centsStep(120)).toBe(20);
    expect(centsStep(1000)).toBe(100);

    expect(signedCents(9.86)).toBe('+9.9 c');
    expect(signedCents(-7.74)).toBe('−7.7 c');
  });

  it('computes band angles and responsive layout geometry', () => {
    expect(spreadAngle(0, 4)).toBe(45);
    expect(spreadAngle(3, 4)).toBe(315);
    expect(trueAngle(300, 1200)).toBe(90);
    expect(trueAngle(-300, 1200)).toBe(270);

    const cramped = layoutFor(2, 160, 260);
    const spacious = layoutFor(2, 160, 1200);
    expect(cramped.f).toBeLessThanOrEqual(1);
    expect(cramped.scale).toBeLessThanOrEqual(1);
    expect(spacious.f).toBe(1);
    expect(spacious.scale).toBe(1);
    expect(spacious.bands.length).toBe(9);
  });

  it('computes metaRange, metaRadius, and metaDotPos', () => {
    const ratio = (n: number, d: number, odd: number) => ({
      n,
      d,
      text: `${n}/${d}`,
      note: ratioNote(n, d),
      odd,
      tenney: Math.log2(n * d),
    });
    const dots: MetaDot[] = [
      { ratio: ratio(1, 1, 1), offsetC: 0, v: 0, prime: 2, isCenter: true },
      { ratio: ratio(3, 2, 3), offsetC: 200, v: 5, prime: 3, isCenter: false },
    ];
    expect(metaRange(dots)).toEqual({ lo: 0, hi: 5 });
    expect(metaRange([])).toEqual({ lo: 0, hi: 0 });

    const geo: MetaGeometry = {
      measure: 'odd',
      scale: 'linear',
      C: 500,
      rMin: 100,
      rMax: 300,
      lo: 0,
      hi: 10,
      zero: 0,
      sign: 1,
      arc: 360,
      spanC: 1200,
    };
    expect(metaRadius(geo, 5)).toBeCloseTo(200);
    const pos = metaDotPos(geo, { v: 5, offsetC: 300 });
    expect(pos.x).toBeCloseTo(700);
    expect(pos.y).toBeCloseTo(500);
  });
});
