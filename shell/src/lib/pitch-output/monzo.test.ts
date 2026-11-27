import { describe, expect, it } from 'vitest';
import { monzoToCents, monzoToHz, monzoToOctaves, REF_HZ_C4 } from './monzo';

function relErr(a: number, b: number): number {
  return Math.abs(a - b) / Math.abs(b);
}

describe('monzo to Hz', () => {
  it('3/2 is a perfect fifth above the reference', () => {
    expect(relErr(monzoToHz({ 2: -1, 3: 1 }), REF_HZ_C4 * 1.5)).toBeLessThan(1e-12);
  });

  it('keeps 10001/10000 distinct from 1/1', () => {
    const monzo = { 73: 1, 137: 1, 2: -4, 5: -4 };
    expect(monzoToHz(monzo)).not.toBe(monzoToHz({}));
    expect(Math.abs(monzoToCents(monzo) - 0.1731)).toBeLessThan(1e-4);
    expect(Math.abs(monzoToCents(monzo) - 1200 * Math.log2(10001 / 10000))).toBeLessThan(1e-9);
  });

  it('handles large primes without overflow', () => {
    const hz = monzoToHz({ 10007: 1, 10009: -1, 2: 3 });
    expect(Number.isFinite(hz)).toBe(true);
    const expected = REF_HZ_C4 * 2 ** (3 + Math.log2(10007) - Math.log2(10009));
    expect(relErr(hz, expected)).toBeLessThan(1e-12);
  });

  it('empty monzo is exactly the reference; zero exponents are ignored', () => {
    expect(monzoToHz({})).toBe(REF_HZ_C4);
    expect(monzoToOctaves({ 3: 0 })).toBe(monzoToOctaves({}));
    expect(monzoToHz({ 3: 0 })).toBe(REF_HZ_C4);
  });

  it('honors a custom reference', () => {
    expect(monzoToHz({}, 440)).toBe(440);
    expect(relErr(monzoToHz({ 2: 1 }, 100), 200)).toBeLessThan(1e-12);
  });
});
