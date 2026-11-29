/**
 * Clean-room polyphonic JI Modal Resonator Bank DSP kernel (`W-117`).
 *
 * Each voice runs up to 16 parallel complex-phasor damped modal resonators tuned to exact
 * frequency ratios relative to the played fundamental (supporting arbitrary microtonal / JI
 * harmonic and inharmonic spectra), driven by a hardness-shaped impulse/noise strike exciter.
 * Unconditionally stable under live microtonal pitch glides.
 */

export const MODAL_MAX_VOICES = 8;
export const MODAL_MAX_MODES = 16;

export interface ModalPatchParams {
  ratios: readonly number[];
  decaySec: number;
  damping: number;
  strikeHardness: number;
  inharmonicity: number;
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
  params: ModalPatchParams;
  rng: number;
  ageCounter: number;
}

export const DEFAULT_MODAL_PARAMS: ModalPatchParams = {
  ratios: [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.25],
  decaySec: 1.8,
  damping: 0.45,
  strikeHardness: 0.6,
  inharmonicity: 0.0,
};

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
  const voices: ModalVoice[] = [];
  for (let i = 0; i < MODAL_MAX_VOICES; i += 1) {
    voices.push(createEmptyVoice());
  }
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 48000,
    voices,
    params: sanitizeModalParams(params),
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

export function sanitizeModalParams(p: Partial<ModalPatchParams>): ModalPatchParams {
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
  return {
    ratios,
    decaySec: clamp(p.decaySec ?? DEFAULT_MODAL_PARAMS.decaySec, 0.05, 12),
    damping: clamp(p.damping ?? DEFAULT_MODAL_PARAMS.damping, 0, 1),
    strikeHardness: clamp(p.strikeHardness ?? DEFAULT_MODAL_PARAMS.strikeHardness, 0, 1),
    inharmonicity: clamp(p.inharmonicity ?? DEFAULT_MODAL_PARAMS.inharmonicity, -0.25, 0.5),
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
  // Reuse same id if active
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      return v;
    }
  }
  // Free voice
  for (const v of state.voices) {
    if (!v.active) {
      return v;
    }
  }
  // Steal oldest releasing voice, else oldest active voice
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

  // Shorter, brighter strike for harder mallets (2 ms .. 18 ms)
  const strikeMs = 18 - state.params.strikeHardness * 16;
  const strikeSamples = Math.max(8, Math.round(strikeMs * 0.001 * state.sampleRate));
  voice.exciterRemaining = strikeSamples;
  voice.exciterTotal = strikeSamples;
  voice.exciterLp = 0;
  voice.modeRe.fill(0);
  voice.modeIm.fill(0);

  // Subtle stereo placement spread by voice age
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
  const { ratios, decaySec, damping, strikeHardness, inharmonicity } = state.params;
  const modeCount = ratios.length;
  const invModeNorm = 1 / Math.sqrt(modeCount);
  const nyquistLimit = sr * 0.46;
  const exciterAlpha = 0.08 + strikeHardness * 0.85;
  const releaseDecay = Math.exp(-1 / (0.12 * sr));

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

      // Compute strike exciter sample
      let exc = 0;
      if (voice.exciterRemaining > 0) {
        const progress = 1 - voice.exciterRemaining / voice.exciterTotal;
        const env = Math.sin(Math.PI * progress);
        const raw = nextNoise(state) * 0.7 + (progress < 0.15 ? 0.6 : 0);
        voice.exciterLp += exciterAlpha * (raw - voice.exciterLp);
        exc = voice.exciterLp * env * voice.velocity * 0.45;
        voice.exciterRemaining -= 1;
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

        // Higher modes decay faster as `damping` increases
        const modeDecaySec = decaySec / (1 + damping * 2.5 * Math.max(0, r - 1));
        const poleR = Math.exp(-6.907755278982137 / Math.max(8, modeDecaySec * sr));
        const omega = (2 * Math.PI * modeHz) / sr;
        const cosW = Math.cos(omega) * poleR;
        const sinW = Math.sin(omega) * poleR;

        // Mode amplitude tapers with mode index and opens up with strikeHardness
        const modeGain = 1 / (1 + m * (0.42 - strikeHardness * 0.3));
        const prevRe = voice.modeRe[m];
        const prevIm = voice.modeIm[m];
        const nextRe = prevRe * cosW - prevIm * sinW + exc * modeGain;
        const nextIm = prevRe * sinW + prevIm * cosW;
        voice.modeRe[m] = nextRe;
        voice.modeIm[m] = nextIm;

        // Alternate subtle L/R stereo phase dispersion per mode for lush spatial width
        const modeSample = nextRe;
        if ((m & 1) === 0) {
          sumL += modeSample;
          sumR += modeSample * 0.85;
        } else {
          sumL += modeSample * 0.85;
          sumR += modeSample;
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
      (maxEnergy < 1e-6 || (voice.releasing && voice.releaseGain < 1e-4))
    ) {
      voice.active = false;
    }
  }

  // Soft tanh limiter so dense microtonal chords stay clean and bounded
  for (let i = 0; i < frames; i += 1) {
    outL[i] = Math.tanh(outL[i]);
    outR[i] = Math.tanh(outR[i]);
  }
}
