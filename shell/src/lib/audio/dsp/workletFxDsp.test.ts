import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createAir2State, processAir2Block } from './air2Dsp';
import { applyAirwindowsFloat32Dither, frexpfExponent, nextFpd } from './airwindowsDither';
import { createCombResonatorState, processCombResonatorBlock } from './combResonatorDsp';
import { createCreamCoatState, processCreamCoatBlock } from './creamCoatDsp';
import { createDensityState, processDensityBlock } from './densityDsp';
import { createAwDistortionState, processAwDistortionBlock } from './distortionDsp';
import { createGalacticState, processGalacticBlock } from './galacticDsp';
import { createIronOxide5State, processIronOxide5Block } from './ironOxide5Dsp';

interface GoldenCase {
  plugin: string;
  tag: string;
  signal: 'impulse' | 'sweep' | 'noise';
  sampleRate: number;
  params: number[];
  outL: number[];
  outR: number[];
}

interface GoldenFile {
  seedL: number;
  seedR: number;
  frames: number;
  cases: GoldenCase[];
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const GOLDEN_PATH = join(THIS_DIR, '__fixtures__', 'airwindows_golden.json');

function makeSignal(
  kind: 'impulse' | 'sweep' | 'noise',
  sr: number,
  frames: number
): { inL: Float64Array; inR: Float64Array } {
  const inL = new Float64Array(frames);
  const inR = new Float64Array(frames);
  if (kind === 'impulse') {
    inL[0] = 0.85;
    inR[0] = -0.65;
  } else if (kind === 'sweep') {
    let phaseL = 0;
    let phaseR = 0.3;
    for (let i = 0; i < frames; i += 1) {
      const t = i / frames;
      const f = 120 * 100 ** t;
      phaseL += (2 * Math.PI * f) / sr;
      phaseR += (2 * Math.PI * (f * 1.01)) / sr;
      inL[i] = 0.7 * Math.sin(phaseL);
      inR[i] = 0.7 * Math.sin(phaseR);
    }
  } else {
    let s = 0xcafebabe >>> 0;
    const next = () => {
      s = nextFpd(s);
      return (s / 0xffffffff) * 1.6 - 0.8;
    };
    for (let i = 0; i < frames; i += 1) {
      inL[i] = next();
      inR[i] = next();
    }
  }
  return { inL, inR };
}

function maxAbsError(actual: ArrayLike<number>, expected: readonly number[]): number {
  let maxErr = 0;
  for (let i = 0; i < expected.length; i += 1) {
    const err = Math.abs(actual[i] - expected[i]);
    if (err > maxErr) {
      maxErr = err;
    }
  }
  return maxErr;
}

describe('Airwindows dither helpers', () => {
  it('keeps xorshift32 strictly unsigned and matches IEEE-754 frexpf exponents', () => {
    let fpd = 0x12345678;
    for (let i = 0; i < 64; i += 1) {
      fpd = nextFpd(fpd);
      expect(fpd).toBeGreaterThanOrEqual(0);
      expect(fpd).toBeLessThanOrEqual(0xffffffff);
    }
    expect(frexpfExponent(0)).toBe(0);
    expect(frexpfExponent(1.0)).toBe(1);
    expect(frexpfExponent(0.5)).toBe(0);
    expect(frexpfExponent(-0.25)).toBe(-1);
    expect(frexpfExponent(2.0)).toBe(2);
    expect(Number.isFinite(applyAirwindowsFloat32Dither(0.25, fpd))).toBe(true);
  });
});

describe('MIT Airwindows C++ golden-file parity (< 1e-9)', () => {
  const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as GoldenFile;

  it('matches Airwindows Density processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'density');
    expect(cases.length).toBeGreaterThanOrEqual(12);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createDensityState(c.sampleRate, golden.seedL, golden.seedR);
      processDensityBlock(state, inL, inR, outL, outR, {
        drive: c.params[0],
        highpass: c.params[1],
        output: c.params[2],
        mix: c.params[3],
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });

  it('matches Airwindows Air2 processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'air2');
    expect(cases.length).toBeGreaterThanOrEqual(12);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createAir2State(c.sampleRate, golden.seedL, golden.seedR);
      processAir2Block(state, inL, inR, outL, outR, {
        hiss: Math.fround(c.params[0]),
        glitter: Math.fround(c.params[1]),
        air: Math.fround(c.params[2]),
        silk: Math.fround(c.params[3]),
        mix: Math.fround(c.params[4]),
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });

  it('matches Airwindows Distortion processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'distortion');
    expect(cases.length).toBeGreaterThanOrEqual(12);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createAwDistortionState(c.sampleRate, golden.seedL, golden.seedR);
      processAwDistortionBlock(state, inL, inR, outL, outR, {
        input: Math.fround(c.params[0]),
        mode: Math.fround(c.params[1]),
        output: Math.fround(c.params[2]),
        mix: Math.fround(c.params[3]),
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });

  it('matches Airwindows Galactic processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'galactic');
    expect(cases.length).toBeGreaterThanOrEqual(6);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createGalacticState(c.sampleRate, golden.seedL, golden.seedR);
      processGalacticBlock(state, inL, inR, outL, outR, {
        replace: Math.fround(c.params[0]),
        brightness: Math.fround(c.params[1]),
        detune: Math.fround(c.params[2]),
        bigness: Math.fround(c.params[3]),
        mix: Math.fround(c.params[4]),
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });

  it('matches Airwindows IronOxide5 processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'ironoxide5');
    expect(cases.length).toBeGreaterThanOrEqual(6);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createIronOxide5State(c.sampleRate, golden.seedL, golden.seedR);
      processIronOxide5Block(state, inL, inR, outL, outR, {
        inputTrim: Math.fround(c.params[0]),
        tapeHigh: Math.fround(c.params[1]),
        tapeLow: Math.fround(c.params[2]),
        flutter: Math.fround(c.params[3]),
        noise: Math.fround(c.params[4]),
        outputTrim: Math.fround(c.params[5]),
        mix: Math.fround(c.params[6]),
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });

  it('matches Airwindows CreamCoat processDoubleReplacing at 44.1kHz and 48kHz within 1e-9', () => {
    const cases = golden.cases.filter((c) => c.plugin === 'creamcoat');
    expect(cases.length).toBeGreaterThanOrEqual(6);
    for (const c of cases) {
      const { inL, inR } = makeSignal(c.signal, c.sampleRate, golden.frames);
      const outL = new Float64Array(golden.frames);
      const outR = new Float64Array(golden.frames);
      const state = createCreamCoatState(c.sampleRate, golden.seedL, golden.seedR);
      processCreamCoatBlock(state, inL, inR, outL, outR, {
        select: Math.fround(c.params[0]),
        regen: Math.fround(c.params[1]),
        derez: Math.fround(c.params[2]),
        predelay: Math.fround(c.params[3]),
        mix: Math.fround(c.params[4]),
      });
      expect(maxAbsError(outL, c.outL)).toBeLessThan(1e-9);
      expect(maxAbsError(outR, c.outR)).toBeLessThan(1e-9);
    }
  });
});

describe('combResonatorDsp (original microtonal resonator)', () => {
  it('resonates at exact tuned frequency and stays finite/bounded under extreme feedback', () => {
    const sr = 48000;
    const freqHz = 440;
    const period = sr / freqHz;
    const frames = 2048;
    const inL = new Float64Array(frames);
    const inR = new Float64Array(frames);
    inL[0] = 1;
    inR[0] = 1;
    const outL = new Float64Array(frames);
    const outR = new Float64Array(frames);
    const state = createCombResonatorState(sr);
    processCombResonatorBlock(state, inL, inR, outL, outR, {
      freqHz,
      feedback: 0.95,
      dampingHz: 12000,
      allpass: 0,
      mix: 1,
    });
    // Peak should reappear near `period` samples (~109 samples for 440 Hz @ 48 kHz).
    const aroundPeriod = Math.max(
      Math.abs(outL[Math.floor(period)]),
      Math.abs(outL[Math.ceil(period)])
    );
    expect(aroundPeriod).toBeGreaterThan(0.5);
    for (let i = 0; i < frames; i += 1) {
      expect(Number.isFinite(outL[i])).toBe(true);
      expect(Math.abs(outL[i])).toBeLessThanOrEqual(2.0);
    }
  });
});
