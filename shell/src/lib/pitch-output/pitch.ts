import type { Monzo } from '../harmonic-field/types';
import { REF_HZ_C4, monzoAddOctaves, monzoToOctaves } from './monzo';

/** Midicents of 1/1 (C4 in 12-TET at A4 = 440 Hz), used only at UI and legacy edges. */
export const MIDICENTS_C4 = 6000;

export interface MonzoPitch {
  kind: 'monzo';
  monzo: Monzo;
}

export interface EdoPitch {
  kind: 'edo';
  edo: number;
  step: number;
}

export interface CentsPitch {
  kind: 'cents';
  cents: number;
}

/**
 * Canonical pitch representation relative to 0 = C4 (1/1).
 * Negative step or cents values lie below C4 (down to -6000 = MIDI 0 on the 12-EDO roll).
 * No Hz or reference frequency is stored here; `REF_HZ_C4` is applied only at the audio boundary.
 */
export type Pitch = MonzoPitch | EdoPitch | CentsPitch;

function cleanMonzo(monzo: Monzo): Monzo {
  const out: Monzo = {};
  for (const [prime, exp] of Object.entries(monzo)) {
    if (exp !== 0) {
      out[prime] = exp;
    }
  }
  return out;
}

export function monzoPitch(monzo: Monzo): MonzoPitch {
  return { kind: 'monzo', monzo: cleanMonzo(monzo) };
}

export function edoPitch(edo: number, step: number): EdoPitch {
  return { kind: 'edo', edo, step };
}

export function centsPitch(cents: number): CentsPitch {
  return { kind: 'cents', cents };
}

/** Converts legacy or roll midicents (where C4 = 6000) into a `cents` Pitch relative to C4. */
export function pitchFromMidicents(midicents: number): CentsPitch {
  return { kind: 'cents', cents: midicents - MIDICENTS_C4 };
}

/** Octaves above 1/1 (C4). */
export function pitchToOctaves(pitch: Pitch): number {
  switch (pitch.kind) {
    case 'monzo':
      return monzoToOctaves(pitch.monzo);
    case 'edo':
      return pitch.step / pitch.edo;
    case 'cents':
      return pitch.cents / 1200;
  }
}

/**
 * Frequency in Hz for a pitch, with 1/1 (0) at `refHz` (defaulting to C4 = 261.6255653005986 Hz).
 * `refHz` is strictly an audio-boundary parameter, never stored in `Pitch`.
 */
export function pitchToHz(pitch: Pitch, refHz = REF_HZ_C4): number {
  return refHz * 2 ** pitchToOctaves(pitch);
}

/** Cents relative to 1/1 (C4 = 0). */
export function pitchToCents(pitch: Pitch): number {
  switch (pitch.kind) {
    case 'monzo':
      return 1200 * monzoToOctaves(pitch.monzo);
    case 'edo':
      return (pitch.step * 1200) / pitch.edo;
    case 'cents':
      return pitch.cents;
  }
}

/** Absolute midicents (C4 = 6000) for UI roll placement, 12-EDO labels, and SoundFont MIDI edges. */
export function pitchToMidicents(pitch: Pitch): number {
  return MIDICENTS_C4 + pitchToCents(pitch);
}

/** Shifts a pitch by whole octaves while preserving `monzo` and `edo` exactness. */
export function pitchAddOctaves(pitch: Pitch, octaves: number): Pitch {
  if (!Number.isInteger(octaves)) {
    return { kind: 'cents', cents: pitchToCents(pitch) + octaves * 1200 };
  }
  switch (pitch.kind) {
    case 'monzo':
      return { kind: 'monzo', monzo: monzoAddOctaves(pitch.monzo, octaves) };
    case 'edo':
      return { kind: 'edo', edo: pitch.edo, step: pitch.step + octaves * pitch.edo };
    case 'cents':
      return { kind: 'cents', cents: pitch.cents + octaves * 1200 };
  }
}

/** Transposes a `monzo` pitch by exact prime exponents; non-monzo pitches fall back to `cents`. */
export function pitchAddMonzo(pitch: Pitch, delta: Monzo): Pitch {
  if (pitch.kind !== 'monzo') {
    return { kind: 'cents', cents: pitchToCents(pitch) + 1200 * monzoToOctaves(delta) };
  }
  const out: Monzo = { ...pitch.monzo };
  for (const [prime, exp] of Object.entries(delta)) {
    if (exp === 0) {
      continue;
    }
    const next = (out[prime] ?? 0) + exp;
    if (next === 0) {
      delete out[prime];
    } else {
      out[prime] = next;
    }
  }
  return { kind: 'monzo', monzo: cleanMonzo(out) };
}

/** Transposes an `edo` pitch by integer steps when `edo` matches; otherwise falls back to `cents`. */
export function pitchAddEdoSteps(pitch: Pitch, edo: number, steps: number): Pitch {
  if (pitch.kind === 'edo' && pitch.edo === edo && Number.isInteger(steps)) {
    return { kind: 'edo', edo, step: pitch.step + steps };
  }
  return { kind: 'cents', cents: pitchToCents(pitch) + (steps * 1200) / edo };
}

/**
 * Transposes by cents. Zero or exact-octave shifts preserve `monzo` and `edo`;
 * non-octave shifts fall back to `cents`.
 */
export function pitchAddCents(pitch: Pitch, deltaCents: number): Pitch {
  if (deltaCents === 0) {
    return pitch.kind === 'monzo' ? monzoPitch(pitch.monzo) : { ...pitch };
  }
  if ((pitch.kind === 'monzo' || pitch.kind === 'edo') && Number.isInteger(deltaCents / 1200)) {
    return pitchAddOctaves(pitch, deltaCents / 1200);
  }
  return { kind: 'cents', cents: pitchToCents(pitch) + deltaCents };
}

export function monzoEquals(a: Monzo, b: Monzo): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if ((a[k] ?? 0) !== (b[k] ?? 0)) {
      return false;
    }
  }
  return true;
}

/** Structural equality: two pitches match only when they share the same variant and coordinates. */
export function pitchEquals(a: Pitch, b: Pitch): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case 'monzo':
      return monzoEquals(a.monzo, (b as MonzoPitch).monzo);
    case 'edo': {
      const other = b as EdoPitch;
      return a.edo === other.edo && a.step === other.step;
    }
    case 'cents':
      return a.cents === (b as CentsPitch).cents;
  }
}

function isPrime(n: number): boolean {
  if (!Number.isSafeInteger(n) || n < 2) {
    return false;
  }
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) {
      return false;
    }
  }
  return true;
}

/** True when `value` is a plain object mapping canonical decimal prime strings to safe integer exponents. */
export function isPlainMonzo(value: unknown): value is Monzo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 64) {
    return false;
  }
  return entries.every(([k, v]) => {
    if (!/^[1-9]\d*$/.test(k)) {
      return false;
    }
    const prime = Number(k);
    return isPrime(prime) && typeof v === 'number' && Number.isSafeInteger(v);
  });
}

export function isPitch(value: unknown): value is Pitch {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Partial<Pitch>;
  switch (candidate.kind) {
    case 'monzo':
      return isPlainMonzo((candidate as Partial<MonzoPitch>).monzo);
    case 'edo': {
      const edo = (candidate as Partial<EdoPitch>).edo;
      const step = (candidate as Partial<EdoPitch>).step;
      return (
        typeof edo === 'number' &&
        Number.isSafeInteger(edo) &&
        edo >= 1 &&
        typeof step === 'number' &&
        Number.isFinite(step)
      );
    }
    case 'cents': {
      const cents = (candidate as Partial<CentsPitch>).cents;
      return typeof cents === 'number' && Number.isFinite(cents);
    }
    default:
      return false;
  }
}

/** Validates and normalizes an untrusted value into a clean `Pitch`, or `null` if invalid. */
export function sanitizePitch(value: unknown): Pitch | null {
  if (!isPitch(value)) {
    return null;
  }
  switch (value.kind) {
    case 'monzo':
      return monzoPitch(value.monzo);
    case 'edo':
      return edoPitch(value.edo, value.step);
    case 'cents':
      return centsPitch(value.cents);
  }
}
