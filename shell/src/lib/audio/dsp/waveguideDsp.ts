/**
 * Clean-room polyphonic Continuous Waveguide / Karplus-Strong DSP kernel (`W-117`).
 *
 * Each voice owns a fractional-delay waveguide string with:
 * - smooth per-sample pitch glide (`waveguideGlide`) for microtonal slides & bends,
 * - pluck-position comb excitation (`pluck`) or continuous friction exciter (`bow`),
 * - one-pole lowpass loop damping,
 * - 1st-order allpass stiffness/dispersion filter,
 * - DC blocker and soft tanh limiter.
 */

export const WAVEGUIDE_MAX_VOICES = 8;
const MAX_DELAY_SAMPLES = 4096;

export interface WaveguidePatchParams {
  /** Pluck or bow position along string (`0.02..0.5`). */
  pluckPosition: number;
  /** Loop lowpass damping (`0..1`, higher = faster decay / darker). */
  damping: number;
  /** Exciter / pickup brightness (`0..1`). */
  brightness: number;
  /** Exciter mode: plucked burst or continuous bow. */
  exciter: 'pluck' | 'bow';
  /** Allpass stiffness/dispersion (`0..1`). */
  stiffness: number;
}

export const DEFAULT_WAVEGUIDE_PARAMS: WaveguidePatchParams = {
  pluckPosition: 0.22,
  damping: 0.35,
  brightness: 0.65,
  exciter: 'pluck',
  stiffness: 0.15,
};

interface WaveguideVoice {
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
  exciterRemaining: number;
  exciterTotal: number;
  exciterLp: number;
  exciterBuf: Float64Array;
  exciterIdx: number;
  delayBuf: Float64Array;
  writeIdx: number;
  lpState: number;
  apStateX: number;
  apStateY: number;
  dcX: number;
  dcY: number;
  panL: number;
  panR: number;
}

export interface WaveguideBankState {
  sampleRate: number;
  voices: WaveguideVoice[];
  params: WaveguidePatchParams;
  rng: number;
  ageCounter: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return min;
  }
  return v < min ? min : v > max ? max : v;
}

export function sanitizeWaveguideParams(p: Partial<WaveguidePatchParams>): WaveguidePatchParams {
  return {
    pluckPosition: clamp(p.pluckPosition ?? DEFAULT_WAVEGUIDE_PARAMS.pluckPosition, 0.02, 0.5),
    damping: clamp(p.damping ?? DEFAULT_WAVEGUIDE_PARAMS.damping, 0, 1),
    brightness: clamp(p.brightness ?? DEFAULT_WAVEGUIDE_PARAMS.brightness, 0, 1),
    exciter: p.exciter === 'bow' ? 'bow' : 'pluck',
    stiffness: clamp(p.stiffness ?? DEFAULT_WAVEGUIDE_PARAMS.stiffness, 0, 1),
  };
}

function createEmptyVoice(): WaveguideVoice {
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
    exciterRemaining: 0,
    exciterTotal: 1,
    exciterLp: 0,
    exciterBuf: new Float64Array(MAX_DELAY_SAMPLES),
    exciterIdx: 0,
    delayBuf: new Float64Array(MAX_DELAY_SAMPLES),
    writeIdx: 0,
    lpState: 0,
    apStateX: 0,
    apStateY: 0,
    dcX: 0,
    dcY: 0,
    panL: 0.7071,
    panR: 0.7071,
  };
}

export function createWaveguideBankState(
  sampleRate = 48000,
  params: WaveguidePatchParams = DEFAULT_WAVEGUIDE_PARAMS
): WaveguideBankState {
  const voices: WaveguideVoice[] = [];
  for (let i = 0; i < WAVEGUIDE_MAX_VOICES; i += 1) {
    voices.push(createEmptyVoice());
  }
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 48000,
    voices,
    params: sanitizeWaveguideParams(params),
    rng: 0x9e3779b9,
    ageCounter: 0,
  };
}

export function updateWaveguideParams(
  state: WaveguideBankState,
  params: Partial<WaveguidePatchParams>
): void {
  state.params = sanitizeWaveguideParams({ ...state.params, ...params });
}

function nextNoise(state: WaveguideBankState): number {
  let x = state.rng >>> 0;
  x ^= (x << 13) >>> 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  state.rng = x >>> 0;
  return (state.rng / 0xffffffff) * 2 - 1;
}

function allocateVoice(state: WaveguideBankState, id: string): WaveguideVoice {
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

export function waveguideNoteOn(
  state: WaveguideBankState,
  id: string,
  freqHz: number,
  velocity = 0.8
): void {
  const minHz = Math.max(20, state.sampleRate / (MAX_DELAY_SAMPLES - 8));
  const hz = clamp(freqHz, minHz, state.sampleRate * 0.4);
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

  const periodSamples = Math.max(8, Math.round(state.sampleRate / hz));
  voice.exciterRemaining = state.params.exciter === 'pluck' ? periodSamples : 0;
  voice.exciterTotal = periodSamples;
  voice.exciterLp = 0;
  voice.exciterBuf.fill(0);
  voice.exciterIdx = 0;
  voice.delayBuf.fill(0);
  voice.writeIdx = 0;
  voice.lpState = 0;
  voice.apStateX = 0;
  voice.apStateY = 0;
  voice.dcX = 0;
  voice.dcY = 0;

  const pan = ((state.ageCounter % 5) - 2) * 0.1;
  const angle = (pan + 1) * 0.25 * Math.PI;
  voice.panL = Math.cos(angle);
  voice.panR = Math.sin(angle);
}

export function waveguideNoteOff(state: WaveguideBankState, id: string): void {
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.releasing = true;
    }
  }
}

export function waveguideGlide(
  state: WaveguideBankState,
  id: string,
  targetHz: number,
  glideSeconds: number
): void {
  const minHz = Math.max(20, state.sampleRate / (MAX_DELAY_SAMPLES - 8));
  const hz = clamp(targetHz, minHz, state.sampleRate * 0.4);
  const samples = Math.max(1, Math.round(clamp(glideSeconds, 0.001, 10) * state.sampleRate));
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.targetHz = hz;
      v.glideSamplesRemaining = samples;
      v.glideCoeff = (hz / Math.max(minHz, v.freqHz)) ** (1 / samples);
    }
  }
}

export function waveguideStopAll(state: WaveguideBankState): void {
  for (const v of state.voices) {
    v.releasing = true;
  }
}

export function processWaveguideBlock(
  state: WaveguideBankState,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number }
): void {
  const frames = Math.min(outL.length, outR.length);
  for (let i = 0; i < frames; i += 1) {
    outL[i] = 0;
    outR[i] = 0;
  }

  const sr = state.sampleRate;
  const { pluckPosition, damping, brightness, exciter, stiffness } = state.params;
  const mask = MAX_DELAY_SAMPLES - 1;
  const exciterAlpha = 0.08 + brightness * 0.88;
  // Loop lowpass coefficient: lower damping => brighter, longer sustain
  const lpAlpha = 0.92 - damping * 0.72;
  const loopGainBase = exciter === 'bow' ? 0.992 - damping * 0.025 : 0.9985 - damping * 0.022;
  const releaseDecay = Math.exp(-1 / (0.14 * sr));
  const bowAttack = 1 - Math.exp(-1 / (0.045 * sr));
  const bowRelease = 1 - Math.exp(-1 / (0.08 * sr));
  const apCoeff = stiffness * 0.65;
  const dcR = 0.995;

  for (const voice of state.voices) {
    if (!voice.active) {
      continue;
    }

    let maxAbs = 0;
    const { delayBuf, exciterBuf } = voice;

    for (let i = 0; i < frames; i += 1) {
      if (voice.glideSamplesRemaining > 0) {
        voice.freqHz *= voice.glideCoeff;
        voice.glideSamplesRemaining -= 1;
        if (voice.glideSamplesRemaining === 0) {
          voice.freqHz = voice.targetHz;
        }
      }

      // Compute exact fractional delay compensating for loop lowpass phase delay (~0.5 samples).
      // Bow mode uses half-period delay with phase-inverting bridge reflection so Helmholtz stick-slip
      // oscillates cleanly without DC lockup at the exact fundamental frequency.
      const periodDiv = exciter === 'bow' ? 2 : 1;
      const delaySamples = clamp(sr / (voice.freqHz * periodDiv) - 0.5, 2, MAX_DELAY_SAMPLES - 4);
      const delayInt = Math.floor(delaySamples);
      const frac = delaySamples - delayInt;

      const readIdx0 = (voice.writeIdx - delayInt) & mask;
      const readIdx1 = (readIdx0 - 1) & mask;
      const delayed = delayBuf[readIdx0] * (1 - frac) + delayBuf[readIdx1] * frac;

      // Exciter
      let exc = 0;
      if (exciter === 'pluck') {
        if (voice.exciterRemaining > 0) {
          const raw = nextNoise(state);
          voice.exciterLp += exciterAlpha * (raw - voice.exciterLp);
          exciterBuf[voice.exciterIdx] = voice.exciterLp;
          const combOffset = Math.max(1, Math.round(pluckPosition * delaySamples));
          const combSample = exciterBuf[(voice.exciterIdx - combOffset) & mask];
          voice.exciterIdx = (voice.exciterIdx + 1) & mask;
          const env = voice.exciterRemaining / voice.exciterTotal;
          exc = (voice.exciterLp - combSample * 0.85) * env * voice.velocity * 0.85;
          voice.exciterRemaining -= 1;
        }
      } else {
        // Continuous Helmholtz stick-slip bow friction model
        const targetBow = voice.releasing ? 0 : voice.velocity;
        const rate = voice.releasing ? bowRelease : bowAttack;
        voice.bowEnv += rate * (targetBow - voice.bowEnv);
        if (voice.bowEnv > 1e-4) {
          const bowVel = voice.bowEnv * (0.4 + brightness * 0.45);
          const diff = bowVel - delayed;
          const friction = diff * Math.exp(-2.5 * Math.abs(diff));
          exc = (friction * 0.65 + nextNoise(state) * 0.02 * voice.bowEnv) * (0.7 + pluckPosition);
        }
      }

      // Loop lowpass filter
      voice.lpState += lpAlpha * (delayed - voice.lpState);

      // 1st-order allpass dispersion (stiffness)
      const apIn = voice.lpState;
      const apOut = apCoeff * (apIn - voice.apStateY) + voice.apStateX;
      voice.apStateX = apIn;
      voice.apStateY = apOut;

      const loopGain = voice.releasing ? loopGainBase * 0.985 : loopGainBase;
      const reflected = exciter === 'bow' ? -apOut * loopGain : apOut * loopGain;
      const nextSample = Math.tanh((reflected + exc) * 1.1) / 1.1;

      delayBuf[voice.writeIdx] = nextSample;
      voice.writeIdx = (voice.writeIdx + 1) & mask;

      // DC blocker on output
      const dcOut = nextSample - voice.dcX + dcR * voice.dcY;
      voice.dcX = nextSample;
      voice.dcY = dcOut;

      if (voice.releasing) {
        voice.releaseGain *= releaseDecay;
      }

      const outSample = dcOut * voice.releaseGain;
      const absOut = Math.abs(outSample);
      if (absOut > maxAbs) {
        maxAbs = absOut;
      }

      outL[i] += outSample * voice.panL;
      outR[i] += outSample * voice.panR;
    }

    if (
      voice.exciterRemaining === 0 &&
      voice.bowEnv < 1e-4 &&
      (maxAbs < 1e-5 || (voice.releasing && voice.releaseGain < 1e-4))
    ) {
      voice.active = false;
    }
  }

  for (let i = 0; i < frames; i += 1) {
    outL[i] = Math.tanh(outL[i]);
    outR[i] = Math.tanh(outR[i]);
  }
}
