/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `Density` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `Density` (`DensityProc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * Preserves the Float64 (`double`) recursion, `overallscale = sampleRate / 44100`,
 * `1.18e-23` denormal guard, interleaved `fpFlip` highpass, multi-stage `sin()` density
 * saturation (and starved `1 - cos()` below 0), and `uint32_t` `xorshift32` `fpdL`/`fpdR`.
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

export interface DensityState {
  sampleRate: number;
  fpdL: number;
  fpdR: number;
  iirSampleAL: number;
  iirSampleBL: number;
  iirSampleAR: number;
  iirSampleBR: number;
  fpFlip: boolean;
}

export interface DensityParams {
  /** A (0..1): mapped to Airwindows density `-1.0..+4.0` (`0.2` = neutral 0.0). */
  drive: number;
  /** B (0..1): interleaved highpass filter amount (`pow(B, 3) / overallscale`). */
  highpass: number;
  /** C (0..1): output trim. */
  output: number;
  /** D (0..1): dry/wet mix. */
  mix: number;
}

export function createDensityState(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): DensityState {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,
    iirSampleAL: 0,
    iirSampleBL: 0,
    iirSampleAR: 0,
    iirSampleBR: 0,
    fpFlip: true,
  };
}

/**
 * Processes a stereo block using Airwindows `Density::processDoubleReplacing`.
 * Set `ditherFloat32 = true` when writing to `AudioWorklet` `Float32Array` outputs.
 */
export function processDensityBlock(
  state: DensityState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: DensityParams,
  ditherFloat32 = false
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  let overallscale = 1.0;
  overallscale /= 44100.0;
  overallscale *= state.sampleRate;

  const rawDensity = params.drive * 5.0 - 1.0;
  const iirAmount = params.highpass ** 3 / overallscale;
  const output = params.output;
  const wet = params.mix;
  const dry = 1.0 - wet;

  let out = Math.abs(rawDensity);
  const density = rawDensity * Math.abs(rawDensity);
  while (out > 1.0) {
    out -= 1.0;
  }

  let { fpdL, fpdR, iirSampleAL, iirSampleBL, iirSampleAR, iirSampleBR, fpFlip } = state;

  for (let i = 0; i < frames; i += 1) {
    let inputSampleL = inL[i];
    let inputSampleR = inR[i];
    if (Math.abs(inputSampleL) < AW_DENORMAL_THRESHOLD) {
      inputSampleL = fpdL * AW_DENORMAL_SCALE;
    }
    if (Math.abs(inputSampleR) < AW_DENORMAL_THRESHOLD) {
      inputSampleR = fpdR * AW_DENORMAL_SCALE;
    }
    const drySampleL = inputSampleL;
    const drySampleR = inputSampleR;

    if (fpFlip) {
      iirSampleAL = iirSampleAL * (1.0 - iirAmount) + inputSampleL * iirAmount;
      inputSampleL -= iirSampleAL;
      iirSampleAR = iirSampleAR * (1.0 - iirAmount) + inputSampleR * iirAmount;
      inputSampleR -= iirSampleAR;
    } else {
      iirSampleBL = iirSampleBL * (1.0 - iirAmount) + inputSampleL * iirAmount;
      inputSampleL -= iirSampleBL;
      iirSampleBR = iirSampleBR * (1.0 - iirAmount) + inputSampleR * iirAmount;
      inputSampleR -= iirSampleBR;
    }
    fpFlip = !fpFlip;

    let count = density;
    while (count > 1.0) {
      let bridgerectifier = Math.abs(inputSampleL) * 1.57079633;
      if (bridgerectifier > 1.57079633) {
        bridgerectifier = 1.57079633;
      }
      bridgerectifier = Math.sin(bridgerectifier);
      inputSampleL = inputSampleL > 0.0 ? bridgerectifier : -bridgerectifier;

      bridgerectifier = Math.abs(inputSampleR) * 1.57079633;
      if (bridgerectifier > 1.57079633) {
        bridgerectifier = 1.57079633;
      }
      bridgerectifier = Math.sin(bridgerectifier);
      inputSampleR = inputSampleR > 0.0 ? bridgerectifier : -bridgerectifier;

      count -= 1.0;
    }

    let brL = Math.abs(inputSampleL) * 1.57079633;
    if (brL > 1.57079633) {
      brL = 1.57079633;
    }
    brL = density > 0 ? Math.sin(brL) : 1.0 - Math.cos(brL);
    inputSampleL =
      inputSampleL > 0
        ? inputSampleL * (1.0 - out) + brL * out
        : inputSampleL * (1.0 - out) - brL * out;

    let brR = Math.abs(inputSampleR) * 1.57079633;
    if (brR > 1.57079633) {
      brR = 1.57079633;
    }
    brR = density > 0 ? Math.sin(brR) : 1.0 - Math.cos(brR);
    inputSampleR =
      inputSampleR > 0
        ? inputSampleR * (1.0 - out) + brR * out
        : inputSampleR * (1.0 - out) - brR * out;

    if (output < 1.0) {
      inputSampleL *= output;
      inputSampleR *= output;
    }
    if (wet < 1.0) {
      inputSampleL = drySampleL * dry + inputSampleL * wet;
      inputSampleR = drySampleR * dry + inputSampleR * wet;
    }

    fpdL = nextFpd(fpdL);
    fpdR = nextFpd(fpdR);
    if (ditherFloat32) {
      inputSampleL = applyAirwindowsFloat32Dither(inputSampleL, fpdL);
      inputSampleR = applyAirwindowsFloat32Dither(inputSampleR, fpdR);
    }

    outL[i] = inputSampleL;
    outR[i] = inputSampleR;
  }

  state.fpdL = fpdL;
  state.fpdR = fpdR;
  state.iirSampleAL = iirSampleAL;
  state.iirSampleBL = iirSampleBL;
  state.iirSampleAR = iirSampleAR;
  state.iirSampleBR = iirSampleBR;
  state.fpFlip = fpFlip;
}
