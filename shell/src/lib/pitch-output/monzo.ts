import type { Monzo } from '../harmonic-field/types';

/** Reference pitch for 1/1: C4 in 12-TET at A4 = 440 Hz. */
export const REF_HZ_C4 = 261.6255653005986;

/**
 * Octaves above the 1/1 reference: the sum of exponent * log2(prime).
 * Never multiplies prime powers into integers, so huge primes stay finite.
 */
export function monzoToOctaves(monzo: Monzo): number {
  let octaves = 0;
  for (const [prime, exp] of Object.entries(monzo)) {
    if (exp === 0) {
      continue;
    }
    octaves += exp * Math.log2(Number(prime));
  }
  return octaves;
}

/** Frequency in Hz of a monzo, with the empty monzo (1/1) at refHz. */
export function monzoToHz(monzo: Monzo, refHz = REF_HZ_C4): number {
  return refHz * 2 ** monzoToOctaves(monzo);
}

/** Cents above the 1/1 reference (1200 per octave). */
export function monzoToCents(monzo: Monzo): number {
  return 1200 * monzoToOctaves(monzo);
}
