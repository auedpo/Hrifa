import { describe, expect, it, vi } from 'vitest';
import type { WorkletHostDeps, WorkletNodeLike } from '../workletHost';
import { createWorkletSynthVoice, getWorkletSynthSpec } from '../workletSynthVoice';
import {
  createGranularFxState,
  createGranularSynthState,
  granularGlide,
  granularNoteOff,
  granularNoteOn,
  processGranularFxBlock,
  processGranularSynthBlock,
} from './granularDsp';
import {
  createModalBankState,
  modalGlide,
  modalNoteOff,
  modalNoteOn,
  processModalBlock,
} from './modalDsp';
import {
  DEFAULT_WAVEGUIDE_PARAMS,
  createWaveguideBankState,
  processWaveguideBlock,
  waveguideGlide,
  waveguideNoteOff,
  waveguideNoteOn,
} from './waveguideDsp';

function dftMagnitude(samples: ArrayLike<number>, freqHz: number, sr: number): number {
  let re = 0;
  let im = 0;
  const n = samples.length;
  for (let i = 0; i < n; i += 1) {
    const w = (2 * Math.PI * freqHz * i) / sr;
    re += samples[i] * Math.cos(w);
    im -= samples[i] * Math.sin(w);
  }
  return Math.hypot(re, im) / n;
}

describe('modalDsp (JI Modal Resonator Bank)', () => {
  it('excites exact JI partial ratios and stays bounded through live microtonal glide', () => {
    const sr = 48000;
    const state = createModalBankState(sr, {
      ratios: [1, 1.5, 2, 2.5, 3],
      decaySec: 1.5,
      damping: 0.2,
      strikeHardness: 0.7,
      inharmonicity: 0,
    });
    modalNoteOn(state, 'v1', 220, 0.9);

    const frames = 4096;
    const outL = new Float64Array(frames);
    const outR = new Float64Array(frames);
    processModalBlock(state, outL, outR);

    // Fundamental (220 Hz) and 3/2 fifth (330 Hz) should strongly exceed an off-ratio frequency (275 Hz is 5/4, not in ratios)
    const mag220 = dftMagnitude(outL, 220, sr);
    const mag330 = dftMagnitude(outL, 330, sr);
    const mag275 = dftMagnitude(outL, 275, sr);
    expect(mag220).toBeGreaterThan(mag275 * 3);
    expect(mag330).toBeGreaterThan(mag275 * 2);

    // Live glide to 7/4 above 220 Hz (385 Hz)
    modalGlide(state, 'v1', 385, 0.05);
    const glideL = new Float64Array(4096);
    const glideR = new Float64Array(4096);
    processModalBlock(state, glideL, glideR);
    for (let i = 0; i < glideL.length; i += 1) {
      expect(Number.isFinite(glideL[i])).toBe(true);
      expect(Math.abs(glideL[i])).toBeLessThanOrEqual(1.0);
    }

    modalNoteOff(state, 'v1');
    const tailL = new Float64Array(24000);
    const tailR = new Float64Array(24000);
    processModalBlock(state, tailL, tailR);
    expect(Math.abs(tailL[tailL.length - 1])).toBeLessThan(0.05);
  });

  it('sustains smoothly in bow/breath mode with wooden body resonance', () => {
    const sr = 48000;
    const state = createModalBankState(sr, {
      ratios: [1, 2, 3, 4, 5, 6, 7, 8],
      decaySec: 1.6,
      damping: 0.35,
      strikeHardness: 0.5,
      inharmonicity: 0,
      exciter: 'bow',
      noiseTone: 0.55,
      attackSec: 0.05,
      bodyResonance: 0.5,
    });
    modalNoteOn(state, 'b1', 261.63, 0.85);
    const outL = new Float64Array(8192);
    const outR = new Float64Array(8192);
    processModalBlock(state, outL, outR);

    let rms = 0;
    for (let i = 4096; i < 8192; i += 1) {
      rms += outL[i] * outL[i];
      expect(Number.isFinite(outL[i])).toBe(true);
      expect(Math.abs(outL[i])).toBeLessThanOrEqual(1.0);
    }
    expect(Math.sqrt(rms / 4096)).toBeGreaterThan(0.01);
    const magFund = dftMagnitude(outL.subarray(4096), 261.63, sr);
    const magOff = dftMagnitude(outL.subarray(4096), 310, sr);
    expect(magFund).toBeGreaterThan(magOff * 2);
  });
});

describe('waveguideDsp (Continuous Waveguide / Karplus-Strong)', () => {
  it('defaults stiffness to 0 for pure harmonic microtonal pitch', () => {
    expect(DEFAULT_WAVEGUIDE_PARAMS.stiffness).toBe(0);
  });

  it('rings at fundamental in pluck mode and sustains in bow mode with live glide', () => {
    const sr = 48000;
    const pluckState = createWaveguideBankState(sr, {
      pluckPosition: 0.25,
      damping: 0.2,
      brightness: 0.7,
      exciter: 'pluck',
      stiffness: 0.05,
    });
    waveguideNoteOn(pluckState, 'p1', 300, 0.9);
    const pluckL = new Float64Array(8192);
    const pluckR = new Float64Array(8192);
    processWaveguideBlock(pluckState, pluckL, pluckR);

    const mag300 = dftMagnitude(pluckL.subarray(1024), 300, sr);
    const mag370 = dftMagnitude(pluckL.subarray(1024), 370, sr);
    expect(mag300).toBeGreaterThan(mag370 * 3);

    // Bow mode sustains while held and glides smoothly
    const bowState = createWaveguideBankState(sr, {
      pluckPosition: 0.18,
      damping: 0.25,
      brightness: 0.65,
      exciter: 'bow',
      stiffness: 0.1,
    });
    waveguideNoteOn(bowState, 'b1', 261.63, 0.85);
    const bowL = new Float64Array(8192);
    const bowR = new Float64Array(8192);
    processWaveguideBlock(bowState, bowL, bowR);
    let rms = 0;
    for (let i = 4096; i < 8192; i += 1) {
      rms += bowL[i] * bowL[i];
      expect(Number.isFinite(bowL[i])).toBe(true);
      expect(Math.abs(bowL[i])).toBeLessThanOrEqual(1.0);
    }
    expect(Math.sqrt(rms / 4096)).toBeGreaterThan(0.01);

    waveguideGlide(bowState, 'b1', 330, 0.04);
    waveguideNoteOff(bowState, 'b1');
    const relL = new Float64Array(16384);
    const relR = new Float64Array(16384);
    processWaveguideBlock(bowState, relL, relR);
    expect(Math.abs(relL[relL.length - 1])).toBeLessThan(0.1);
  });
});

describe('createWorkletSynthVoice', () => {
  it('registers specs, queues messages before mount, flushes on ready, and handles errors', async () => {
    expect(getWorkletSynthSpec('modal').processorName).toBe('hrifa-modal-synth-processor');
    expect(getWorkletSynthSpec('waveguide').processorName).toBe('hrifa-waveguide-synth-processor');

    const posted: unknown[] = [];
    let createdNode: WorkletNodeLike | null = null;
    const rawCtx = {
      currentTime: 1.0,
      sampleRate: 48000,
      audioWorklet: { addModule: vi.fn(async () => {}) },
    };
    const deps: WorkletHostDeps = {
      createNode: () => {
        createdNode = {
          parameters: new Map(),
          port: {
            postMessage: (m) => posted.push(m),
            onmessage: null,
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
          onprocessorerror: null,
        };
        return createdNode;
      },
    };
    const onError = vi.fn();

    const voice = createWorkletSynthVoice({
      kind: 'modal',
      context: { rawContext: rawCtx },
      destination: {},
      initialParams: { decaySec: 2.0 },
      deps,
      onError,
    });
    voice.noteOn('n1', 440, 0.8);
    voice.glide('n1', 550, 0.05);
    await voice.ready;

    expect(posted).toHaveLength(3); // patch + noteOn + glide
    createdNode!.onprocessorerror?.(new Event('processorerror'));
    expect(onError).toHaveBeenCalledTimes(1);

    voice.dispose();
    expect(createdNode!.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('granularDsp (Granular Cloud Synth + Live Granular Cloud Insert FX)', () => {
  it('synthesizes polyphonic granular clouds from built-in harmonic buffer and glides cleanly', () => {
    expect(getWorkletSynthSpec('granular').processorName).toBe('hrifa-granular-synth-processor');
    const sr = 48000;
    const state = createGranularSynthState(sr);
    granularNoteOn(state, 'g1', 330, 0.85);
    const outL = new Float64Array(8192);
    const outR = new Float64Array(8192);
    processGranularSynthBlock(state, outL, outR);

    let peak = 0;
    for (let i = 0; i < outL.length; i += 1) {
      expect(Number.isFinite(outL[i])).toBe(true);
      expect(Math.abs(outL[i])).toBeLessThanOrEqual(1.0);
      peak = Math.max(peak, Math.abs(outL[i]));
    }
    expect(peak).toBeGreaterThan(0.05);

    granularGlide(state, 'g1', 440, 0.05);
    granularNoteOff(state, 'g1');
    const tailL = new Float64Array(24000);
    const tailR = new Float64Array(24000);
    processGranularSynthBlock(state, tailL, tailR);
    expect(Number.isFinite(tailL[tailL.length - 1])).toBe(true);
  });

  it('granulates and freezes upstream stereo audio in Granular Cloud insert FX mode', () => {
    const sr = 48000;
    const state = createGranularFxState(sr);
    const n = 8192;
    const inL = new Float64Array(n);
    const inR = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      inL[i] = 0.6 * Math.sin((2 * Math.PI * 440 * i) / sr);
      inR[i] = 0.6 * Math.sin((2 * Math.PI * 550 * i) / sr);
    }
    const outL = new Float64Array(n);
    const outR = new Float64Array(n);
    processGranularFxBlock(state, inL, inR, outL, outR, {
      freeze: 0,
      position: 0.05,
      grainSizeMs: 60,
      density: 24,
      pitchSemitones: 12,
      spray: 0.5,
      reverse: 0.25,
      mix: 1.0,
    });

    // Freeze buffer and feed silence — frozen cloud must keep producing audio!
    const silence = new Float64Array(4096);
    const frozenL = new Float64Array(4096);
    const frozenR = new Float64Array(4096);
    processGranularFxBlock(state, silence, silence, frozenL, frozenR, {
      freeze: 1,
      position: 0.02,
      grainSizeMs: 60,
      density: 28,
      pitchSemitones: 7,
      spray: 0.2,
      reverse: 0,
      mix: 1.0,
    });
    let frozenPeak = 0;
    for (let i = 0; i < frozenL.length; i += 1) {
      expect(Number.isFinite(frozenL[i])).toBe(true);
      expect(Math.abs(frozenL[i])).toBeLessThanOrEqual(1.0);
      frozenPeak = Math.max(frozenPeak, Math.abs(frozenL[i]));
    }
    expect(frozenPeak).toBeGreaterThan(0.02);
  });
});
