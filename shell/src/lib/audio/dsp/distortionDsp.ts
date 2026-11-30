/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `Distortion` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `Distortion` (`DistortionProc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * 5 selectable analog clipping modes (`0=Density`, `1=Drive`, `2=Spiral`, `3=Mojo`, `4=Dyno`)
 * with sample-rate-scaled pre/post averaging stages.
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

export interface AwDistortionState {
  sampleRate: number;
  fpdL: number;
  fpdR: number;
  previousInL: Float64Array;
  previousOutL: Float64Array;
  previousInR: Float64Array;
  previousOutR: Float64Array;
}

export interface AwDistortionParams {
  /** A (0..1): input gain (`-12..+12 dB`, `0.5` = 0 dB). */
  input: number;
  /** B (0..1): distortion mode (`0..4`: Density, Drive, Spiral, Mojo, Dyno). */
  mode: number;
  /** C (0..1): output trim (`-12..+12 dB`, `0.5` = 0 dB). */
  output: number;
  /** D (0..1): dry/wet mix. */
  mix: number;
}

export function createAwDistortionState(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): AwDistortionState {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,
    previousInL: new Float64Array(9),
    previousOutL: new Float64Array(9),
    previousInR: new Float64Array(9),
    previousOutR: new Float64Array(9),
  };
}

export function processAwDistortionBlock(
  state: AwDistortionState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: AwDistortionParams,
  ditherFloat32 = false
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  let stages = Math.floor(state.sampleRate / 25000.0);
  if (stages > 8) {
    stages = 8;
  }
  const inputGain = 10.0 ** (((params.input - 0.5) * 24.0) / 20.0);
  const mode = Math.trunc(params.mode * 4.999);
  const outputGain = 10.0 ** (((params.output - 0.5) * 24.0) / 20.0);
  const wet = params.mix;
  const postStages = Math.trunc(stages / 2);

  const { previousInL, previousOutL, previousInR, previousOutR } = state;

  for (let i = 0; i < frames; i += 1) {
    let inputSampleL = inL[i];
    let inputSampleR = inR[i];
    if (Math.abs(inputSampleL) < AW_DENORMAL_THRESHOLD) {
      inputSampleL = state.fpdL * AW_DENORMAL_SCALE;
    }
    if (Math.abs(inputSampleR) < AW_DENORMAL_THRESHOLD) {
      inputSampleR = state.fpdR * AW_DENORMAL_SCALE;
    }
    const drySampleL = inputSampleL;
    const drySampleR = inputSampleR;

    inputSampleL *= inputGain;
    inputSampleR *= inputGain;

    for (let x = 0; x < stages; x += 1) {
      const tempL = (inputSampleL + previousInL[x]) * 0.5;
      previousInL[x] = inputSampleL;
      inputSampleL = tempL;
      const tempR = (inputSampleR + previousInR[x]) * 0.5;
      previousInR[x] = inputSampleR;
      inputSampleR = tempR;
    }

    switch (mode) {
      case 0: {
        // Density
        if (inputSampleL > 1.570796326794897) {
          inputSampleL = 1.570796326794897;
        }
        if (inputSampleL < -1.570796326794897) {
          inputSampleL = -1.570796326794897;
        }
        if (inputSampleR > 1.570796326794897) {
          inputSampleR = 1.570796326794897;
        }
        if (inputSampleR < -1.570796326794897) {
          inputSampleR = -1.570796326794897;
        }
        inputSampleL = Math.sin(inputSampleL);
        inputSampleR = Math.sin(inputSampleR);
        break;
      }
      case 1: {
        // Drive
        if (inputSampleL > 1.0) {
          inputSampleL = 1.0;
        }
        if (inputSampleL < -1.0) {
          inputSampleL = -1.0;
        }
        if (inputSampleR > 1.0) {
          inputSampleR = 1.0;
        }
        if (inputSampleR < -1.0) {
          inputSampleR = -1.0;
        }
        inputSampleL -=
          inputSampleL * (Math.abs(inputSampleL) * 0.6) * (Math.abs(inputSampleL) * 0.6);
        inputSampleR -=
          inputSampleR * (Math.abs(inputSampleR) * 0.6) * (Math.abs(inputSampleR) * 0.6);
        inputSampleL *= 1.5;
        inputSampleR *= 1.5;
        break;
      }
      case 2: {
        // Spiral
        if (inputSampleL > 1.2533141373155) {
          inputSampleL = 1.2533141373155;
        }
        if (inputSampleL < -1.2533141373155) {
          inputSampleL = -1.2533141373155;
        }
        if (inputSampleR > 1.2533141373155) {
          inputSampleR = 1.2533141373155;
        }
        if (inputSampleR < -1.2533141373155) {
          inputSampleR = -1.2533141373155;
        }
        const absL = Math.abs(inputSampleL);
        const absR = Math.abs(inputSampleR);
        inputSampleL = Math.sin(inputSampleL * absL) / (absL === 0.0 ? 1 : absL);
        inputSampleR = Math.sin(inputSampleR * absR) / (absR === 0.0 ? 1 : absR);
        break;
      }
      case 3: {
        // Mojo
        let mojo = Math.abs(inputSampleL) ** 0.25;
        if (mojo > 0.0) {
          inputSampleL = (Math.sin(inputSampleL * mojo * Math.PI * 0.5) / mojo) * 0.987654321;
        }
        mojo = Math.abs(inputSampleR) ** 0.25;
        if (mojo > 0.0) {
          inputSampleR = (Math.sin(inputSampleR * mojo * Math.PI * 0.5) / mojo) * 0.987654321;
        }
        break;
      }
      case 4: {
        // Dyno
        let dyno = Math.abs(inputSampleL) ** 4;
        if (dyno > 0.0) {
          inputSampleL = (Math.sin(inputSampleL * dyno) / dyno) * 1.1654321;
        }
        dyno = Math.abs(inputSampleR) ** 4;
        if (dyno > 0.0) {
          inputSampleR = (Math.sin(inputSampleR * dyno) / dyno) * 1.1654321;
        }
        break;
      }
    }

    for (let x = 1; x < postStages; x += 1) {
      const tempL = (inputSampleL + previousOutL[x]) * 0.5;
      previousOutL[x] = inputSampleL;
      inputSampleL = tempL;
      const tempR = (inputSampleR + previousOutR[x]) * 0.5;
      previousOutR[x] = inputSampleR;
      inputSampleR = tempR;
    }

    if (outputGain !== 1.0) {
      inputSampleL *= outputGain;
      inputSampleR *= outputGain;
    }
    if (wet !== 1.0) {
      inputSampleL = inputSampleL * wet + drySampleL * (1.0 - wet);
      inputSampleR = inputSampleR * wet + drySampleR * (1.0 - wet);
    }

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
