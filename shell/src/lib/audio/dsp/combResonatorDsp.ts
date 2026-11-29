/**
 * Original allocation-free fractional-delay Comb / Allpass Resonator DSP kernel (`W-116`).
 * Tuned to exact `Float64` Hz for microtonal sympathetic resonance with one-pole loop damping
 * and soft saturation limiting in the feedback path.
 */

const MAX_DELAY_SAMPLES = 16384; // Supports down to ~6 Hz @ 96 kHz (power of 2 for bitmasking)
const DELAY_MASK = MAX_DELAY_SAMPLES - 1;

export interface CombResonatorState {
  sampleRate: number;
  bufL: Float64Array;
  bufR: Float64Array;
  writeIdx: number;
  lpL: number;
  lpR: number;
}

export interface CombResonatorParams {
  /** Fundamental resonant frequency in Hz (`20..4000`). */
  freqHz: number;
  /** Feedback coefficient (`-0.98..+0.98`). Negative values emphasize odd harmonics. */
  feedback: number;
  /** One-pole lowpass damping cutoff inside the feedback loop (`200..18000` Hz). */
  dampingHz: number;
  /** Allpass feedforward blend (`0` = pure comb, `1` = allpass diffuser). */
  allpass: number;
  /** Dry/wet mix (`0..1`). */
  mix: number;
}

export function createCombResonatorState(sampleRate = 44100): CombResonatorState {
  return {
    sampleRate: sampleRate > 0 ? sampleRate : 44100,
    bufL: new Float64Array(MAX_DELAY_SAMPLES),
    bufR: new Float64Array(MAX_DELAY_SAMPLES),
    writeIdx: 0,
    lpL: 0,
    lpR: 0,
  };
}

function readFractional(buf: Float64Array, writeIdx: number, delaySamples: number): number {
  const readPos = writeIdx - delaySamples;
  const idx0 = Math.floor(readPos);
  const frac = readPos - idx0;
  const s0 = buf[idx0 & DELAY_MASK];
  const s1 = buf[(idx0 + 1) & DELAY_MASK];
  return s0 + (s1 - s0) * frac;
}

/** Processes a stereo block through the tuned comb/allpass resonator with zero heap allocations. */
export function processCombResonatorBlock(
  state: CombResonatorState,
  inL: ArrayLike<number>,
  inR: ArrayLike<number>,
  outL: { [index: number]: number; length: number },
  outR: { [index: number]: number; length: number },
  params: CombResonatorParams
): void {
  const frames = Math.min(inL.length, inR.length, outL.length, outR.length);
  const freqHz = Math.max(20, Math.min(4000, Number.isFinite(params.freqHz) ? params.freqHz : 220));
  const feedback = Math.max(
    -0.98,
    Math.min(0.98, Number.isFinite(params.feedback) ? params.feedback : 0.72)
  );
  const dampingHz = Math.max(
    200,
    Math.min(18000, Number.isFinite(params.dampingHz) ? params.dampingHz : 4800)
  );
  const allpass = Math.max(0, Math.min(1, Number.isFinite(params.allpass) ? params.allpass : 0));
  const mix = Math.max(0, Math.min(1, Number.isFinite(params.mix) ? params.mix : 0.45));
  const dry = 1.0 - mix;

  const delaySamples = Math.max(2, Math.min(MAX_DELAY_SAMPLES - 4, state.sampleRate / freqHz));
  const alpha = 1.0 - Math.exp((-2.0 * Math.PI * dampingHz) / state.sampleRate);

  const { bufL, bufR } = state;
  let { writeIdx, lpL, lpR } = state;

  for (let i = 0; i < frames; i += 1) {
    const xL = Number.isFinite(inL[i]) ? inL[i] : 0;
    const xR = Number.isFinite(inR[i]) ? inR[i] : 0;

    const delL = readFractional(bufL, writeIdx, delaySamples);
    const delR = readFractional(bufR, writeIdx, delaySamples);

    lpL += (delL - lpL) * alpha;
    lpR += (delR - lpR) * alpha;

    // Soft-limit feedback write so high-resonance bursts stay bounded.
    const fbL = Math.tanh(xL + lpL * feedback);
    const fbR = Math.tanh(xR + lpR * feedback);

    bufL[writeIdx & DELAY_MASK] = fbL;
    bufR[writeIdx & DELAY_MASK] = fbR;
    writeIdx = (writeIdx + 1) & DELAY_MASK;

    // Allpass blend subtracts scaled input from delayed output (`y = del - g*x`).
    const wetL = delL - allpass * feedback * xL;
    const wetR = delR - allpass * feedback * xR;

    outL[i] = xL * dry + wetL * mix;
    outR[i] = xR * dry + wetR * mix;
  }

  state.writeIdx = writeIdx;
  state.lpL = lpL;
  state.lpR = lpR;
}
