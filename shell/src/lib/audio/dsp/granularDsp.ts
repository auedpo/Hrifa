/**
 * Shared real-time Granular Cloud DSP kernel (`W-118`).
 *
 * Powers BOTH:
 * 1. Polyphonic Granular Synthesizer (`GranularSynthState`, reading a transferred audio buffer or
 *    built-in deterministic harmonic-pad buffer at exact microtonal `freqHz` pitch ratios), and
 * 2. Live Granular Cloud Insert FX (`GranularFxState`, continuously recording incoming stereo
 *    audio into a 4-second ring buffer with freeze, lookback position, pitch shift, and spray).
 */

export const GRANULAR_MAX_VOICES = 6;
export const GRANULAR_MAX_GRAINS = 32;
export const GRANULAR_ROOT_HZ = 261.6255653005986; // C4

export interface GranularSynthParams {
  /** Normalized buffer read center (`0..1`). */
  position: number;
  /** Grain duration in milliseconds (`15..450`). */
  grainSizeMs: number;
  /** Grain trigger rate per voice in grains/sec (`2..40`). */
  density: number;
  /** Position scatter around `position` (`0..1`). */
  scatter: number;
  /** Stereo pan spread (`0..1`). */
  spray: number;
  /** Probability that a spawned grain plays in reverse (`0..1`). */
  reverse: number;
}

export const DEFAULT_GRANULAR_SYNTH_PARAMS: GranularSynthParams = {
  position: 0.35,
  grainSizeMs: 95,
  density: 16,
  scatter: 0.18,
  spray: 0.6,
  reverse: 0.15,
};

export interface GranularFxParams {
  /** Freeze ring-buffer recording (`>= 0.5` freezes capture). */
  freeze: number;
  /** Lookback position into the 4 s capture ring buffer (`0..1`). */
  position: number;
  /** Grain duration in milliseconds (`20..450`). */
  grainSizeMs: number;
  /** Grain spawn rate in grains/sec (`4..48`). */
  density: number;
  /** Grain pitch shift in semitones (`-24..+24`). */
  pitchSemitones: number;
  /** Stereo pan & timing jitter spray (`0..1`). */
  spray: number;
  /** Reverse grain probability (`0..1`). */
  reverse: number;
  /** Dry/wet mix (`0..1`). */
  mix: number;
}

export const DEFAULT_GRANULAR_FX_PARAMS: GranularFxParams = {
  freeze: 0,
  position: 0.2,
  grainSizeMs: 110,
  density: 18,
  pitchSemitones: 0,
  spray: 0.55,
  reverse: 0.2,
  mix: 0.45,
};

interface ActiveGrain {
  active: boolean;
  readPos: number;
  rate: number;
  lengthSamples: number;
  ageSamples: number;
  gainL: number;
  gainR: number;
  voiceIndex: number;
}

interface GranularVoice {
  active: boolean;
  id: string;
  age: number;
  freqHz: number;
  targetHz: number;
  glideSamplesRemaining: number;
  glideCoeff: number;
  velocity: number;
  releasing: boolean;
  envGain: number;
  spawnAccum: number;
}

export interface GranularSynthState {
  sampleRate: number;
  sourceL: Float32Array;
  sourceR: Float32Array;
  sourceSampleRate: number;
  voices: GranularVoice[];
  grains: ActiveGrain[];
  params: GranularSynthParams;
  rng: number;
  ageCounter: number;
}

export interface GranularFxState {
  sampleRate: number;
  ringL: Float32Array;
  ringR: Float32Array;
  ringLen: number;
  writeIdx: number;
  grains: ActiveGrain[];
  spawnAccum: number;
  rng: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return min;
  }
  return v < min ? min : v > max ? max : v;
}

function nextRand(box: { rng: number }): number {
  let x = box.rng >>> 0;
  x ^= (x << 13) >>> 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  box.rng = x >>> 0;
  return box.rng / 0xffffffff;
}

/**
 * Generates a deterministic 2-second stereo harmonic-shimmer buffer tuned to `GRANULAR_ROOT_HZ` (C4)
 * so the granular synth sounds lush immediately even before the user loads a custom audio file.
 */
export function createDefaultGranularBuffer(sampleRate = 48000): {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
} {
  const sr = sampleRate > 0 ? sampleRate : 48000;
  const len = Math.max(4096, Math.round(sr * 2));
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const partials: readonly [number, number, number][] = [
    [1, 0.42, 0.0],
    [1.5, 0.24, 0.4],
    [2, 0.22, 1.1],
    [2.5, 0.14, 1.9],
    [3, 0.12, 2.5],
    [4, 0.08, 0.7],
    [5, 0.05, 1.4],
  ];
  for (let i = 0; i < len; i += 1) {
    const t = i / sr;
    // Slow spectral evolution across the 2 s buffer so scanning `position` changes timbre
    const morph = 0.5 + 0.5 * Math.sin(Math.PI * (t / 2));
    let l = 0;
    let r = 0;
    for (let p = 0; p < partials.length; p += 1) {
      const [ratio, amp, phase] = partials[p];
      const weight = p <= 1 ? 1 : 0.4 + 0.6 * morph;
      const wL = 2 * Math.PI * GRANULAR_ROOT_HZ * ratio * t + phase;
      const wR = 2 * Math.PI * GRANULAR_ROOT_HZ * ratio * 1.0012 * t + phase + 0.35;
      l += Math.sin(wL) * amp * weight;
      r += Math.sin(wR) * amp * weight;
    }
    left[i] = Math.tanh(l * 0.85);
    right[i] = Math.tanh(r * 0.85);
  }
  return { left, right, sampleRate: sr };
}

function createEmptyGrains(): ActiveGrain[] {
  const grains: ActiveGrain[] = [];
  for (let i = 0; i < GRANULAR_MAX_GRAINS; i += 1) {
    grains.push({
      active: false,
      readPos: 0,
      rate: 1,
      lengthSamples: 1024,
      ageSamples: 0,
      gainL: 0,
      gainR: 0,
      voiceIndex: -1,
    });
  }
  return grains;
}

export function sanitizeGranularSynthParams(p: Partial<GranularSynthParams>): GranularSynthParams {
  return {
    position: clamp(p.position ?? DEFAULT_GRANULAR_SYNTH_PARAMS.position, 0, 1),
    grainSizeMs: clamp(p.grainSizeMs ?? DEFAULT_GRANULAR_SYNTH_PARAMS.grainSizeMs, 15, 450),
    density: clamp(p.density ?? DEFAULT_GRANULAR_SYNTH_PARAMS.density, 2, 40),
    scatter: clamp(p.scatter ?? DEFAULT_GRANULAR_SYNTH_PARAMS.scatter, 0, 1),
    spray: clamp(p.spray ?? DEFAULT_GRANULAR_SYNTH_PARAMS.spray, 0, 1),
    reverse: clamp(p.reverse ?? DEFAULT_GRANULAR_SYNTH_PARAMS.reverse, 0, 1),
  };
}

export function createGranularSynthState(
  sampleRate = 48000,
  params: GranularSynthParams = DEFAULT_GRANULAR_SYNTH_PARAMS
): GranularSynthState {
  const sr = sampleRate > 0 ? sampleRate : 48000;
  const fallback = createDefaultGranularBuffer(sr);
  const voices: GranularVoice[] = [];
  for (let i = 0; i < GRANULAR_MAX_VOICES; i += 1) {
    voices.push({
      active: false,
      id: '',
      age: 0,
      freqHz: GRANULAR_ROOT_HZ,
      targetHz: GRANULAR_ROOT_HZ,
      glideSamplesRemaining: 0,
      glideCoeff: 1,
      velocity: 0,
      releasing: false,
      envGain: 0,
      spawnAccum: 0,
    });
  }
  return {
    sampleRate: sr,
    sourceL: fallback.left,
    sourceR: fallback.right,
    sourceSampleRate: fallback.sampleRate,
    voices,
    grains: createEmptyGrains(),
    params: sanitizeGranularSynthParams(params),
    rng: 0x31415927,
    ageCounter: 0,
  };
}

export function setGranularSynthBuffer(
  state: GranularSynthState,
  left: Float32Array,
  right?: Float32Array,
  sourceSampleRate = state.sampleRate
): void {
  if (left.length < 64) {
    return;
  }
  state.sourceL = left;
  state.sourceR = right && right.length === left.length ? right : left;
  state.sourceSampleRate = sourceSampleRate > 0 ? sourceSampleRate : state.sampleRate;
}

export function updateGranularSynthParams(
  state: GranularSynthState,
  params: Partial<GranularSynthParams>
): void {
  state.params = sanitizeGranularSynthParams({ ...state.params, ...params });
}

export function granularNoteOn(
  state: GranularSynthState,
  id: string,
  freqHz: number,
  velocity = 0.8
): void {
  const hz = clamp(freqHz, 20, state.sampleRate * 0.4);
  const vel = clamp(velocity, 0.01, 1);

  let voice = state.voices.find((v) => v.active && v.id === id);
  if (!voice) {
    voice = state.voices.find((v) => !v.active);
  }
  if (!voice) {
    voice = state.voices.reduce((best, cur) => (cur.age < best.age ? cur : best), state.voices[0]);
  }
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
  voice.envGain = Math.max(voice.envGain, 0.001);
  // Trigger first grain immediately on noteOn
  voice.spawnAccum = 1;
}

export function granularNoteOff(state: GranularSynthState, id: string): void {
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.releasing = true;
    }
  }
}

export function granularGlide(
  state: GranularSynthState,
  id: string,
  targetHz: number,
  glideSeconds: number
): void {
  const hz = clamp(targetHz, 20, state.sampleRate * 0.4);
  const samples = Math.max(1, Math.round(clamp(glideSeconds, 0.001, 10) * state.sampleRate));
  for (const v of state.voices) {
    if (v.active && v.id === id) {
      v.targetHz = hz;
      v.glideSamplesRemaining = samples;
      v.glideCoeff = (hz / Math.max(20, v.freqHz)) ** (1 / samples);
    }
  }
}

export function granularStopAll(state: GranularSynthState): void {
  for (const v of state.voices) {
    v.releasing = true;
  }
}

function findFreeGrain(grains: ActiveGrain[]): ActiveGrain {
  let oldest = grains[0];
  for (const g of grains) {
    if (!g.active) {
      return g;
    }
    if (g.ageSamples > oldest.ageSamples) {
      oldest = g;
    }
  }
  return oldest;
}

function readWrappedLinear(buf: Float32Array, pos: number): number {
  const len = buf.length;
  let p = pos % len;
  if (p < 0) {
    p += len;
  }
  const idx0 = Math.floor(p);
  const idx1 = idx0 + 1 < len ? idx0 + 1 : 0;
  const frac = p - idx0;
  return buf[idx0] * (1 - frac) + buf[idx1] * frac;
}

export function processGranularSynthBlock(
  state: GranularSynthState,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number }
): void {
  const frames = Math.min(outL.length, outR.length);
  for (let i = 0; i < frames; i += 1) {
    outL[i] = 0;
    outR[i] = 0;
  }

  const sr = state.sampleRate;
  const { position, grainSizeMs, density, scatter, spray, reverse } = state.params;
  const srcLen = state.sourceL.length;
  const srRatio = state.sourceSampleRate / sr;
  const grainSamples = Math.max(64, Math.round(grainSizeMs * 0.001 * sr));
  const spawnPerSample = density / sr;
  const attackRate = 1 - Math.exp(-1 / (0.03 * sr));
  const releaseRate = Math.exp(-1 / (0.28 * sr));

  for (let i = 0; i < frames; i += 1) {
    // Advance voices and spawn grains
    for (let vi = 0; vi < state.voices.length; vi += 1) {
      const v = state.voices[vi];
      if (!v.active) {
        continue;
      }
      if (v.glideSamplesRemaining > 0) {
        v.freqHz *= v.glideCoeff;
        v.glideSamplesRemaining -= 1;
        if (v.glideSamplesRemaining === 0) {
          v.freqHz = v.targetHz;
        }
      }
      if (v.releasing) {
        v.envGain *= releaseRate;
        if (v.envGain < 1e-4) {
          v.active = false;
          continue;
        }
      } else {
        v.envGain += attackRate * (1 - v.envGain);
      }

      v.spawnAccum += spawnPerSample;
      if (v.spawnAccum >= 1) {
        v.spawnAccum -= 1;
        const g = findFreeGrain(state.grains);
        const jitter = (nextRand(state) * 2 - 1) * scatter * 0.45;
        const normPos = clamp(position + jitter, 0, 0.999);
        const dir = nextRand(state) < reverse ? -1 : 1;
        const rate = (v.freqHz / GRANULAR_ROOT_HZ) * srRatio * dir;
        const pan = (nextRand(state) * 2 - 1) * spray;
        const angle = (pan + 1) * 0.25 * Math.PI;
        const amp = (v.velocity * 0.48) / Math.sqrt(Math.max(1, density * grainSizeMs * 0.001));

        g.active = true;
        g.readPos = normPos * srcLen;
        g.rate = rate;
        g.lengthSamples = grainSamples;
        g.ageSamples = 0;
        g.gainL = Math.cos(angle) * amp;
        g.gainR = Math.sin(angle) * amp;
        g.voiceIndex = vi;
      }
    }

    // Sum active grains with Hann window
    let sumL = 0;
    let sumR = 0;
    for (const g of state.grains) {
      if (!g.active) {
        continue;
      }
      const voice = g.voiceIndex >= 0 ? state.voices[g.voiceIndex] : undefined;
      const env = voice && voice.active ? voice.envGain : 0;
      if (env <= 1e-4) {
        g.active = false;
        continue;
      }
      const phase = g.ageSamples / g.lengthSamples;
      const win = 0.5 * (1 - Math.cos(2 * Math.PI * phase));
      const sL = readWrappedLinear(state.sourceL, g.readPos);
      const sR = readWrappedLinear(state.sourceR, g.readPos);
      sumL += sL * win * g.gainL * env;
      sumR += sR * win * g.gainR * env;

      g.readPos += g.rate;
      g.ageSamples += 1;
      if (g.ageSamples >= g.lengthSamples) {
        g.active = false;
      }
    }

    outL[i] = Math.tanh(sumL);
    outR[i] = Math.tanh(sumR);
  }
}

export function createGranularFxState(sampleRate = 48000): GranularFxState {
  const sr = sampleRate > 0 ? sampleRate : 48000;
  const ringLen = Math.max(4096, Math.round(sr * 4)); // 4-second stereo capture buffer
  return {
    sampleRate: sr,
    ringL: new Float32Array(ringLen),
    ringR: new Float32Array(ringLen),
    ringLen,
    writeIdx: 0,
    grains: createEmptyGrains(),
    spawnAccum: 1,
    rng: 0x517cc1b7,
  };
}

export function processGranularFxBlock(
  state: GranularFxState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: GranularFxParams
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  const sr = state.sampleRate;
  const frozen = params.freeze >= 0.5;
  const position = clamp(params.position, 0, 1);
  const grainSizeMs = clamp(params.grainSizeMs, 20, 450);
  const density = clamp(params.density, 4, 48);
  const pitchRatio = 2 ** (clamp(params.pitchSemitones, -24, 24) / 12);
  const spray = clamp(params.spray, 0, 1);
  const reverse = clamp(params.reverse, 0, 1);
  const mix = clamp(params.mix, 0, 1);

  const grainSamples = Math.max(64, Math.round(grainSizeMs * 0.001 * sr));
  const spawnPerSample = density / sr;
  const ringLen = state.ringLen;
  const overlapNorm = 1 / Math.sqrt(Math.max(1, density * grainSizeMs * 0.001));

  for (let i = 0; i < frames; i += 1) {
    const dryL = inL[i];
    const dryR = inR[i];

    if (!frozen) {
      state.ringL[state.writeIdx] = dryL;
      state.ringR[state.writeIdx] = dryR;
      state.writeIdx = state.writeIdx + 1 < ringLen ? state.writeIdx + 1 : 0;
    }

    state.spawnAccum += spawnPerSample;
    if (state.spawnAccum >= 1) {
      state.spawnAccum -= 1;
      const g = findFreeGrain(state.grains);
      const dir = nextRand(state) < reverse ? -1 : 1;
      const rate = pitchRatio * dir;
      // Look back from writeIdx by `position` (0..3.6s) plus spray jitter
      const maxLookback = ringLen * 0.9;
      const baseLookback = Math.max(grainSamples * 1.2, position * maxLookback);
      const jitterSamples = nextRand(state) * spray * 0.18 * sr;
      let startPos = state.writeIdx - baseLookback - jitterSamples;
      if (startPos < 0) {
        startPos += ringLen;
      }
      const pan = (nextRand(state) * 2 - 1) * spray;
      const angle = (pan + 1) * 0.25 * Math.PI;
      const amp = 0.85 * overlapNorm;

      g.active = true;
      g.readPos = startPos;
      g.rate = rate;
      g.lengthSamples = grainSamples;
      g.ageSamples = 0;
      g.gainL = Math.cos(angle) * amp;
      g.gainR = Math.sin(angle) * amp;
      g.voiceIndex = -1;
    }

    let wetL = 0;
    let wetR = 0;
    for (const g of state.grains) {
      if (!g.active) {
        continue;
      }
      const phase = g.ageSamples / g.lengthSamples;
      const win = 0.5 * (1 - Math.cos(2 * Math.PI * phase));
      const sL = readWrappedLinear(state.ringL, g.readPos);
      const sR = readWrappedLinear(state.ringR, g.readPos);
      wetL += sL * win * g.gainL;
      wetR += sR * win * g.gainR;

      g.readPos += g.rate;
      g.ageSamples += 1;
      if (g.ageSamples >= g.lengthSamples) {
        g.active = false;
      }
    }

    wetL = Math.tanh(wetL);
    wetR = Math.tanh(wetR);
    outL[i] = dryL * (1 - mix) + wetL * mix;
    outR[i] = dryR * (1 - mix) + wetR * mix;
  }
}
