/**
 * Clean-room polyphonic Acoustic & JI Modal Resonator Bank DSP kernel (`W-117`).
 *
 * Features:
 * - Up to 24 parallel complex-phasor damped modal resonators tuned to exact frequency ratios
 *   relative to the played fundamental (supporting JI, EDO, and textbook acoustic geometries:
 *   String, Beam, Membrane, Drumhead, Plate, Marimba, Open/Closed Tube).
 * - Dual exciter: hardness-shaped Mallet strike + continuous ADSR-enveloped filtered-noise
 *   exciter (`bow` / breath) for unconditionally stable bowed strings, blown tubes, and pads.
 * - Optional serial 3-mode wooden/acoustic body formant filter bank (`bodyResonance`).
 * - Unconditionally stable under live microtonal pitch glides.
 */

export const MODAL_MAX_VOICES = 8;
export const MODAL_MAX_MODES = 24;

export type ModalExciterMode = 'mallet' | 'bow' | 'both';

export interface ModalPatchParams {
  ratios: readonly number[];
  decaySec: number;
  damping: number;
  strikeHardness: number;
  inharmonicity: number;
  exciter?: ModalExciterMode;
  noiseTone?: number;
  attackSec?: number;
  bodyResonance?: number;
}

interface BodyBiquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  z1L: number;
  z2L: number;
  z1R: number;
  z2R: number;
}

interface ModalVoice {
  active: boolean;
  id: string;
  age: number;
  freqHz: number;
  targetHz: number;
  glideSamplesRemaining: number;
  glideCoeff: number;
  velocity: number;
  releasing: boolean;
  releaseGain: number;
  bowEnv: number;
  bowLp: number;
  bowHp: number;
  exciterRemaining: number;
  exciterTotal: number;
  exciterLp: number;
  modeRe: Float64Array;
  modeIm: Float64Array;
  panL: number;
  panR: number;
}

export interface ModalBankState {
  sampleRate: number;
  voices: ModalVoice[];
  params: Required<ModalPatchParams>;
  bodyFilters: BodyBiquad[];
  rng: number;
  ageCounter: number;
}

export const DEFAULT_MODAL_PARAMS: Required<ModalPatchParams> = {
  ratios: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  decaySec: 1.8,
  damping: 0.45,
  strikeHardness: 0.6,
  inharmonicity: 0.0,
  exciter: 'mallet',
  noiseTone: 0.55,
  attackSec: 0.015,
  bodyResonance: 0.25,
};

function makeBandpassBiquad(freqHz: number, q: number, sr: number): BodyBiquad {
  const f = Math.min(sr * 0.42, Math.max(40, freqHz));
  const w0 = (2 * Math.PI * f) / sr;
  const sinW = Math.sin(w0);
  const cosW = Math.cos(w0);
  const alpha = sinW / (2 * Math.max(0.5, q));
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
    z1L: 0,
    z2L: 0,
    z1R: 0,
    z2R: 0,
  };
}

function createBodyBank(sr: number): BodyBiquad[] {
  // Classic wooden acoustic body resonances: A0 air (~275 Hz), B1 wood (~490 Hz), bridge hill (~2350 Hz)
  return [
    makeBandpassBiquad(275, 4.5, sr),
    makeBandpassBiquad(490, 5.0, sr),
    makeBandpassBiquad(2350, 2.6, sr),
  ];
}

function createEmptyVoice(): ModalVoice {
  return {
    active: false,
    id: '',
    age: 0,
    freqHz: 261.63,
    targetHz: 261.63,
    glideSamplesRemaining: 0,
    glideCoeff: 1,
    velocity: 0,
    releasing: false,
    releaseGain: 1,
    bowEnv: 0,
    bowLp: 0,
    bowHp: 0,
    exciterRemaining: 0,
    exciterTotal: 1,
    exciterLp: 0,
    modeRe: new Float64Array(MODAL_MAX_MODES),
    modeIm: new Float64Array(MODAL_MAX_MODES),
    panL: 0.7071,
    panR: 0.7071,
  };
}

export function createModalBankState(
  sampleRate = 48000,
  params: ModalPatchParams = DEFAULT_MODAL_PARAMS
): ModalBankState {
  const sr = sampleRate > 0 ? sampleRate : 48000;
  const voices: ModalVoice[] = [];
  for (let i = 0; i < MODAL_MAX_VOICES; i += 1) {
    voices.push(createEmptyVoice());
  }
  return {
    sampleRate: sr,
    voices,
    params: sanitizeModalParams(params),
    bodyFilters: createBodyBank(sr),
    rng: 0x2468ace1,
    ageCounter: 0,
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return min;
  }
  return v < min ? min : v > max ? max : v;
}

export function sanitizeModalParams(p: Partial<ModalPatchParams>): Required<ModalPatchParams> {
  const rawRatios =
    Array.isArray(p.ratios) && p.ratios.length > 0 ? p.ratios : DEFAULT_MODAL_PARAMS.ratios;
  const ratios: number[] = [];
  for (let i = 0; i < Math.min(MODAL_MAX_MODES, rawRatios.length); i += 1) {
    const r = rawRatios[i];
    if (Number.isFinite(r) && r > 0.05 && r <= 32) {
      ratios.push(r);
    }
  }
  if (ratios.length === 0) {
    ratios.push(1);
  }
  const exciter: ModalExciterMode =
    p.exciter === 'bow' || p.exciter === 'both' ? p.exciter : 'mallet';
  return {
    ratios,
    decaySec: clamp(p.decaySec ?? DEFAULT_MODAL_PARAMS.decaySec, 0.05, 12),
    damping: clamp(p.damping ?? DEFAULT_MODAL_PARAMS.damping, 0, 1),
    strikeHardness: clamp(p.strikeHardness ?? DEFAULT_MODAL_PARAMS.strikeHardness, 0, 1),
    inharmonicity: clamp(p.inharmonicity ?? DEFAULT_MODAL_PARAMS.inharmonicity, -0.25, 0.5),
    exciter,
    noiseTone: clamp(p.noiseTone ?? DEFAULT_MODAL_PARAMS.noiseTone, 0, 1),
    attackSec: clamp(p.attackSec ?? DEFAULT_MODAL_PARAMS.attackSec, 0.005, 2.0),
    bodyResonance: clamp(p.bodyResonance ?? DEFAULT_MODAL_PARAMS.bodyResonance, 0, 1),
  };
}

export function updateModalParams(state: ModalBankState, params: Partial<ModalPatchParams>): void {
  state.params = sanitizeModalParams({ ...state.params, ...params });
}

function nextNoise(state: ModalBankState): number {
  let x = state.rng >>> 0;
  x ^= (x << 13) >>> 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  state.rng = x >>> 0;
  return (state.rng / 0xffffffff) * 2 - 1;
}

function allocateVoice(state: ModalBankState, id: string): ModalVoice {
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      return v;
    }
  }
  for (const v of state.voices) {
    if (!v.active) {
      return v;
    }
  }
  let best = state.voices[0];
  for (const v of state.voices) {
    if (v.releasing && !best.releasing) {
      best = v;
    } else if (v.releasing === best.releasing && v.age < best.age) {
      best = v;
    }
  }
  return best;
}

export function modalNoteOn(
  state: ModalBankState,
  id: string,
  freqHz: number,
  velocity = 0.8
): void {
  const hz = clamp(freqHz, 16, state.sampleRate * 0.42);
  const vel = clamp(velocity, 0.01, 1);
  const voice = allocateVoice(state, id);
  state.ageCounter += 1;

  voice.active = true;
  voice.id = id;
  voice.age = state.ageCounter;
  voice.freqHz = hz;
  voice.targetHz = hz;
  voice.glideSamplesRemaining = 0;
  voice.glideCoeff = 1;
  voice.velocity = vel;
  voice.releasing = false;
  voice.releaseGain = 1;
  voice.bowEnv = 0;
  voice.bowLp = 0;
  voice.bowHp = 0;

  // Mallet transient enabled in 'mallet' and 'both' modes
  const hasMallet = state.params.exciter !== 'bow';
  const strikeMs = 18 - state.params.strikeHardness * 16;
  const strikeSamples = hasMallet
    ? Math.max(8, Math.round(strikeMs * 0.001 * state.sampleRate))
    : 0;
  voice.exciterRemaining = strikeSamples;
  voice.exciterTotal = Math.max(1, strikeSamples);
  voice.exciterLp = 0;
  voice.modeRe.fill(0);
  voice.modeIm.fill(0);

  const pan = ((state.ageCounter % 5) - 2) * 0.12;
  const angle = (pan + 1) * 0.25 * Math.PI;
  voice.panL = Math.cos(angle);
  voice.panR = Math.sin(angle);
}

export function modalNoteOff(state: ModalBankState, id: string): void {
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.releasing = true;
    }
  }
}

export function modalGlide(
  state: ModalBankState,
  id: string,
  targetHz: number,
  glideSeconds: number
): void {
  const hz = clamp(targetHz, 16, state.sampleRate * 0.42);
  const samples = Math.max(1, Math.round(clamp(glideSeconds, 0.001, 10) * state.sampleRate));
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.targetHz = hz;
      v.glideSamplesRemaining = samples;
      v.glideCoeff = (hz / Math.max(16, v.freqHz)) ** (1 / samples);
    }
  }
}

export function modalStopAll(state: ModalBankState): void {
  for (const v of state.voices) {
    v.releasing = true;
  }
}

export function processModalBlock(
  state: ModalBankState,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number }
): void {
  const frames = Math.min(outL.length, outR.length);
  for (let i = 0; i < frames; i += 1) {
    outL[i] = 0;
    outR[i] = 0;
  }

  const sr = state.sampleRate;
  const {
    ratios,
    decaySec,
    damping,
    strikeHardness,
    inharmonicity,
    exciter,
    noiseTone,
    attackSec,
    bodyResonance,
  } = state.params;
  const hasBow = exciter === 'bow' || exciter === 'both';
  const modeCount = ratios.length;
  const invModeNorm = 1 / Math.sqrt(modeCount);
  const nyquistLimit = sr * 0.46;
  const exciterAlpha = 0.08 + strikeHardness * 0.85;
  const bowLpAlpha = 0.03 + noiseTone * 0.65;
  const bowAttack = 1 - Math.exp(-1 / (Math.max(0.005, attackSec) * sr));
  const bowRelease = 1 - Math.exp(-1 / (0.16 * sr));
  const releaseDecay = Math.exp(-1 / ((hasBow ? 0.22 : 0.14) * sr));

  for (const voice of state.voices) {
    if (!voice.active) {
      continue;
    }

    let maxEnergy = 0;

    for (let i = 0; i < frames; i += 1) {
      if (voice.glideSamplesRemaining > 0) {
        voice.freqHz *= voice.glideCoeff;
        voice.glideSamplesRemaining -= 1;
        if (voice.glideSamplesRemaining === 0) {
          voice.freqHz = voice.targetHz;
        }
      }

      // Compute combined mallet + continuous filtered-noise (bow/breath) exciter
      let exc = 0;
      if (voice.exciterRemaining > 0) {
        const progress = 1 - voice.exciterRemaining / voice.exciterTotal;
        const env = Math.sin(Math.PI * progress);
        const raw = nextNoise(state) * 0.7 + (progress < 0.15 ? 0.6 : 0);
        voice.exciterLp += exciterAlpha * (raw - voice.exciterLp);
        exc += voice.exciterLp * env * voice.velocity * 0.45;
        voice.exciterRemaining -= 1;
      }

      if (hasBow) {
        const target = voice.releasing ? 0 : voice.velocity;
        const rate = voice.releasing ? bowRelease : bowAttack;
        voice.bowEnv += rate * (target - voice.bowEnv);
        if (voice.bowEnv > 1e-5) {
          const raw = nextNoise(state);
          voice.bowLp += bowLpAlpha * (raw - voice.bowLp);
          // Gentle DC highpass on continuous noise so low modes never accumulate DC bias
          voice.bowHp += 0.004 * (voice.bowLp - voice.bowHp);
          const shapedNoise = voice.bowLp - voice.bowHp;
          exc += shapedNoise * voice.bowEnv * 0.032;
        }
      }

      if (voice.releasing) {
        voice.releaseGain *= releaseDecay;
      }

      let sumL = 0;
      let sumR = 0;
      const baseHz = voice.freqHz;

      for (let m = 0; m < modeCount; m += 1) {
        const r = ratios[m];
        const stretch = Math.sqrt(Math.max(0.25, 1 + inharmonicity * 0.025 * m * m));
        const modeHz = baseHz * r * stretch;
        if (modeHz >= nyquistLimit) {
          voice.modeRe[m] = 0;
          voice.modeIm[m] = 0;
          continue;
        }

        const modeDecaySec = decaySec / (1 + damping * 2.5 * Math.max(0, r - 1));
        const poleR = Math.exp(-6.907755278982137 / Math.max(8, modeDecaySec * sr));
        const omega = (2 * Math.PI * modeHz) / sr;
        const cosW = Math.cos(omega) * poleR;
        const sinW = Math.sin(omega) * poleR;

        const modeGain = 1 / (1 + m * (0.42 - strikeHardness * 0.3));
        const prevRe = voice.modeRe[m];
        const prevIm = voice.modeIm[m];
        const nextRe = prevRe * cosW - prevIm * sinW + exc * modeGain;
        const nextIm = prevRe * sinW + prevIm * cosW;
        voice.modeRe[m] = nextRe;
        voice.modeIm[m] = nextIm;

        if ((m & 1) === 0) {
          sumL += nextRe;
          sumR += nextRe * 0.85;
        } else {
          sumL += nextRe * 0.85;
          sumR += nextRe;
        }
        const e = Math.abs(nextRe) + Math.abs(nextIm);
        if (e > maxEnergy) {
          maxEnergy = e;
        }
      }

      const scale = invModeNorm * voice.releaseGain;
      outL[i] += sumL * scale * voice.panL;
      outR[i] += sumR * scale * voice.panR;
    }

    if (
      voice.exciterRemaining === 0 &&
      voice.bowEnv < 1e-4 &&
      (maxEnergy < 1e-6 || (voice.releasing && voice.releaseGain < 1e-4))
    ) {
      voice.active = false;
    }
  }

  // Serial acoustic wooden body formant blend + soft tanh limiter
  const bodyWet = bodyResonance * 0.75;
  const bodyFilters = state.bodyFilters;
  for (let i = 0; i < frames; i += 1) {
    let sL = outL[i];
    let sR = outR[i];
    if (bodyWet > 1e-4) {
      let bodyL = 0;
      let bodyR = 0;
      for (const f of bodyFilters) {
        const yL = f.b0 * sL + f.z1L;
        f.z1L = f.b1 * sL - f.a1 * yL + f.z2L;
        f.z2L = f.b2 * sL - f.a2 * yL;
        bodyL += yL;

        const yR = f.b0 * sR + f.z1R;
        f.z1R = f.b1 * sR - f.a1 * yR + f.z2R;
        f.z2R = f.b2 * sR - f.a2 * yR;
        bodyR += yR;
      }
      sL = sL * (1 - bodyWet * 0.45) + bodyL * bodyWet;
      sR = sR * (1 - bodyWet * 0.45) + bodyR * bodyWet;
    }
    outL[i] = Math.tanh(sL);
    outR[i] = Math.tanh(sR);
  }
}
