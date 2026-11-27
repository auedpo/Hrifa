import { describe, expect, it } from 'vitest';
import { REF_HZ_C4, monzoToHz } from './monzo';
import {
  MIDICENTS_C4,
  centsPitch,
  edoPitch,
  isPitch,
  isPlainMonzo,
  monzoEquals,
  monzoPitch,
  pitchAddCents,
  pitchAddEdoSteps,
  pitchAddMonzo,
  pitchAddOctaves,
  pitchEquals,
  pitchFromMidicents,
  pitchToCents,
  pitchToHz,
  pitchToMidicents,
  pitchToOctaves,
  sanitizePitch,
} from './pitch';

function relErr(a: number, b: number): number {
  return Math.abs(a - b) / Math.abs(b);
}

describe('Pitch origin and conversions', () => {
  it('places all three variants at 0 = C4 (REF_HZ_C4 / 6000 midicents)', () => {
    const origins = [monzoPitch({}), edoPitch(12, 0), edoPitch(31, 0), centsPitch(0)];
    for (const p of origins) {
      expect(pitchToOctaves(p)).toBe(0);
      expect(pitchToCents(p)).toBe(0);
      expect(pitchToMidicents(p)).toBe(MIDICENTS_C4);
      expect(pitchToHz(p)).toBe(REF_HZ_C4);
    }
  });

  it('applies custom refHz at the audio boundary without storing it', () => {
    const fifth = monzoPitch({ 2: -1, 3: 1 });
    expect(pitchToHz(monzoPitch({}), 256)).toBe(256);
    expect(relErr(pitchToHz(fifth, 100), 150)).toBeLessThan(1e-12);
    expect(relErr(pitchToHz(edoPitch(12, 9), 261.6255653005986), 440)).toBeLessThan(1e-12);
  });

  it('supports negative pitches below C4 down to MIDI 0 (-6000 cents)', () => {
    expect(pitchToMidicents(edoPitch(12, -60))).toBe(0);
    expect(pitchToMidicents(centsPitch(-6000))).toBe(0);
    expect(pitchToMidicents(monzoPitch({ 2: -5 }))).toBe(0);
    expect(pitchFromMidicents(0)).toEqual({ kind: 'cents', cents: -6000 });
    expect(pitchFromMidicents(6900)).toEqual({ kind: 'cents', cents: 900 });
  });

  it('preserves high-odd-limit sub-cent ratios in Float64 Hz', () => {
    const comma = monzoPitch({ 2: -4, 5: -4, 73: 1, 137: 1 });
    const unison = monzoPitch({});
    expect(pitchToHz(comma)).toBe(monzoToHz(comma.monzo));
    expect(pitchToHz(comma)).not.toBe(pitchToHz(unison));
    expect(Math.abs(pitchToCents(comma) - 1200 * Math.log2(10001 / 10000))).toBeLessThan(1e-9);
    const c6 = monzoPitch({ 2: 2 });
    const c6Comma = pitchAddOctaves(comma, 2);
    expect(pitchToHz(c6Comma) - pitchToHz(c6)).toBeCloseTo(REF_HZ_C4 * 4 * (1 / 10000), 9);
  });
});

describe('Pitch exact transposition', () => {
  it('preserves monzo and edo across octave shifts', () => {
    const comma = monzoPitch({ 2: -4, 5: -4, 73: 1, 137: 1 });
    expect(pitchAddOctaves(comma, 2)).toEqual({
      kind: 'monzo',
      monzo: { 2: -2, 5: -4, 73: 1, 137: 1 },
    });
    expect(pitchAddOctaves(edoPitch(31, 5), -1)).toEqual({ kind: 'edo', edo: 31, step: -26 });
    expect(pitchAddOctaves(centsPitch(350), 1)).toEqual({ kind: 'cents', cents: 1550 });
    expect(pitchAddOctaves(comma, 0.5)).toEqual({
      kind: 'cents',
      cents: pitchToCents(comma) + 600,
    });
  });

  it('transposes monzo by prime exponents and drops zeros', () => {
    const fifth = monzoPitch({ 2: -1, 3: 1 });
    const fourth = { 2: 2, 3: -1 };
    expect(pitchAddMonzo(fifth, fourth)).toEqual({ kind: 'monzo', monzo: { 2: 1 } });
    const fallback = pitchAddMonzo(edoPitch(12, 0), { 2: -1, 3: 1 });
    expect(fallback.kind).toBe('cents');
    expect(pitchToCents(fallback)).toBeCloseTo(1200 * Math.log2(1.5), 12);
  });

  it('transposes edo by steps when EDO matches and falls back to cents otherwise', () => {
    expect(pitchAddEdoSteps(edoPitch(19, 4), 19, 3)).toEqual({ kind: 'edo', edo: 19, step: 7 });
    expect(pitchAddEdoSteps(edoPitch(19, 0), 12, 7)).toEqual({ kind: 'cents', cents: 700 });
    expect(pitchAddEdoSteps(monzoPitch({}), 12, 7)).toEqual({ kind: 'cents', cents: 700 });
  });

  it('preserves variant on zero or exact-octave cent shifts and falls back otherwise', () => {
    const comma = monzoPitch({ 2: -4, 3: 4, 5: -1 });
    expect(pitchAddCents(comma, 0)).toEqual(comma);
    expect(pitchAddCents(comma, 1200)).toEqual({
      kind: 'monzo',
      monzo: { 2: -3, 3: 4, 5: -1 },
    });
    expect(pitchAddCents(edoPitch(12, 4), -2400)).toEqual({ kind: 'edo', edo: 12, step: -20 });
    expect(pitchAddCents(edoPitch(12, 4), 50)).toEqual({ kind: 'cents', cents: 450 });
  });
});

describe('Pitch equality and validation', () => {
  it('checks structural variant equality', () => {
    expect(pitchEquals(monzoPitch({ 2: 1 }), monzoPitch({ 2: 1, 3: 0 }))).toBe(true);
    expect(pitchEquals(monzoPitch({ 2: 1 }), edoPitch(12, 12))).toBe(false);
    expect(pitchEquals(edoPitch(12, 12), centsPitch(1200))).toBe(false);
    expect(monzoEquals({ 2: 1 }, { 2: 1, 5: 0 })).toBe(true);
  });

  it('validates and sanitizes Pitch values', () => {
    expect(isPlainMonzo({ 2: -1, 3: 1 })).toBe(true);
    expect(isPlainMonzo({ 4: 1 })).toBe(false);
    expect(isPlainMonzo({ '02': 1 })).toBe(false);
    expect(isPlainMonzo({ 2: 1.5 })).toBe(false);

    expect(isPitch({ kind: 'monzo', monzo: { 3: 1, 5: 0 } })).toBe(true);
    expect(sanitizePitch({ kind: 'monzo', monzo: { 3: 1, 5: 0 } })).toEqual({
      kind: 'monzo',
      monzo: { 3: 1 },
    });
    expect(isPitch({ kind: 'edo', edo: 0, step: 1 })).toBe(false);
    expect(isPitch({ kind: 'edo', edo: 12.5, step: 1 })).toBe(false);
    expect(isPitch({ kind: 'cents', cents: Number.NaN })).toBe(false);
    expect(sanitizePitch({ kind: 'cents', cents: Number.POSITIVE_INFINITY })).toBeNull();
    expect(sanitizePitch(6000)).toBeNull();
  });
});
