/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * Airwindows-compatible 32-bit xorshift PRNG, IEEE-754 `frexpf` exponent reader, denormal guard,
 * and 32-bit float output dithering (`W-116`).
 *
 * Adapted from Airwindows (Copyright (c) 2016 Chris Johnson / Airwindows, MIT License).
 */

export const AW_DENORMAL_THRESHOLD = 1.18e-23;
export const AW_DENORMAL_SCALE = 1.18e-17;
export const AW_DEFAULT_SEED_L = 0x12345678;
export const AW_DEFAULT_SEED_R = 0x87654321;

const f32Buf = new ArrayBuffer(4);
const f32View = new Float32Array(f32Buf);
const u32View = new Uint32Array(f32Buf);

/**
 * Advances Airwindows's `uint32_t` xorshift32 state (`fpd ^= fpd << 13; fpd ^= fpd >> 17; fpd ^= fpd << 5`).
 * Every shift is masked via `>>> 0` so JavaScript never sign-extends into negative int32 values.
 */
export function nextFpd(fpd: number): number {
  let x = fpd >>> 0;
  x = (x ^ ((x << 13) >>> 0)) >>> 0;
  x = (x ^ (x >>> 17)) >>> 0;
  x = (x ^ ((x << 5) >>> 0)) >>> 0;
  return x >>> 0;
}

/**
 * Exact IEEE-754 single-precision `frexpf` exponent extractor (`x = m * 2^exp`, `0.5 <= |m| < 1`).
 * Matches C `frexpf((float)x, &expon)` bit-for-bit without `Math.log2` rounding drift.
 */
export function frexpfExponent(value: number): number {
  f32View[0] = value;
  const bits = u32View[0];
  const absBits = bits & 0x7fffffff;
  if (absBits === 0) {
    return 0;
  }
  const biasedExp = (absBits >>> 23) & 0xff;
  if (biasedExp === 0xff) {
    return 0;
  }
  if (biasedExp === 0) {
    // Subnormal float32: normalize by multiplying by 2^24 and subtracting 24.
    f32View[0] *= 16777216;
    const normExp = ((u32View[0] & 0x7fffffff) >>> 23) & 0xff;
    return normExp - 126 - 24;
  }
  return biasedExp - 126;
}

/**
 * Applies Airwindows 32-bit floating-point output dither for `AudioWorkletProcessor` `Float32Array` outputs.
 * Uses the current `fpd` value (caller advances `fpd = nextFpd(fpd)` before calling).
 */
export function applyAirwindowsFloat32Dither(sample: number, fpd: number): number {
  const expon = frexpfExponent(sample);
  return sample + (fpd - 0x7fffffff) * 5.5e-36 * 2 ** (expon + 62);
}
