/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed TypeScript translation of Airwindows `CreamCoat` (`processDoubleReplacing`).
 *
 * Original C++ source: Airwindows `CreamCoat` (`CreamCoatProc.cpp`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 *
 * 17-room Householder matrix short reverb with Bezier undersampling (`DeRez`),
 * predelay, and additive submix dry/wet law (0.5 = full dry + full wet).
 */
import {
  AW_DEFAULT_SEED_L,
  AW_DEFAULT_SEED_R,
  AW_DENORMAL_SCALE,
  AW_DENORMAL_THRESHOLD,
  applyAirwindowsFloat32Dither,
  nextFpd,
} from './airwindowsDither';

const PREDELAY = 15000;
const KSHORT_A = 350;
const KSHORT_B = 1710;
const KSHORT_C = 1610;
const KSHORT_D = 835;
const KSHORT_E = 700;
const KSHORT_F = 1260;
const KSHORT_G = 1110;
const KSHORT_H = 1768;
const KSHORT_I = 280;
const KSHORT_J = 2645;
const KSHORT_K = 1410;
const KSHORT_L = 1175;
const KSHORT_M = 12;
const KSHORT_N = 3110;
const KSHORT_O = 120;
const KSHORT_P = 2370;

const BEZ_AL = 0;
const BEZ_AR = 1;
const BEZ_BL = 2;
const BEZ_BR = 3;
const BEZ_CL = 4;
const BEZ_CR = 5;
const BEZ_IN_L = 6;
const BEZ_IN_R = 7;
const BEZ_UNIN_L = 8;
const BEZ_UNIN_R = 9;
const BEZ_SAMP_L = 10;
const BEZ_SAMP_R = 11;
const BEZ_CYCLE = 12;
const BEZ_TOTAL = 13;

type RoomLengths = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

const ROOM_TABLES: readonly RoomLengths[] = [
  [65, 124, 83, 180, 200, 291, 108, 189, 73, 410, 479, 310, 11, 928, 23, 654], // 0: Short96
  [114, 205, 498, 195, 205, 318, 143, 254, 64, 721, 512, 324, 11, 782, 26, 394], // 1: Short107
  [118, 272, 292, 145, 200, 241, 204, 504, 50, 678, 424, 412, 11, 1124, 47, 766], // 2: Short135
  [19, 474, 301, 275, 260, 321, 371, 571, 50, 410, 697, 414, 11, 986, 47, 522], // 3: Short143
  [112, 387, 452, 289, 173, 476, 321, 593, 73, 343, 829, 91, 11, 1055, 43, 862], // 4: Short166
  [60, 368, 295, 272, 210, 284, 326, 830, 125, 236, 737, 486, 11, 1178, 75, 902], // 5: Short189
  [73, 311, 472, 251, 134, 509, 393, 591, 124, 1070, 340, 525, 11, 1367, 75, 816], // 6: Short225
  [159, 518, 514, 165, 275, 494, 296, 667, 75, 1101, 116, 414, 11, 1261, 79, 998], // 7: Short252
  [41, 741, 274, 59, 306, 332, 291, 767, 42, 881, 959, 422, 11, 1237, 45, 958], // 8: Short255
  [251, 437, 783, 189, 130, 272, 244, 761, 128, 1190, 320, 491, 11, 1409, 58, 455], // 9: Short323
  [316, 510, 1087, 349, 359, 74, 79, 1269, 34, 693, 749, 511, 11, 1751, 93, 403], // 10: Short427
  [254, 651, 845, 316, 373, 267, 182, 857, 215, 1535, 1127, 315, 11, 1649, 97, 829], // 11: Short470
  [113, 101, 673, 357, 340, 229, 278, 1008, 265, 1890, 155, 267, 11, 2233, 116, 600], // 12: Short606
  [218, 1058, 862, 505, 297, 580, 532, 1387, 120, 576, 1409, 473, 11, 1991, 76, 685], // 13: Short643
  [78, 760, 982, 528, 445, 1128, 130, 708, 22, 2144, 354, 1169, 11, 2782, 58, 1515], // 14: Short809
  [330, 107, 1110, 371, 620, 143, 1014, 1763, 184, 2068, 1406, 595, 11, 2639, 33, 1594], // 15: Short984
  [336, 1660, 386, 623, 693, 1079, 891, 1574, 24, 2641, 1239, 775, 11, 3104, 55, 2366], // 16: Short1541
];

export interface CreamCoatState {
  sampleRate: number;
  fpdL: number;
  fpdR: number;

  aAL: Float64Array;
  aBL: Float64Array;
  aCL: Float64Array;
  aDL: Float64Array;
  aEL: Float64Array;
  aFL: Float64Array;
  aGL: Float64Array;
  aHL: Float64Array;
  aIL: Float64Array;
  aJL: Float64Array;
  aKL: Float64Array;
  aLL: Float64Array;
  aML: Float64Array;
  aNL: Float64Array;
  aOL: Float64Array;
  aPL: Float64Array;

  aAR: Float64Array;
  aBR: Float64Array;
  aCR: Float64Array;
  aDR: Float64Array;
  aER: Float64Array;
  aFR: Float64Array;
  aGR: Float64Array;
  aHR: Float64Array;
  aIR: Float64Array;
  aJR: Float64Array;
  aKR: Float64Array;
  aLR: Float64Array;
  aMR: Float64Array;
  aNR: Float64Array;
  aOR: Float64Array;
  aPR: Float64Array;

  aZL: Float64Array;
  aZR: Float64Array;

  feedbackAL: number;
  feedbackBL: number;
  feedbackCL: number;
  feedbackDL: number;

  feedbackDR: number;
  feedbackHR: number;
  feedbackLR: number;
  feedbackPR: number;

  countAL: number;
  countBL: number;
  countCL: number;
  countDL: number;
  countEL: number;
  countFL: number;
  countGL: number;
  countHL: number;
  countIL: number;
  countJL: number;
  countKL: number;
  countLL: number;
  countML: number;
  countNL: number;
  countOL: number;
  countPL: number;

  countAR: number;
  countBR: number;
  countCR: number;
  countDR: number;
  countER: number;
  countFR: number;
  countGR: number;
  countHR: number;
  countIR: number;
  countJR: number;
  countKR: number;
  countLR: number;
  countMR: number;
  countNR: number;
  countOR: number;
  countPR: number;

  countZ: number;

  shortA: number;
  shortB: number;
  shortC: number;
  shortD: number;
  shortE: number;
  shortF: number;
  shortG: number;
  shortH: number;
  shortI: number;
  shortJ: number;
  shortK: number;
  shortL: number;
  shortM: number;
  shortN: number;
  shortO: number;
  shortP: number;

  prevclearcoat: number;
  bez: Float64Array;
}

export interface CreamCoatParams {
  /** A (0..1): room geometry select (`0..16`, small room to 1541-seat hall). */
  select: number;
  /** B (0..1): feedback regeneration. */
  regen: number;
  /** C (0..1): Bezier undersampling rate (`1.0` = full rate). */
  derez: number;
  /** D (0..1): predelay time. */
  predelay: number;
  /** E (0..1): submix wetness (`0.5` = full dry + full wet). */
  mix: number;
}

export function createCreamCoatState(
  sampleRate = 44100,
  seedL = AW_DEFAULT_SEED_L,
  seedR = AW_DEFAULT_SEED_R
): CreamCoatState {
  const bez = new Float64Array(BEZ_TOTAL);
  bez[BEZ_CYCLE] = 1.0;

  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    fpdL: seedL >>> 0,
    fpdR: seedR >>> 0,

    aAL: new Float64Array(KSHORT_A + 5),
    aBL: new Float64Array(KSHORT_B + 5),
    aCL: new Float64Array(KSHORT_C + 5),
    aDL: new Float64Array(KSHORT_D + 5),
    aEL: new Float64Array(KSHORT_E + 5),
    aFL: new Float64Array(KSHORT_F + 5),
    aGL: new Float64Array(KSHORT_G + 5),
    aHL: new Float64Array(KSHORT_H + 5),
    aIL: new Float64Array(KSHORT_I + 5),
    aJL: new Float64Array(KSHORT_J + 5),
    aKL: new Float64Array(KSHORT_K + 5),
    aLL: new Float64Array(KSHORT_L + 5),
    aML: new Float64Array(KSHORT_M + 5),
    aNL: new Float64Array(KSHORT_N + 5),
    aOL: new Float64Array(KSHORT_O + 5),
    aPL: new Float64Array(KSHORT_P + 5),

    aAR: new Float64Array(KSHORT_A + 5),
    aBR: new Float64Array(KSHORT_B + 5),
    aCR: new Float64Array(KSHORT_C + 5),
    aDR: new Float64Array(KSHORT_D + 5),
    aER: new Float64Array(KSHORT_E + 5),
    aFR: new Float64Array(KSHORT_F + 5),
    aGR: new Float64Array(KSHORT_G + 5),
    aHR: new Float64Array(KSHORT_H + 5),
    aIR: new Float64Array(KSHORT_I + 5),
    aJR: new Float64Array(KSHORT_J + 5),
    aKR: new Float64Array(KSHORT_K + 5),
    aLR: new Float64Array(KSHORT_L + 5),
    aMR: new Float64Array(KSHORT_M + 5),
    aNR: new Float64Array(KSHORT_N + 5),
    aOR: new Float64Array(KSHORT_O + 5),
    aPR: new Float64Array(KSHORT_P + 5),

    aZL: new Float64Array(PREDELAY + 5),
    aZR: new Float64Array(PREDELAY + 5),

    feedbackAL: 0.0,
    feedbackBL: 0.0,
    feedbackCL: 0.0,
    feedbackDL: 0.0,

    feedbackDR: 0.0,
    feedbackHR: 0.0,
    feedbackLR: 0.0,
    feedbackPR: 0.0,

    countAL: 1,
    countBL: 1,
    countCL: 1,
    countDL: 1,
    countEL: 1,
    countFL: 1,
    countGL: 1,
    countHL: 1,
    countIL: 1,
    countJL: 1,
    countKL: 1,
    countLL: 1,
    countML: 1,
    countNL: 1,
    countOL: 1,
    countPL: 1,

    countAR: 1,
    countBR: 1,
    countCR: 1,
    countDR: 1,
    countER: 1,
    countFR: 1,
    countGR: 1,
    countHR: 1,
    countIR: 1,
    countJR: 1,
    countKR: 1,
    countLR: 1,
    countMR: 1,
    countNR: 1,
    countOR: 1,
    countPR: 1,

    countZ: 1,

    shortA: 336,
    shortB: 1660,
    shortC: 386,
    shortD: 623,
    shortE: 693,
    shortF: 1079,
    shortG: 891,
    shortH: 1574,
    shortI: 24,
    shortJ: 2641,
    shortK: 1239,
    shortL: 775,
    shortM: 11,
    shortN: 3104,
    shortO: 55,
    shortP: 2366,

    prevclearcoat: -1,
    bez,
  };
}

function resetMatrixBuffers(state: CreamCoatState): void {
  state.aAL.fill(0.0);
  state.aAR.fill(0.0);
  state.aBL.fill(0.0);
  state.aBR.fill(0.0);
  state.aCL.fill(0.0);
  state.aCR.fill(0.0);
  state.aDL.fill(0.0);
  state.aDR.fill(0.0);
  state.aEL.fill(0.0);
  state.aER.fill(0.0);
  state.aFL.fill(0.0);
  state.aFR.fill(0.0);
  state.aGL.fill(0.0);
  state.aGR.fill(0.0);
  state.aHL.fill(0.0);
  state.aHR.fill(0.0);
  state.aIL.fill(0.0);
  state.aIR.fill(0.0);
  state.aJL.fill(0.0);
  state.aJR.fill(0.0);
  state.aKL.fill(0.0);
  state.aKR.fill(0.0);
  state.aLL.fill(0.0);
  state.aLR.fill(0.0);
  state.aML.fill(0.0);
  state.aMR.fill(0.0);
  state.aNL.fill(0.0);
  state.aNR.fill(0.0);
  state.aOL.fill(0.0);
  state.aOR.fill(0.0);
  state.aPL.fill(0.0);
  state.aPR.fill(0.0);

  state.countAL = 1;
  state.countBL = 1;
  state.countCL = 1;
  state.countDL = 1;
  state.countEL = 1;
  state.countFL = 1;
  state.countGL = 1;
  state.countHL = 1;
  state.countIL = 1;
  state.countJL = 1;
  state.countKL = 1;
  state.countLL = 1;
  state.countML = 1;
  state.countNL = 1;
  state.countOL = 1;
  state.countPL = 1;

  state.countAR = 1;
  state.countBR = 1;
  state.countCR = 1;
  state.countDR = 1;
  state.countER = 1;
  state.countFR = 1;
  state.countGR = 1;
  state.countHR = 1;
  state.countIR = 1;
  state.countJR = 1;
  state.countKR = 1;
  state.countLR = 1;
  state.countMR = 1;
  state.countNR = 1;
  state.countOR = 1;
  state.countPR = 1;
}

export function processCreamCoatBlock(
  state: CreamCoatState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: CreamCoatParams,
  ditherFloat32 = false
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  let overallscale = 1.0;
  overallscale /= 44100.0;
  overallscale *= state.sampleRate;

  const clearcoat = Math.trunc(params.select * 16.999);
  if (clearcoat !== state.prevclearcoat) {
    resetMatrixBuffers(state);
    const table = ROOM_TABLES[clearcoat] ?? ROOM_TABLES[16];
    state.shortA = table[0];
    state.shortB = table[1];
    state.shortC = table[2];
    state.shortD = table[3];
    state.shortE = table[4];
    state.shortF = table[5];
    state.shortG = table[6];
    state.shortH = table[7];
    state.shortI = table[8];
    state.shortJ = table[9];
    state.shortK = table[10];
    state.shortL = table[11];
    state.shortM = table[12];
    state.shortN = table[13];
    state.shortO = table[14];
    state.shortP = table[15];
    state.prevclearcoat = clearcoat;
  }

  const regen = (1.0 - (1.0 - params.regen) ** 2.0) * 0.0625;
  let derez = params.derez / overallscale;
  if (derez < 0.0005) {
    derez = 0.0005;
  }
  if (derez > 1.0) {
    derez = 1.0;
  }
  derez = 1.0 / Math.trunc(1.0 / derez);
  const adjPredelay = Math.trunc(PREDELAY * params.predelay * derez);

  let wet = params.mix * 2.0;
  let dry = 2.0 - wet;
  if (wet > 1.0) {
    wet = 1.0;
  } else {
    wet *= wet;
  }
  if (wet < 0.0) {
    wet = 0.0;
  }
  if (dry > 1.0) {
    dry = 1.0;
  }
  if (dry < 0.0) {
    dry = 0.0;
  }

  const {
    aAL,
    aBL,
    aCL,
    aDL,
    aEL,
    aFL,
    aGL,
    aHL,
    aIL,
    aJL,
    aKL,
    aLL,
    aML,
    aNL,
    aOL,
    aPL,
    aAR,
    aBR,
    aCR,
    aDR,
    aER,
    aFR,
    aGR,
    aHR,
    aIR,
    aJR,
    aKR,
    aLR,
    aMR,
    aNR,
    aOR,
    aPR,
    aZL,
    aZR,
    bez,
  } = state;

  const {
    shortA,
    shortB,
    shortC,
    shortD,
    shortE,
    shortF,
    shortG,
    shortH,
    shortI,
    shortJ,
    shortK,
    shortL,
    shortM,
    shortN,
    shortO,
    shortP,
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
    let drySampleL = inputSampleL;
    let drySampleR = inputSampleR;

    bez[BEZ_CYCLE] += derez;
    bez[BEZ_SAMP_L] += (inputSampleL + bez[BEZ_IN_L]) * derez;
    bez[BEZ_SAMP_R] += (inputSampleR + bez[BEZ_IN_R]) * derez;
    bez[BEZ_IN_L] = inputSampleL;
    bez[BEZ_IN_R] = inputSampleR;

    if (bez[BEZ_CYCLE] > 1.0) {
      bez[BEZ_CYCLE] = 0.0;

      // predelay
      aZL[state.countZ] = bez[BEZ_SAMP_L];
      aZR[state.countZ] = bez[BEZ_SAMP_R];
      state.countZ += 1;
      if (state.countZ < 0 || state.countZ > adjPredelay) {
        state.countZ = 0;
      }
      const zIdx = state.countZ - (state.countZ > adjPredelay ? adjPredelay + 1 : 0);
      bez[BEZ_SAMP_L] = aZL[zIdx];
      bez[BEZ_SAMP_R] = aZR[zIdx];

      const inLStage = bez[BEZ_SAMP_L] + bez[BEZ_UNIN_L];
      aAL[state.countAL] = inLStage + state.feedbackAL * regen;
      aBL[state.countBL] = inLStage + state.feedbackBL * regen;
      aCL[state.countCL] = inLStage + state.feedbackCL * regen;
      aDL[state.countDL] = inLStage + state.feedbackDL * regen;
      bez[BEZ_UNIN_L] = bez[BEZ_SAMP_L];

      const inRStage = bez[BEZ_SAMP_R] + bez[BEZ_UNIN_R];
      aDR[state.countDR] = inRStage + state.feedbackDR * regen;
      aHR[state.countHR] = inRStage + state.feedbackHR * regen;
      aLR[state.countLR] = inRStage + state.feedbackLR * regen;
      aPR[state.countPR] = inRStage + state.feedbackPR * regen;
      bez[BEZ_UNIN_R] = bez[BEZ_SAMP_R];

      state.countAL += 1;
      if (state.countAL < 0 || state.countAL > shortA) {
        state.countAL = 0;
      }
      state.countBL += 1;
      if (state.countBL < 0 || state.countBL > shortB) {
        state.countBL = 0;
      }
      state.countCL += 1;
      if (state.countCL < 0 || state.countCL > shortC) {
        state.countCL = 0;
      }
      state.countDL += 1;
      if (state.countDL < 0 || state.countDL > shortD) {
        state.countDL = 0;
      }

      state.countDR += 1;
      if (state.countDR < 0 || state.countDR > shortD) {
        state.countDR = 0;
      }
      state.countHR += 1;
      if (state.countHR < 0 || state.countHR > shortH) {
        state.countHR = 0;
      }
      state.countLR += 1;
      if (state.countLR < 0 || state.countLR > shortL) {
        state.countLR = 0;
      }
      state.countPR += 1;
      if (state.countPR < 0 || state.countPR > shortP) {
        state.countPR = 0;
      }

      const outAL = aAL[state.countAL - (state.countAL > shortA ? shortA + 1 : 0)];
      const outBL = aBL[state.countBL - (state.countBL > shortB ? shortB + 1 : 0)];
      const outCL = aCL[state.countCL - (state.countCL > shortC ? shortC + 1 : 0)];
      const outDL = aDL[state.countDL - (state.countDL > shortD ? shortD + 1 : 0)];

      const outDR = aDR[state.countDR - (state.countDR > shortD ? shortD + 1 : 0)];
      const outHR = aHR[state.countHR - (state.countHR > shortH ? shortH + 1 : 0)];
      const outLR = aLR[state.countLR - (state.countLR > shortL ? shortL + 1 : 0)];
      const outPR = aPR[state.countPR - (state.countPR > shortP ? shortP + 1 : 0)];

      aEL[state.countEL] = outAL - (outBL + outCL + outDL);
      aFL[state.countFL] = outBL - (outAL + outCL + outDL);
      aGL[state.countGL] = outCL - (outAL + outBL + outDL);
      aHL[state.countHL] = outDL - (outAL + outBL + outCL);

      aCR[state.countCR] = outDR - (outHR + outLR + outPR);
      aGR[state.countGR] = outHR - (outDR + outLR + outPR);
      aKR[state.countKR] = outLR - (outDR + outHR + outPR);
      aOR[state.countOR] = outPR - (outDR + outHR + outLR);

      state.countEL += 1;
      if (state.countEL < 0 || state.countEL > shortE) {
        state.countEL = 0;
      }
      state.countFL += 1;
      if (state.countFL < 0 || state.countFL > shortF) {
        state.countFL = 0;
      }
      state.countGL += 1;
      if (state.countGL < 0 || state.countGL > shortG) {
        state.countGL = 0;
      }
      state.countHL += 1;
      if (state.countHL < 0 || state.countHL > shortH) {
        state.countHL = 0;
      }

      state.countCR += 1;
      if (state.countCR < 0 || state.countCR > shortC) {
        state.countCR = 0;
      }
      state.countGR += 1;
      if (state.countGR < 0 || state.countGR > shortG) {
        state.countGR = 0;
      }
      state.countKR += 1;
      if (state.countKR < 0 || state.countKR > shortK) {
        state.countKR = 0;
      }
      state.countOR += 1;
      if (state.countOR < 0 || state.countOR > shortO) {
        state.countOR = 0;
      }

      const outEL = aEL[state.countEL - (state.countEL > shortE ? shortE + 1 : 0)];
      const outFL = aFL[state.countFL - (state.countFL > shortF ? shortF + 1 : 0)];
      const outGL = aGL[state.countGL - (state.countGL > shortG ? shortG + 1 : 0)];
      const outHL = aHL[state.countHL - (state.countHL > shortH ? shortH + 1 : 0)];

      const outCR = aCR[state.countCR - (state.countCR > shortC ? shortC + 1 : 0)];
      const outGR = aGR[state.countGR - (state.countGR > shortG ? shortG + 1 : 0)];
      const outKR = aKR[state.countKR - (state.countKR > shortK ? shortK + 1 : 0)];
      const outOR = aOR[state.countOR - (state.countOR > shortO ? shortO + 1 : 0)];

      aIL[state.countIL] = outEL - (outFL + outGL + outHL);
      aJL[state.countJL] = outFL - (outEL + outGL + outHL);
      aKL[state.countKL] = outGL - (outEL + outFL + outHL);
      aLL[state.countLL] = outHL - (outEL + outFL + outGL);

      aBR[state.countBR] = outCR - (outGR + outKR + outOR);
      aFR[state.countFR] = outGR - (outCR + outKR + outOR);
      aJR[state.countJR] = outKR - (outCR + outGR + outOR);
      aNR[state.countNR] = outOR - (outCR + outGR + outKR);

      state.countIL += 1;
      if (state.countIL < 0 || state.countIL > shortI) {
        state.countIL = 0;
      }
      state.countJL += 1;
      if (state.countJL < 0 || state.countJL > shortJ) {
        state.countJL = 0;
      }
      state.countKL += 1;
      if (state.countKL < 0 || state.countKL > shortK) {
        state.countKL = 0;
      }
      state.countLL += 1;
      if (state.countLL < 0 || state.countLL > shortL) {
        state.countLL = 0;
      }

      state.countBR += 1;
      if (state.countBR < 0 || state.countBR > shortB) {
        state.countBR = 0;
      }
      state.countFR += 1;
      if (state.countFR < 0 || state.countFR > shortF) {
        state.countFR = 0;
      }
      state.countJR += 1;
      if (state.countJR < 0 || state.countJR > shortJ) {
        state.countJR = 0;
      }
      state.countNR += 1;
      if (state.countNR < 0 || state.countNR > shortN) {
        state.countNR = 0;
      }

      const outIL = aIL[state.countIL - (state.countIL > shortI ? shortI + 1 : 0)];
      const outJL = aJL[state.countJL - (state.countJL > shortJ ? shortJ + 1 : 0)];
      const outKL = aKL[state.countKL - (state.countKL > shortK ? shortK + 1 : 0)];
      const outLL = aLL[state.countLL - (state.countLL > shortL ? shortL + 1 : 0)];

      const outBR = aBR[state.countBR - (state.countBR > shortB ? shortB + 1 : 0)];
      const outFR = aFR[state.countFR - (state.countFR > shortF ? shortF + 1 : 0)];
      const outJR = aJR[state.countJR - (state.countJR > shortJ ? shortJ + 1 : 0)];
      const outNR = aNR[state.countNR - (state.countNR > shortN ? shortN + 1 : 0)];

      aML[state.countML] = outIL - (outJL + outKL + outLL);
      aNL[state.countNL] = outJL - (outIL + outKL + outLL);
      aOL[state.countOL] = outKL - (outIL + outJL + outLL);
      aPL[state.countPL] = outLL - (outIL + outJL + outKL);

      aAR[state.countAR] = outBR - (outFR + outJR + outNR);
      aER[state.countER] = outFR - (outBR + outJR + outNR);
      aIR[state.countIR] = outJR - (outBR + outFR + outNR);
      aMR[state.countMR] = outNR - (outBR + outFR + outJR);

      state.countML += 1;
      if (state.countML < 0 || state.countML > shortM) {
        state.countML = 0;
      }
      state.countNL += 1;
      if (state.countNL < 0 || state.countNL > shortN) {
        state.countNL = 0;
      }
      state.countOL += 1;
      if (state.countOL < 0 || state.countOL > shortO) {
        state.countOL = 0;
      }
      state.countPL += 1;
      if (state.countPL < 0 || state.countPL > shortP) {
        state.countPL = 0;
      }

      state.countAR += 1;
      if (state.countAR < 0 || state.countAR > shortA) {
        state.countAR = 0;
      }
      state.countER += 1;
      if (state.countER < 0 || state.countER > shortE) {
        state.countER = 0;
      }
      state.countIR += 1;
      if (state.countIR < 0 || state.countIR > shortI) {
        state.countIR = 0;
      }
      state.countMR += 1;
      if (state.countMR < 0 || state.countMR > shortM) {
        state.countMR = 0;
      }

      const outML = aML[state.countML - (state.countML > shortM ? shortM + 1 : 0)];
      const outNL = aNL[state.countNL - (state.countNL > shortN ? shortN + 1 : 0)];
      const outOL = aOL[state.countOL - (state.countOL > shortO ? shortO + 1 : 0)];
      const outPL = aPL[state.countPL - (state.countPL > shortP ? shortP + 1 : 0)];

      const outAR = aAR[state.countAR - (state.countAR > shortA ? shortA + 1 : 0)];
      const outER = aER[state.countER - (state.countER > shortE ? shortE + 1 : 0)];
      const outIR = aIR[state.countIR - (state.countIR > shortI ? shortI + 1 : 0)];
      const outMR = aMR[state.countMR - (state.countMR > shortM ? shortM + 1 : 0)];

      state.feedbackAL = outML - (outNL + outOL + outPL);
      state.feedbackDR = outAR - (outER + outIR + outMR);
      state.feedbackBL = outNL - (outML + outOL + outPL);
      state.feedbackHR = outER - (outAR + outIR + outMR);
      state.feedbackCL = outOL - (outML + outNL + outPL);
      state.feedbackLR = outIR - (outAR + outER + outMR);
      state.feedbackDL = outPL - (outML + outNL + outOL);
      state.feedbackPR = outMR - (outAR + outER + outIR);

      inputSampleL = (outML + outNL + outOL + outPL) / 32.0;
      inputSampleR = (outAR + outER + outIR + outMR) / 32.0;

      bez[BEZ_CL] = bez[BEZ_BL];
      bez[BEZ_BL] = bez[BEZ_AL];
      bez[BEZ_AL] = inputSampleL;
      bez[BEZ_SAMP_L] = 0.0;

      bez[BEZ_CR] = bez[BEZ_BR];
      bez[BEZ_BR] = bez[BEZ_AR];
      bez[BEZ_AR] = inputSampleR;
      bez[BEZ_SAMP_R] = 0.0;
    }

    const cycle = bez[BEZ_CYCLE];
    const invCycle = 1.0 - cycle;
    const CBL = bez[BEZ_CL] * invCycle + bez[BEZ_BL] * cycle;
    const CBR = bez[BEZ_CR] * invCycle + bez[BEZ_BR] * cycle;
    const BAL = bez[BEZ_BL] * invCycle + bez[BEZ_AL] * cycle;
    const BAR = bez[BEZ_BR] * invCycle + bez[BEZ_AR] * cycle;
    inputSampleL = (bez[BEZ_BL] + CBL * invCycle + BAL * cycle) * 0.125;
    inputSampleR = (bez[BEZ_BR] + CBR * invCycle + BAR * cycle) * 0.125;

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

    if (wet < 1.0) {
      inputSampleL *= wet;
      inputSampleR *= wet;
    }
    if (dry < 1.0) {
      drySampleL *= dry;
      drySampleR *= dry;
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
