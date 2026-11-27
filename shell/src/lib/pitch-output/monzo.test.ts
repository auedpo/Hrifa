import { describe, expect, it } from 'vitest';
import { monzoAddOctaves, monzoToCents, monzoToHz, monzoToOctaves, REF_HZ_C4 } from './monzo';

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

describe('monzoAddOctaves', () => {
  it('removes the key 2 when the result is 0', () => {
    expect(monzoAddOctaves({ 2: -1, 3: 1 }, 1)).toEqual({ 3: 1 });
  });

  it('zero octaves returns an equal copy, not the same object', () => {
    const input = { 2: -1, 3: 1 };
    const out = monzoAddOctaves(input, 0);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('never mutates the input', () => {
    const input = { 2: -1, 3: 1 };
    monzoAddOctaves(input, 2);
    expect(input).toEqual({ 2: -1, 3: 1 });
  });

  it('adds the key 2 when absent, and goes negative', () => {
    expect(monzoAddOctaves({ 3: 1 }, 3)).toEqual({ 2: 3, 3: 1 });
    expect(monzoAddOctaves({ 3: 1 }, -1)).toEqual({ 2: -1, 3: 1 });
  });

  it('multiplies the frequency by 2 ** n', () => {
    const input = { 2: -1, 3: 1 };
    for (const n of [-2, 1, 3]) {
      expect(relErr(monzoToHz(monzoAddOctaves(input, n)), monzoToHz(input) * 2 ** n)).toBeLessThan(
        1e-12
      );
    }
  });
});
