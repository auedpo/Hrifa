/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `IronOxide5` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `IronOxide5` (`IronOxide5Proc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * Classic analog tape emulation with pitch flutter, high/low ips tape head shaping,
 * dual sinusoidal saturation stages, slew-proportional tape noise, and inv/dry/wet mix.
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

const UINT32_MAX = 4294967295.0;
const HALF_PI_CLAMP = 1.57079633;
const TWO_PI = Math.PI * 2.0;

export interface IronOxide5State {
  sampleRate: number;
  fpdL: number;
  fpdR: number;

  iirSampleAL: number;
  iirSampleBL: number;
  dL: Float64Array;
  fastIIRAL: number;
  fastIIRBL: number;
  slowIIRAL: number;
  slowIIRBL: number;
  prevInputSampleL: number;

  iirSampleAR: number;
  iirSampleBR: number;
  dR: Float64Array;
  fastIIRAR: number;
  fastIIRBR: number;
  slowIIRAR: number;
  slowIIRBR: number;
  prevInputSampleR: number;

  gcount: number;
  flip: boolean;

  flL: Float64Array;
  flR: Float64Array;

  fstoredcount: number;
  rateof: number;
  sweep: number;
  nextmax: number;
}

export interface IronOxide5Params {
  /** A (0..1): input trim (`-18..+18 dB`, `0.5` = 0 dB). */
  inputTrim: number;
  /** B (0..1): tape high speed (`1.5..150 ips`, default `0.562341325190349` = 15 ips). */
  tapeHigh: number;
  /** C (0..1): tape low speed (`1.5..150 ips`, default `0.562341325190349` = 15 ips). */
  tapeLow: number;
  /** D (0..1): flutter depth. */
  flutter: number;
  /** E (0..1): tape noise amount. */
  noise: number;
  /** F (0..1): output trim (`-18..+18 dB`, `0.5` = 0 dB). */
  outputTrim: number;
  /** G (0..1): inv/dry/wet (`-1..0..1`, `1.0` = 100% wet). */
  mix: number;
}

export function createIronOxide5State(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): IronOxide5State {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,

    iirSampleAL: 0.0,
    iirSampleBL: 0.0,
    dL: new Float64Array(264),
    fastIIRAL: 0.0,
    fastIIRBL: 0.0,
    slowIIRAL: 0.0,
    slowIIRBL: 0.0,
    prevInputSampleL: 0.0,

    iirSampleAR: 0.0,
    iirSampleBR: 0.0,
    dR: new Float64Array(264),
    fastIIRAR: 0.0,
    fastIIRBR: 0.0,
    slowIIRAR: 0.0,
    slowIIRBR: 0.0,
    prevInputSampleR: 0.0,

    gcount: 0,
    flip: false,

    flL: new Float64Array(100),
    flR: new Float64Array(100),

    fstoredcount: 0,
    rateof: 0.5,
    sweep: 0.0,
    nextmax: 0.5,
  };
}

function sumTapeKernel(d: Float64Array, count: number): number {
  let temp = d[count + 127];
  temp += d[count + 113];
  temp += d[count + 109];
  temp += d[count + 107];
  temp += d[count + 103];
  temp += d[count + 101];
  temp += d[count + 97];
  temp += d[count + 89];
  temp += d[count + 83];
  temp /= 2;
  temp += d[count + 79];
  temp += d[count + 73];
  temp += d[count + 71];
  temp += d[count + 67];
  temp += d[count + 61];
  temp += d[count + 59];
  temp += d[count + 53];
  temp += d[count + 47];
  temp += d[count + 43];
  temp += d[count + 41];
  temp += d[count + 37];
  temp += d[count + 31];
  temp += d[count + 29];
  temp /= 2;
  temp += d[count + 23];
  temp += d[count + 19];
  temp += d[count + 17];
  temp += d[count + 13];
  temp += d[count + 11];
  temp /= 2;
  temp += d[count + 7];
  temp += d[count + 5];
  temp += d[count + 3];
  temp /= 2;
  temp += d[count + 2];
  temp += d[count + 1];
  return temp;
}

export function processIronOxide5Block(
  state: IronOxide5State,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: IronOxide5Params,
  ditherFloat32 = false
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  let overallscale = 1.0;
  overallscale /= 44100.0;
  overallscale *= state.sampleRate;

  const A = params.inputTrim;
  const B = params.tapeHigh;
  const C = params.tapeLow;
  const D = params.flutter;
  const E = params.noise;
  const F = params.outputTrim;
  const G = params.mix;

  const inputgain = 10.0 ** ((A * 36.0 - 18.0) / 20.0);
  const outputgain = 10.0 ** ((F * 36.0 - 18.0) / 20.0);
  const b2 = Math.fround(Math.fround(B) * Math.fround(B));
  const b4 = Math.fround(b2 * b2);
  let ips = (b4 * 148.5 + 1.5) * 1.1;
  if (ips < 1 || ips > 200) {
    ips = 33.0;
  }
  const tempRandy = 0.04 + 0.11 / Math.sqrt(ips);
  const c2 = Math.fround(Math.fround(C) * Math.fround(C));
  const c4 = Math.fround(c2 * c2);
  let lps = (c4 * 148.5 + 1.5) * 1.1;
  if (lps < 1 || lps > 200) {
    lps = 33.0;
  }
  let iirAmount = lps / 430.0;
  let fastTaper = ips / 15.0;
  let slowTaper = 2.0 / (lps * lps);
  let lowspeedscale = 5.0 / ips;

  const depth = D ** 2 * overallscale;
  const fluttertrim = 0.00581 / overallscale;
  const sweeptrim = (0.0005 * depth) / overallscale;
  const newrate = 0.006 / overallscale;
  const oldrate = 1.0 - newrate;

  if (overallscale === 0) {
    fastTaper += 1.0;
    slowTaper += 1.0;
  } else {
    iirAmount /= overallscale;
    lowspeedscale *= overallscale;
    fastTaper = 1.0 + fastTaper / overallscale;
    slowTaper = 1.0 + slowTaper / overallscale;
  }

  const noise = E * 0.5;
  const invdrywet = G * 2.0 - 1.0;
  let dry = 1.0;
  if (invdrywet > 0.0) {
    dry -= invdrywet;
  }

  const { dL, dR, flL, flR } = state;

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

    const flutterrandy = state.fpdL / UINT32_MAX;
    if (state.fstoredcount < 0 || state.fstoredcount > 30) {
      state.fstoredcount = 30;
    }
    let flutcount = state.fstoredcount;
    flL[flutcount + 31] = inputSampleL;
    flL[flutcount] = inputSampleL;
    flR[flutcount + 31] = inputSampleR;
    flR[flutcount] = inputSampleR;
    const offset = (1.0 + Math.sin(state.sweep)) * depth;
    const flooroffset = offset - Math.floor(offset);
    flutcount += Math.trunc(Math.floor(offset));
    let bridgerectifierL = flL[flutcount] * (1 - flooroffset);
    let bridgerectifierR = flR[flutcount] * (1 - flooroffset);
    bridgerectifierL += flL[flutcount + 1] * flooroffset;
    bridgerectifierR += flR[flutcount + 1] * flooroffset;
    state.rateof = state.nextmax * newrate + state.rateof * oldrate;
    state.sweep += state.rateof * fluttertrim;
    state.sweep += state.sweep * sweeptrim;
    if (state.sweep >= TWO_PI) {
      state.sweep = 0.0;
      state.nextmax = 0.02 + flutterrandy * 0.98;
    }
    state.fstoredcount -= 1;
    inputSampleL = bridgerectifierL;
    inputSampleR = bridgerectifierR;

    if (state.flip) {
      state.iirSampleAL = state.iirSampleAL * (1 - iirAmount) + inputSampleL * iirAmount;
      state.iirSampleAR = state.iirSampleAR * (1 - iirAmount) + inputSampleR * iirAmount;
      inputSampleL -= state.iirSampleAL;
      inputSampleR -= state.iirSampleAR;
    } else {
      state.iirSampleBL = state.iirSampleBL * (1 - iirAmount) + inputSampleL * iirAmount;
      state.iirSampleBR = state.iirSampleBR * (1 - iirAmount) + inputSampleR * iirAmount;
      inputSampleL -= state.iirSampleBL;
      inputSampleR -= state.iirSampleBR;
    }

    inputSampleL *= inputgain;
    inputSampleR *= inputgain;

    bridgerectifierL = Math.abs(inputSampleL);
    if (bridgerectifierL > HALF_PI_CLAMP) {
      bridgerectifierL = HALF_PI_CLAMP;
    }
    bridgerectifierL = Math.sin(bridgerectifierL);
    if (inputSampleL > 0.0) {
      inputSampleL = bridgerectifierL;
    } else {
      inputSampleL = -bridgerectifierL;
    }

    bridgerectifierR = Math.abs(inputSampleR);
    if (bridgerectifierR > HALF_PI_CLAMP) {
      bridgerectifierR = HALF_PI_CLAMP;
    }
    bridgerectifierR = Math.sin(bridgerectifierR);
    if (inputSampleR > 0.0) {
      inputSampleR = bridgerectifierR;
    } else {
      inputSampleR = -bridgerectifierR;
    }

    if (state.gcount < 0 || state.gcount > 131) {
      state.gcount = 131;
    }
    let count = state.gcount;

    dL[count + 131] = inputSampleL;
    dL[count] = inputSampleL;
    dR[count + 131] = inputSampleR;
    dR[count] = inputSampleR;

    if (state.flip) {
      state.fastIIRAL /= fastTaper;
      state.slowIIRAL /= slowTaper;
      state.fastIIRAL += dL[count];

      state.fastIIRAR /= fastTaper;
      state.slowIIRAR /= slowTaper;
      state.fastIIRAR += dR[count];
      count += 3;

      state.slowIIRAL += sumTapeKernel(dL, count) / 128;
      state.slowIIRAR += sumTapeKernel(dR, count) / 128;

      inputSampleL = state.fastIIRAL - state.slowIIRAL / slowTaper;
      inputSampleR = state.fastIIRAR - state.slowIIRAR / slowTaper;
    } else {
      state.fastIIRBL /= fastTaper;
      state.slowIIRBL /= slowTaper;
      state.fastIIRBL += dL[count];

      state.fastIIRBR /= fastTaper;
      state.slowIIRBR /= slowTaper;
      state.fastIIRBR += dR[count];
      count += 3;

      state.slowIIRBL += sumTapeKernel(dL, count) / 128;
      state.slowIIRBR += sumTapeKernel(dR, count) / 128;

      inputSampleL = state.fastIIRBL - state.slowIIRBL / slowTaper;
      inputSampleR = state.fastIIRBR - state.slowIIRBR / slowTaper;
    }

    inputSampleL /= fastTaper;
    inputSampleR /= fastTaper;
    inputSampleL /= lowspeedscale;
    inputSampleR /= lowspeedscale;

    bridgerectifierL = Math.abs(inputSampleL);
    if (bridgerectifierL > HALF_PI_CLAMP) {
      bridgerectifierL = HALF_PI_CLAMP;
    }
    bridgerectifierL = Math.sin(bridgerectifierL);
    if (inputSampleL > 0.0) {
      inputSampleL = bridgerectifierL;
    } else {
      inputSampleL = -bridgerectifierL;
    }

    bridgerectifierR = Math.abs(inputSampleR);
    if (bridgerectifierR > HALF_PI_CLAMP) {
      bridgerectifierR = HALF_PI_CLAMP;
    }
    bridgerectifierR = Math.sin(bridgerectifierR);
    if (inputSampleR > 0.0) {
      inputSampleR = bridgerectifierR;
    } else {
      inputSampleR = -bridgerectifierR;
    }

    const randy = (0.55 + tempRandy + (state.fpdR / UINT32_MAX) * tempRandy) * noise;

    inputSampleL *= 1.0 - randy;
    inputSampleL += state.prevInputSampleL * randy;
    state.prevInputSampleL = drySampleL;

    inputSampleR *= 1.0 - randy;
    inputSampleR += state.prevInputSampleR * randy;
    state.prevInputSampleR = drySampleR;

    state.flip = !state.flip;

    if (outputgain !== 1.0) {
      inputSampleL *= outputgain;
      inputSampleR *= outputgain;
    }
    if (invdrywet !== 1.0) {
      inputSampleL *= invdrywet;
      inputSampleR *= invdrywet;
    }
    if (dry !== 1.0) {
      drySampleL *= dry;
      drySampleR *= dry;
    }
    if (Math.abs(drySampleL) > 0.0) {
      inputSampleL += drySampleL;
    }
    if (Math.abs(drySampleR) > 0.0) {
      inputSampleR += drySampleR;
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
