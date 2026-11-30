/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `Air2` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `Air2` (`Air2Proc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * Preserves the Float64 (`double`) parallel 22k / 15k / 11k air bands, `Silk` nonlinear stage,
 * multi-rate `cycleEnd` interpolation (`overallscale = sampleRate / 44100`), `1.18e-23` denormal
 * guard, and `uint32_t` `xorshift32` `fpdL`/`fpdR`.
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

export interface Air2State {
  sampleRate: number;
  fpdL: number;
  fpdR: number;
  lastRefL: Float64Array;
  lastRefR: Float64Array;
  cycle: number;

  airPrevAL: number;
  airEvenAL: number;
  airOddAL: number;
  airFactorAL: number;
  airPrevBL: number;
  airEvenBL: number;
  airOddBL: number;
  airFactorBL: number;
  airPrevCL: number;
  airEvenCL: number;
  airOddCL: number;
  airFactorCL: number;
  tripletPrevL: number;
  tripletMidL: number;
  tripletAL: number;
  tripletBL: number;
  tripletCL: number;
  tripletFactorL: number;

  airPrevAR: number;
  airEvenAR: number;
  airOddAR: number;
  airFactorAR: number;
  airPrevBR: number;
  airEvenBR: number;
  airOddBR: number;
  airFactorBR: number;
  airPrevCR: number;
  airEvenCR: number;
  airOddCR: number;
  airFactorCR: number;
  tripletPrevR: number;
  tripletMidR: number;
  tripletAR: number;
  tripletBR: number;
  tripletCR: number;
  tripletFactorR: number;

  flipA: boolean;
  flipB: boolean;
  flop: boolean;
  count: number;
  postsine: number;
}

export interface Air2Params {
  /** A (0..1): 22k "Hiss" band (`0.5` = neutral). */
  hiss: number;
  /** B (0..1): 15k "Glitter" band (`0.5` = neutral). */
  glitter: number;
  /** C (0..1): 11k "Air" band (`0.5` = neutral). */
  air: number;
  /** D (0..1): "Silk" harmonic saturation intensity. */
  silk: number;
  /** E (0..1): dry/wet mix. */
  mix: number;
}

export function createAir2State(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): Air2State {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,
    lastRefL: new Float64Array(10),
    lastRefR: new Float64Array(10),
    cycle: 0,
    airPrevAL: 0,
    airEvenAL: 0,
    airOddAL: 0,
    airFactorAL: 0,
    airPrevBL: 0,
    airEvenBL: 0,
    airOddBL: 0,
    airFactorBL: 0,
    airPrevCL: 0,
    airEvenCL: 0,
    airOddCL: 0,
    airFactorCL: 0,
    tripletPrevL: 0,
    tripletMidL: 0,
    tripletAL: 0,
    tripletBL: 0,
    tripletCL: 0,
    tripletFactorL: 0,
    airPrevAR: 0,
    airEvenAR: 0,
    airOddAR: 0,
    airFactorAR: 0,
    airPrevBR: 0,
    airEvenBR: 0,
    airOddBR: 0,
    airFactorBR: 0,
    airPrevCR: 0,
    airEvenCR: 0,
    airOddCR: 0,
    airFactorCR: 0,
    tripletPrevR: 0,
    tripletMidR: 0,
    tripletAR: 0,
    tripletBR: 0,
    tripletCR: 0,
    tripletFactorR: 0,
    flipA: false,
    flipB: false,
    flop: false,
    count: 1,
    postsine: Math.sin(1.0),
  };
}

/**
 * Processes a stereo block using Airwindows `Air2::processDoubleReplacing`.
 * Set `ditherFloat32 = true` when writing to `AudioWorklet` `Float32Array` outputs.
 */
export function processAir2Block(
  state: Air2State,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: Air2Params,
  ditherFloat32 = false
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  let overallscale = 1.0;
  overallscale /= 44100.0;
  overallscale *= state.sampleRate;
  let cycleEnd = Math.floor(overallscale);
  if (cycleEnd < 1) {
    cycleEnd = 1;
  }
  if (cycleEnd > 4) {
    cycleEnd = 4;
  }
  if (state.cycle > cycleEnd - 1) {
    state.cycle = cycleEnd - 1;
  }

  let hiIntensity = params.hiss * 2.0 - 1.0;
  let tripletIntensity = params.glitter * 2.0 - 1.0;
  let airIntensity = params.air * 2.0 - 1.0;
  if (hiIntensity < 0.0) {
    hiIntensity *= 0.57525;
  }
  if (tripletIntensity < 0.0) {
    tripletIntensity *= 0.71325;
  }
  if (airIntensity < 0.0) {
    airIntensity *= 0.5712;
  }
  hiIntensity = -(hiIntensity ** 3);
  tripletIntensity = -(tripletIntensity ** 3);
  airIntensity = -(airIntensity ** 3);

  const hiQ = 1.5 + Math.abs(hiIntensity * 0.5);
  const tripletQ = 1.5 + Math.abs(tripletIntensity * 0.5);
  const airQ = 1.5 + Math.abs(airIntensity * 0.5);
  const intensity = params.silk ** 3 * 4.0 + 0.0001;
  const mix = params.mix;
  let drymix = (1.0 - mix) * 4.0;
  if (drymix > 1.0) {
    drymix = 1.0;
  }

  const { lastRefL, lastRefR, postsine } = state;

  for (let i = 0; i < frames; i += 1) {
    let inputSampleL = inL[i];
    let inputSampleR = inR[i];
    if (Math.abs(inputSampleL) < AW_DENORMAL_THRESHOLD) {
      inputSampleL = state.fpdL * AW_DENORMAL_SCALE;
    }
    if (Math.abs(inputSampleR) < AW_DENORMAL_THRESHOLD) {
      inputSampleR = state.fpdR * AW_DENORMAL_SCALE;
    }
    let drySampleL = inputSampleL;
    let drySampleR = inputSampleR;

    state.cycle += 1;
    if (state.cycle === cycleEnd) {
      let correctionL = 0.0;
      let correctionR = 0.0;

      if (Math.abs(hiIntensity) > 0.0001) {
        state.airFactorCL = state.airPrevCL - inputSampleL;
        state.airFactorCR = state.airPrevCR - inputSampleR;
        if (state.flop) {
          state.airEvenCL += state.airFactorCL;
          state.airOddCL -= state.airFactorCL;
          state.airFactorCL = state.airEvenCL * hiIntensity;

          state.airEvenCR += state.airFactorCR;
          state.airOddCR -= state.airFactorCR;
          state.airFactorCR = state.airEvenCR * hiIntensity;
        } else {
          state.airOddCL += state.airFactorCL;
          state.airEvenCL -= state.airFactorCL;
          state.airFactorCL = state.airOddCL * hiIntensity;

          state.airOddCR += state.airFactorCR;
          state.airEvenCR -= state.airFactorCR;
          state.airFactorCR = state.airOddCR * hiIntensity;
        }
        state.airOddCL = (state.airOddCL - (state.airOddCL - state.airEvenCL) / 256.0) / hiQ;
        state.airEvenCL = (state.airEvenCL - (state.airEvenCL - state.airOddCL) / 256.0) / hiQ;
        state.airPrevCL = inputSampleL;
        correctionL += state.airFactorCL;

        state.airOddCR = (state.airOddCR - (state.airOddCR - state.airEvenCR) / 256.0) / hiQ;
        state.airEvenCR = (state.airEvenCR - (state.airEvenCR - state.airOddCR) / 256.0) / hiQ;
        state.airPrevCR = inputSampleR;
        correctionR += state.airFactorCR;
        state.flop = !state.flop;
      }

      if (Math.abs(tripletIntensity) > 0.0001) {
        state.tripletFactorL = state.tripletPrevL - inputSampleL;
        state.tripletFactorR = state.tripletPrevR - inputSampleR;
        if (state.count < 1 || state.count > 3) {
          state.count = 1;
        }
        switch (state.count) {
          case 1:
            state.tripletAL += state.tripletFactorL;
            state.tripletCL -= state.tripletFactorL;
            state.tripletFactorL = state.tripletAL * tripletIntensity;
            state.tripletPrevL = state.tripletMidL;
            state.tripletMidL = inputSampleL;

            state.tripletAR += state.tripletFactorR;
            state.tripletCR -= state.tripletFactorR;
            state.tripletFactorR = state.tripletAR * tripletIntensity;
            state.tripletPrevR = state.tripletMidR;
            state.tripletMidR = inputSampleR;
            break;
          case 2:
            state.tripletBL += state.tripletFactorL;
            state.tripletAL -= state.tripletFactorL;
            state.tripletFactorL = state.tripletBL * tripletIntensity;
            state.tripletPrevL = state.tripletMidL;
            state.tripletMidL = inputSampleL;

            state.tripletBR += state.tripletFactorR;
            state.tripletAR -= state.tripletFactorR;
            state.tripletFactorR = state.tripletBR * tripletIntensity;
            state.tripletPrevR = state.tripletMidR;
            state.tripletMidR = inputSampleR;
            break;
          case 3:
            state.tripletCL += state.tripletFactorL;
            state.tripletBL -= state.tripletFactorL;
            state.tripletFactorL = state.tripletCL * tripletIntensity;
            state.tripletPrevL = state.tripletMidL;
            state.tripletMidL = inputSampleL;

            state.tripletCR += state.tripletFactorR;
            state.tripletBR -= state.tripletFactorR;
            state.tripletFactorR = state.tripletCR * tripletIntensity;
            state.tripletPrevR = state.tripletMidR;
            state.tripletMidR = inputSampleR;
            break;
        }
        state.tripletAL /= tripletQ;
        state.tripletBL /= tripletQ;
        state.tripletCL /= tripletQ;
        state.tripletAR /= tripletQ;
        state.tripletBR /= tripletQ;
        state.tripletCR /= tripletQ;
        correctionL += state.tripletFactorL;
        correctionR += state.tripletFactorR;
        state.count += 1;
      }

      if (Math.abs(airIntensity) > 0.0001) {
        if (state.flop) {
          state.airFactorAL = state.airPrevAL - inputSampleL;
          state.airFactorAR = state.airPrevAR - inputSampleR;
          if (state.flipA) {
            state.airEvenAL += state.airFactorAL;
            state.airOddAL -= state.airFactorAL;
            state.airFactorAL = state.airEvenAL * airIntensity;
            state.airEvenAR += state.airFactorAR;
            state.airOddAR -= state.airFactorAR;
            state.airFactorAR = state.airEvenAR * airIntensity;
          } else {
            state.airOddAL += state.airFactorAL;
            state.airEvenAL -= state.airFactorAL;
            state.airFactorAL = state.airOddAL * airIntensity;
            state.airOddAR += state.airFactorAR;
            state.airEvenAR -= state.airFactorAR;
            state.airFactorAR = state.airOddAR * airIntensity;
          }
          state.airOddAL = (state.airOddAL - (state.airOddAL - state.airEvenAL) / 256.0) / airQ;
          state.airEvenAL = (state.airEvenAL - (state.airEvenAL - state.airOddAL) / 256.0) / airQ;
          state.airPrevAL = inputSampleL;
          correctionL += state.airFactorAL;

          state.airOddAR = (state.airOddAR - (state.airOddAR - state.airEvenAR) / 256.0) / airQ;
          state.airEvenAR = (state.airEvenAR - (state.airEvenAR - state.airOddAR) / 256.0) / airQ;
          state.airPrevAR = inputSampleR;
          correctionR += state.airFactorAR;
          state.flipA = !state.flipA;
        } else {
          state.airFactorBL = state.airPrevBL - inputSampleL;
          state.airFactorBR = state.airPrevBR - inputSampleR;
          if (state.flipB) {
            state.airEvenBL += state.airFactorBL;
            state.airOddBL -= state.airFactorBL;
            state.airFactorBL = state.airEvenBL * airIntensity;
            state.airEvenBR += state.airFactorBR;
            state.airOddBR -= state.airFactorBR;
            state.airFactorBR = state.airEvenBR * airIntensity;
          } else {
            state.airOddBL += state.airFactorBL;
            state.airEvenBL -= state.airFactorBL;
            state.airFactorBL = state.airOddBL * airIntensity;
            state.airOddBR += state.airFactorBR;
            state.airEvenBR -= state.airFactorBR;
            state.airFactorBR = state.airOddBR * airIntensity;
          }
          state.airOddBL = (state.airOddBL - (state.airOddBL - state.airEvenBL) / 256.0) / airQ;
          state.airEvenBL = (state.airEvenBL - (state.airEvenBL - state.airOddBL) / 256.0) / airQ;
          state.airPrevBL = inputSampleL;
          correctionL += state.airFactorBL;

          state.airOddBR = (state.airOddBR - (state.airOddBR - state.airEvenBR) / 256.0) / airQ;
          state.airEvenBR = (state.airEvenBR - (state.airEvenBR - state.airOddBR) / 256.0) / airQ;
          state.airPrevBR = inputSampleR;
          correctionR += state.airFactorBR;
          state.flipB = !state.flipB;
        }
      }

      correctionL *= intensity;
      correctionL -= 1.0;
      let brL = Math.abs(correctionL);
      if (brL > 1.57079633) {
        brL = 1.57079633;
      }
      brL = Math.sin(brL);
      correctionL = correctionL > 0 ? brL : -brL;
      correctionL += postsine;
      correctionL /= intensity;

      correctionR *= intensity;
      correctionR -= 1.0;
      let brR = Math.abs(correctionR);
      if (brR > 1.57079633) {
        brR = 1.57079633;
      }
      brR = Math.sin(brR);
      correctionR = correctionR > 0 ? brR : -brR;
      correctionR += postsine;
      correctionR /= intensity;

      inputSampleL = correctionL * 4.0 * mix;
      inputSampleR = correctionR * 4.0 * mix;

      if (cycleEnd === 4) {
        lastRefL[0] = lastRefL[4];
        lastRefL[2] = (lastRefL[0] + inputSampleL) / 2;
        lastRefL[1] = (lastRefL[0] + lastRefL[2]) / 2;
        lastRefL[3] = (lastRefL[2] + inputSampleL) / 2;
        lastRefL[4] = inputSampleL;
        lastRefR[0] = lastRefR[4];
        lastRefR[2] = (lastRefR[0] + inputSampleR) / 2;
        lastRefR[1] = (lastRefR[0] + lastRefR[2]) / 2;
        lastRefR[3] = (lastRefR[2] + inputSampleR) / 2;
        lastRefR[4] = inputSampleR;
      } else if (cycleEnd === 3) {
        lastRefL[0] = lastRefL[3];
        lastRefL[2] = (lastRefL[0] + lastRefL[0] + inputSampleL) / 3;
        lastRefL[1] = (lastRefL[0] + inputSampleL + inputSampleL) / 3;
        lastRefL[3] = inputSampleL;
        lastRefR[0] = lastRefR[3];
        lastRefR[2] = (lastRefR[0] + lastRefR[0] + inputSampleR) / 3;
        lastRefR[1] = (lastRefR[0] + inputSampleR + inputSampleR) / 3;
        lastRefR[3] = inputSampleR;
      } else if (cycleEnd === 2) {
        lastRefL[0] = lastRefL[2];
        lastRefL[1] = (lastRefL[0] + inputSampleL) / 2;
        lastRefL[2] = inputSampleL;
        lastRefR[0] = lastRefR[2];
        lastRefR[1] = (lastRefR[0] + inputSampleR) / 2;
        lastRefR[2] = inputSampleR;
      } else {
        lastRefL[0] = inputSampleL;
        lastRefR[0] = inputSampleR;
      }
      state.cycle = 0;
      inputSampleL = lastRefL[0];
      inputSampleR = lastRefR[0];
    } else {
      inputSampleL = lastRefL[state.cycle];
      inputSampleR = lastRefR[state.cycle];
    }

    if (cycleEnd >= 4) {
      lastRefL[8] = inputSampleL;
      inputSampleL = (inputSampleL + lastRefL[7]) * 0.5;
      lastRefL[7] = lastRefL[8];
      lastRefR[8] = inputSampleR;
      inputSampleR = (inputSampleR + lastRefR[7]) * 0.5;
      lastRefR[7] = lastRefR[8];
    }
    if (cycleEnd >= 3) {
      lastRefL[8] = inputSampleL;
      inputSampleL = (inputSampleL + lastRefL[6]) * 0.5;
      lastRefL[6] = lastRefL[8];
      lastRefR[8] = inputSampleR;
      inputSampleR = (inputSampleR + lastRefR[6]) * 0.5;
      lastRefR[6] = lastRefR[8];
    }
    if (cycleEnd >= 2) {
      lastRefL[8] = inputSampleL;
      inputSampleL = (inputSampleL + lastRefL[5]) * 0.5;
      lastRefL[5] = lastRefL[8];
      lastRefR[8] = inputSampleR;
      inputSampleR = (inputSampleR + lastRefR[5]) * 0.5;
      lastRefR[5] = lastRefR[8];
    }

    if (drymix < 1.0) {
      drySampleL *= drymix;
      drySampleR *= drymix;
    }
    inputSampleL += drySampleL;
    inputSampleR += drySampleR;

    state.fpdL = nextFpd(state.fpdL);
    state.fpdR = nextFpd(state.fpdR);
    if (ditherFloat32) {
      inputSampleL = applyAirwindowsFloat32Dither(inputSampleL, state.fpdL);
      inputSampleR = applyAirwindowsFloat32Dither(inputSampleR, state.fpdR);
    }

    outL[i] = inputSampleL;
    outR[i] = inputSampleR;
  }
}
