/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `Galactic` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `Galactic` (`GalacticProc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * 3-stage 4x4 Householder FDN space reverb with modulated stereo vibrato predelay and
 * multi-rate `cycleEnd` interpolation.
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

const PI_AW = Math.PI;

export interface GalacticState {
  sampleRate: number;
  fpdL: number;
  fpdR: number;
  iirAL: number;
  iirAR: number;
  iirBL: number;
  iirBR: number;
  aIL: Float64Array;
  aIR: Float64Array;
  aJL: Float64Array;
  aJR: Float64Array;
  aKL: Float64Array;
  aKR: Float64Array;
  aLL: Float64Array;
  aLR: Float64Array;
  aAL: Float64Array;
  aAR: Float64Array;
  aBL: Float64Array;
  aBR: Float64Array;
  aCL: Float64Array;
  aCR: Float64Array;
  aDL: Float64Array;
  aDR: Float64Array;
  aEL: Float64Array;
  aER: Float64Array;
  aFL: Float64Array;
  aFR: Float64Array;
  aGL: Float64Array;
  aGR: Float64Array;
  aHL: Float64Array;
  aHR: Float64Array;
  aML: Float64Array;
  aMR: Float64Array;
  feedbackAL: number;
  feedbackAR: number;
  feedbackBL: number;
  feedbackBR: number;
  feedbackCL: number;
  feedbackCR: number;
  feedbackDL: number;
  feedbackDR: number;
  lastRefL: Float64Array;
  lastRefR: Float64Array;
  countI: number;
  countJ: number;
  countK: number;
  countL: number;
  countA: number;
  countB: number;
  countC: number;
  countD: number;
  countE: number;
  countF: number;
  countG: number;
  countH: number;
  countM: number;
  cycle: number;
  vibM: number;
  oldfpd: number;
}

export interface GalacticParams {
  /** A (0..1): Replace (lower = longer infinite sustain). */
  replace: number;
  /** B (0..1): Brightness (input & output lowpass cutoff). */
  brightness: number;
  /** C (0..1): Detune (predelay vibrato drift rate). */
  detune: number;
  /** D (0..1): Bigness (room size). */
  bigness: number;
  /** E (0..1): Dry/Wet mix. */
  mix: number;
}

export function createGalacticState(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): GalacticState {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,
    iirAL: 0,
    iirAR: 0,
    iirBL: 0,
    iirBR: 0,
    aIL: new Float64Array(6480),
    aIR: new Float64Array(6480),
    aJL: new Float64Array(3660),
    aJR: new Float64Array(3660),
    aKL: new Float64Array(1720),
    aKR: new Float64Array(1720),
    aLL: new Float64Array(680),
    aLR: new Float64Array(680),
    aAL: new Float64Array(9700),
    aAR: new Float64Array(9700),
    aBL: new Float64Array(6000),
    aBR: new Float64Array(6000),
    aCL: new Float64Array(2320),
    aCR: new Float64Array(2320),
    aDL: new Float64Array(940),
    aDR: new Float64Array(940),
    aEL: new Float64Array(15220),
    aER: new Float64Array(15220),
    aFL: new Float64Array(8460),
    aFR: new Float64Array(8460),
    aGL: new Float64Array(4540),
    aGR: new Float64Array(4540),
    aHL: new Float64Array(3200),
    aHR: new Float64Array(3200),
    aML: new Float64Array(3111),
    aMR: new Float64Array(3111),
    feedbackAL: 0,
    feedbackAR: 0,
    feedbackBL: 0,
    feedbackBR: 0,
    feedbackCL: 0,
    feedbackCR: 0,
    feedbackDL: 0,
    feedbackDR: 0,
    lastRefL: new Float64Array(7),
    lastRefR: new Float64Array(7),
    countI: 1,
    countJ: 1,
    countK: 1,
    countL: 1,
    countA: 1,
    countB: 1,
    countC: 1,
    countD: 1,
    countE: 1,
    countF: 1,
    countG: 1,
    countH: 1,
    countM: 1,
    cycle: 0,
    vibM: 3.0,
    oldfpd: 429496.7295,
  };
}

export function processGalacticBlock(
  state: GalacticState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: GalacticParams,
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

  const regen = 0.0625 + (1.0 - params.replace) * 0.0625;
  const attenuate = (1.0 - regen / 0.125) * 1.333;
  const lowpass = (1.00001 - (1.0 - params.brightness)) ** 2.0 / Math.sqrt(overallscale);
  const drift = params.detune ** 3 * 0.001;
  const size = params.bigness * 1.77 + 0.1;
  const wet = 1.0 - (1.0 - params.mix) ** 3;

  const delayI = Math.trunc(3407.0 * size);
  const delayJ = Math.trunc(1823.0 * size);
  const delayK = Math.trunc(859.0 * size);
  const delayL = Math.trunc(331.0 * size);
  const delayA = Math.trunc(4801.0 * size);
  const delayB = Math.trunc(2909.0 * size);
  const delayC = Math.trunc(1153.0 * size);
  const delayD = Math.trunc(461.0 * size);
  const delayE = Math.trunc(7607.0 * size);
  const delayF = Math.trunc(4217.0 * size);
  const delayG = Math.trunc(2269.0 * size);
  const delayH = Math.trunc(1597.0 * size);
  const delayM = 256;

  const {
    aIL,
    aIR,
    aJL,
    aJR,
    aKL,
    aKR,
    aLL,
    aLR,
    aAL,
    aAR,
    aBL,
    aBR,
    aCL,
    aCR,
    aDL,
    aDR,
    aEL,
    aER,
    aFL,
    aFR,
    aGL,
    aGR,
    aHL,
    aHR,
    aML,
    aMR,
    lastRefL,
    lastRefR,
  } = state;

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

    state.vibM += state.oldfpd * drift;
    if (state.vibM > PI_AW * 2.0) {
      state.vibM = 0.0;
      state.oldfpd = 0.4294967295 + state.fpdL * 0.0000000000618;
    }

    aML[state.countM] = inputSampleL * attenuate;
    aMR[state.countM] = inputSampleR * attenuate;
    state.countM += 1;
    if (state.countM < 0 || state.countM > delayM) {
      state.countM = 0;
    }

    const offsetML = (Math.sin(state.vibM) + 1.0) * 127;
    const offsetMR = (Math.sin(state.vibM + PI_AW / 2.0) + 1.0) * 127;
    const workingML = Math.trunc(state.countM + offsetML);
    const workingMR = Math.trunc(state.countM + offsetMR);
    const fracML = offsetML - Math.floor(offsetML);
    const fracMR = offsetMR - Math.floor(offsetMR);

    const idxML0 = workingML - (workingML > delayM ? delayM + 1 : 0);
    const idxML1 = workingML + 1 - (workingML + 1 > delayM ? delayM + 1 : 0);
    const idxMR0 = workingMR - (workingMR > delayM ? delayM + 1 : 0);
    const idxMR1 = workingMR + 1 - (workingMR + 1 > delayM ? delayM + 1 : 0);

    inputSampleL = aML[idxML0] * (1 - fracML) + aML[idxML1] * fracML;
    inputSampleR = aMR[idxMR0] * (1 - fracMR) + aMR[idxMR1] * fracMR;

    state.iirAL = state.iirAL * (1.0 - lowpass) + inputSampleL * lowpass;
    inputSampleL = state.iirAL;
    state.iirAR = state.iirAR * (1.0 - lowpass) + inputSampleR * lowpass;
    inputSampleR = state.iirAR;

    state.cycle += 1;
    if (state.cycle === cycleEnd) {
      aIL[state.countI] = inputSampleL + state.feedbackAR * regen;
      aJL[state.countJ] = inputSampleL + state.feedbackBR * regen;
      aKL[state.countK] = inputSampleL + state.feedbackCR * regen;
      aLL[state.countL] = inputSampleL + state.feedbackDR * regen;
      aIR[state.countI] = inputSampleR + state.feedbackAL * regen;
      aJR[state.countJ] = inputSampleR + state.feedbackBL * regen;
      aKR[state.countK] = inputSampleR + state.feedbackCL * regen;
      aLR[state.countL] = inputSampleR + state.feedbackDL * regen;

      state.countI += 1;
      if (state.countI < 0 || state.countI > delayI) {
        state.countI = 0;
      }
      state.countJ += 1;
      if (state.countJ < 0 || state.countJ > delayJ) {
        state.countJ = 0;
      }
      state.countK += 1;
      if (state.countK < 0 || state.countK > delayK) {
        state.countK = 0;
      }
      state.countL += 1;
      if (state.countL < 0 || state.countL > delayL) {
        state.countL = 0;
      }

      const outIL = aIL[state.countI - (state.countI > delayI ? delayI + 1 : 0)];
      const outJL = aJL[state.countJ - (state.countJ > delayJ ? delayJ + 1 : 0)];
      const outKL = aKL[state.countK - (state.countK > delayK ? delayK + 1 : 0)];
      const outLL = aLL[state.countL - (state.countL > delayL ? delayL + 1 : 0)];
      const outIR = aIR[state.countI - (state.countI > delayI ? delayI + 1 : 0)];
      const outJR = aJR[state.countJ - (state.countJ > delayJ ? delayJ + 1 : 0)];
      const outKR = aKR[state.countK - (state.countK > delayK ? delayK + 1 : 0)];
      const outLR = aLR[state.countL - (state.countL > delayL ? delayL + 1 : 0)];

      aAL[state.countA] = outIL - (outJL + outKL + outLL);
      aBL[state.countB] = outJL - (outIL + outKL + outLL);
      aCL[state.countC] = outKL - (outIL + outJL + outLL);
      aDL[state.countD] = outLL - (outIL + outJL + outKL);
      aAR[state.countA] = outIR - (outJR + outKR + outLR);
      aBR[state.countB] = outJR - (outIR + outKR + outLR);
      aCR[state.countC] = outKR - (outIR + outJR + outLR);
      aDR[state.countD] = outLR - (outIR + outJR + outKR);

      state.countA += 1;
      if (state.countA < 0 || state.countA > delayA) {
        state.countA = 0;
      }
      state.countB += 1;
      if (state.countB < 0 || state.countB > delayB) {
        state.countB = 0;
      }
      state.countC += 1;
      if (state.countC < 0 || state.countC > delayC) {
        state.countC = 0;
      }
      state.countD += 1;
      if (state.countD < 0 || state.countD > delayD) {
        state.countD = 0;
      }

      const outAL = aAL[state.countA - (state.countA > delayA ? delayA + 1 : 0)];
      const outBL = aBL[state.countB - (state.countB > delayB ? delayB + 1 : 0)];
      const outCL = aCL[state.countC - (state.countC > delayC ? delayC + 1 : 0)];
      const outDL = aDL[state.countD - (state.countD > delayD ? delayD + 1 : 0)];
      const outAR = aAR[state.countA - (state.countA > delayA ? delayA + 1 : 0)];
      const outBR = aBR[state.countB - (state.countB > delayB ? delayB + 1 : 0)];
      const outCR = aCR[state.countC - (state.countC > delayC ? delayC + 1 : 0)];
      const outDR = aDR[state.countD - (state.countD > delayD ? delayD + 1 : 0)];

      aEL[state.countE] = outAL - (outBL + outCL + outDL);
      aFL[state.countF] = outBL - (outAL + outCL + outDL);
      aGL[state.countG] = outCL - (outAL + outBL + outDL);
      aHL[state.countH] = outDL - (outAL + outBL + outCL);
      aER[state.countE] = outAR - (outBR + outCR + outDR);
      aFR[state.countF] = outBR - (outAR + outCR + outDR);
      aGR[state.countG] = outCR - (outAR + outBR + outDR);
      aHR[state.countH] = outDR - (outAR + outBR + outCR);

      state.countE += 1;
      if (state.countE < 0 || state.countE > delayE) {
        state.countE = 0;
      }
      state.countF += 1;
      if (state.countF < 0 || state.countF > delayF) {
        state.countF = 0;
      }
      state.countG += 1;
      if (state.countG < 0 || state.countG > delayG) {
        state.countG = 0;
      }
      state.countH += 1;
      if (state.countH < 0 || state.countH > delayH) {
        state.countH = 0;
      }

      const outEL = aEL[state.countE - (state.countE > delayE ? delayE + 1 : 0)];
      const outFL = aFL[state.countF - (state.countF > delayF ? delayF + 1 : 0)];
      const outGL = aGL[state.countG - (state.countG > delayG ? delayG + 1 : 0)];
      const outHL = aHL[state.countH - (state.countH > delayH ? delayH + 1 : 0)];
      const outER = aER[state.countE - (state.countE > delayE ? delayE + 1 : 0)];
      const outFR = aFR[state.countF - (state.countF > delayF ? delayF + 1 : 0)];
      const outGR = aGR[state.countG - (state.countG > delayG ? delayG + 1 : 0)];
      const outHR = aHR[state.countH - (state.countH > delayH ? delayH + 1 : 0)];

      state.feedbackAL = outEL - (outFL + outGL + outHL);
      state.feedbackBL = outFL - (outEL + outGL + outHL);
      state.feedbackCL = outGL - (outEL + outFL + outHL);
      state.feedbackDL = outHL - (outEL + outFL + outGL);
      state.feedbackAR = outER - (outFR + outGR + outHR);
      state.feedbackBR = outFR - (outER + outGR + outHR);
      state.feedbackCR = outGR - (outER + outFR + outHR);
      state.feedbackDR = outHR - (outER + outFR + outGR);

      inputSampleL = (outEL + outFL + outGL + outHL) / 8.0;
      inputSampleR = (outER + outFR + outGR + outHR) / 8.0;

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

    state.iirBL = state.iirBL * (1.0 - lowpass) + inputSampleL * lowpass;
    inputSampleL = state.iirBL;
    state.iirBR = state.iirBR * (1.0 - lowpass) + inputSampleR * lowpass;
    inputSampleR = state.iirBR;

    if (wet < 1.0) {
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
