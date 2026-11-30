export type InsertFxTypeId =
  | 'filter'
  | 'eq3'
  | 'chorus'
  | 'phaser'
  | 'tremolo'
  | 'vibrato'
  | 'distortion'
  | 'delay'
  | 'reverb'
  | 'compressor'
  | 'consoleSat'
  | 'stereoAir'
  | 'awDistortion'
  | 'galactic'
  | 'ironOxide5'
  | 'creamCoat'
  | 'combResonator'
  | 'granularCloud';

export type InsertFxCategory = 'filter' | 'dynamics' | 'modulation' | 'time' | 'distortion';

export interface InsertFxParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
  step?: number;
  unit?: string;
  curve?: 'linear' | 'exp';
  format?: (value: number) => string;
}

export interface InsertFxDescriptor {
  id: InsertFxTypeId;
  label: string;
  category: InsertFxCategory;
  backend: 'tone' | 'worklet';
  params: readonly InsertFxParamSpec[];
}

const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
const fmtDb = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
const fmtMs = (v: number) => `${Math.round(v * 1000)} ms`;
const fmtFixed =
  (digits = 2) =>
  (v: number) =>
    v.toFixed(digits);

const REGISTRY = {
  filter: {
    id: 'filter',
    label: 'Filter',
    category: 'filter',
    backend: 'tone',
    params: [
      {
        key: 'cutoffHz',
        label: 'Cutoff',
        min: 20,
        max: 18000,
        default: 2400,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      {
        key: 'q',
        label: 'Resonance',
        min: 0.1,
        max: 18,
        default: 1,
        step: 0.1,
        format: fmtFixed(1),
      },
      {
        key: 'mode',
        label: 'Mode',
        min: 0,
        max: 2,
        default: 0,
        step: 1,
        format: (v) => (v < 0.5 ? 'LP' : v < 1.5 ? 'BP' : 'HP'),
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  eq3: {
    id: 'eq3',
    label: '3-Band EQ',
    category: 'filter',
    backend: 'tone',
    params: [
      {
        key: 'lowDb',
        label: 'Low',
        min: -24,
        max: 12,
        default: 0,
        step: 0.5,
        unit: 'dB',
        format: fmtDb,
      },
      {
        key: 'midDb',
        label: 'Mid',
        min: -24,
        max: 12,
        default: 0,
        step: 0.5,
        unit: 'dB',
        format: fmtDb,
      },
      {
        key: 'highDb',
        label: 'High',
        min: -24,
        max: 12,
        default: 0,
        step: 0.5,
        unit: 'dB',
        format: fmtDb,
      },
      {
        key: 'lowFreqHz',
        label: 'Low Xover',
        min: 40,
        max: 1200,
        default: 320,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      {
        key: 'highFreqHz',
        label: 'High Xover',
        min: 1000,
        max: 12000,
        default: 3200,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
    ],
  },
  chorus: {
    id: 'chorus',
    label: 'Chorus',
    category: 'modulation',
    backend: 'tone',
    params: [
      {
        key: 'rateHz',
        label: 'Rate',
        min: 0.1,
        max: 8,
        default: 1.5,
        step: 0.05,
        unit: 'Hz',
        format: (v) => `${v.toFixed(2)} Hz`,
      },
      { key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.5, step: 0.01, format: fmtPct },
      {
        key: 'delayMs',
        label: 'Delay',
        min: 1,
        max: 20,
        default: 3.5,
        step: 0.1,
        unit: 'ms',
        format: (v) => `${v.toFixed(1)} ms`,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.4, step: 0.01, format: fmtPct },
    ],
  },
  phaser: {
    id: 'phaser',
    label: 'Phaser',
    category: 'modulation',
    backend: 'tone',
    params: [
      {
        key: 'rateHz',
        label: 'Rate',
        min: 0.05,
        max: 8,
        default: 0.5,
        step: 0.05,
        unit: 'Hz',
        format: (v) => `${v.toFixed(2)} Hz`,
      },
      {
        key: 'octaves',
        label: 'Octaves',
        min: 1,
        max: 6,
        default: 3,
        step: 0.1,
        format: fmtFixed(1),
      },
      {
        key: 'baseHz',
        label: 'Base Freq',
        min: 80,
        max: 2000,
        default: 350,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.5, step: 0.01, format: fmtPct },
    ],
  },
  tremolo: {
    id: 'tremolo',
    label: 'Tremolo',
    category: 'modulation',
    backend: 'tone',
    params: [
      {
        key: 'rateHz',
        label: 'Rate',
        min: 0.1,
        max: 20,
        default: 4,
        step: 0.1,
        unit: 'Hz',
        format: (v) => `${v.toFixed(1)} Hz`,
      },
      { key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.6, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  vibrato: {
    id: 'vibrato',
    label: 'Vibrato',
    category: 'modulation',
    backend: 'tone',
    params: [
      {
        key: 'rateHz',
        label: 'Rate',
        min: 0.1,
        max: 16,
        default: 5,
        step: 0.1,
        unit: 'Hz',
        format: (v) => `${v.toFixed(1)} Hz`,
      },
      { key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.15, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  distortion: {
    id: 'distortion',
    label: 'Drive',
    category: 'distortion',
    backend: 'tone',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 1, default: 0.35, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  delay: {
    id: 'delay',
    label: 'Delay',
    category: 'time',
    backend: 'tone',
    params: [
      {
        key: 'delayTimeSec',
        label: 'Time',
        min: 0.01,
        max: 1.5,
        default: 0.25,
        step: 0.01,
        unit: 'ms',
        format: fmtMs,
      },
      {
        key: 'feedback',
        label: 'Feedback',
        min: 0,
        max: 0.92,
        default: 0.35,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.3, step: 0.01, format: fmtPct },
    ],
  },
  reverb: {
    id: 'reverb',
    label: 'Reverb',
    category: 'time',
    backend: 'tone',
    params: [
      {
        key: 'roomSize',
        label: 'Size',
        min: 0.1,
        max: 0.98,
        default: 0.75,
        step: 0.01,
        format: fmtPct,
      },
      {
        key: 'dampeningHz',
        label: 'Damp',
        min: 500,
        max: 12000,
        default: 3500,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.35, step: 0.01, format: fmtPct },
    ],
  },
  compressor: {
    id: 'compressor',
    label: 'Compressor',
    category: 'dynamics',
    backend: 'tone',
    params: [
      {
        key: 'thresholdDb',
        label: 'Threshold',
        min: -60,
        max: 0,
        default: -18,
        step: 0.5,
        unit: 'dB',
        format: fmtDb,
      },
      {
        key: 'ratio',
        label: 'Ratio',
        min: 1,
        max: 20,
        default: 4,
        step: 0.5,
        format: (v) => `${v.toFixed(1)}:1`,
      },
      {
        key: 'attackSec',
        label: 'Attack',
        min: 0.001,
        max: 0.25,
        default: 0.01,
        step: 0.001,
        unit: 'ms',
        format: fmtMs,
      },
      {
        key: 'releaseSec',
        label: 'Release',
        min: 0.01,
        max: 1,
        default: 0.2,
        step: 0.01,
        unit: 'ms',
        format: fmtMs,
      },
    ],
  },
  consoleSat: {
    id: 'consoleSat',
    label: 'AW Density',
    category: 'distortion',
    backend: 'worklet',
    params: [
      { key: 'drive', label: 'Density', min: 0, max: 1, default: 0.45, step: 0.01, format: fmtPct },
      {
        key: 'highpass',
        label: 'Highpass',
        min: 0,
        max: 1,
        default: 0.1,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'output', label: 'Output', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  stereoAir: {
    id: 'stereoAir',
    label: 'AW Air2',
    category: 'filter',
    backend: 'worklet',
    params: [
      { key: 'hiss', label: '22k Hiss', min: 0, max: 1, default: 0.65, step: 0.01, format: fmtPct },
      {
        key: 'glitter',
        label: '15k Glitter',
        min: 0,
        max: 1,
        default: 0.6,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'air', label: '11k Air', min: 0, max: 1, default: 0.6, step: 0.01, format: fmtPct },
      { key: 'silk', label: 'Silk', min: 0, max: 1, default: 0.25, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.75, step: 0.01, format: fmtPct },
    ],
  },
  awDistortion: {
    id: 'awDistortion',
    label: 'AW Distortion',
    category: 'distortion',
    backend: 'worklet',
    params: [
      {
        key: 'input',
        label: 'Input',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        unit: 'dB',
        format: (v) => fmtDb((v - 0.5) * 24),
      },
      {
        key: 'mode',
        label: 'Mode',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.2,
        format: (v) =>
          ['Density', 'Drive', 'Spiral', 'Mojo', 'Dyno'][Math.trunc(v * 4.999)] ?? 'Density',
      },
      {
        key: 'output',
        label: 'Output',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        unit: 'dB',
        format: (v) => fmtDb((v - 0.5) * 24),
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
    ],
  },
  galactic: {
    id: 'galactic',
    label: 'AW Galactic',
    category: 'time',
    backend: 'worklet',
    params: [
      {
        key: 'replace',
        label: 'Replace',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        format: fmtPct,
      },
      {
        key: 'brightness',
        label: 'Bright',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'detune', label: 'Detune', min: 0, max: 1, default: 0.5, step: 0.01, format: fmtPct },
      {
        key: 'bigness',
        label: 'Bigness',
        min: 0,
        max: 1,
        default: 0.75,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.5, step: 0.01, format: fmtPct },
    ],
  },
  ironOxide5: {
    id: 'ironOxide5',
    label: 'AW IronOxide5',
    category: 'distortion',
    backend: 'worklet',
    params: [
      {
        key: 'inputTrim',
        label: 'In Trim',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        unit: 'dB',
        format: (v) => fmtDb(v * 36 - 18),
      },
      {
        key: 'tapeHigh',
        label: 'Tape Hi',
        min: 0,
        max: 1,
        default: 0.562341325190349,
        step: 0.01,
        unit: 'ips',
        format: (v) => `${(v * v * v * v * 148.5 + 1.5).toFixed(1)} ips`,
      },
      {
        key: 'tapeLow',
        label: 'Tape Lo',
        min: 0,
        max: 1,
        default: 0.562341325190349,
        step: 0.01,
        unit: 'ips',
        format: (v) => `${(v * v * v * v * 148.5 + 1.5).toFixed(1)} ips`,
      },
      {
        key: 'flutter',
        label: 'Flutter',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'noise', label: 'Noise', min: 0, max: 1, default: 0.25, step: 0.01, format: fmtPct },
      {
        key: 'outputTrim',
        label: 'Out Trim',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        unit: 'dB',
        format: (v) => fmtDb(v * 36 - 18),
      },
      {
        key: 'mix',
        label: 'Inv/Wet',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
        format: (v) => `${Math.round((v * 2 - 1) * 100)}%`,
      },
    ],
  },
  creamCoat: {
    id: 'creamCoat',
    label: 'AW CreamCoat',
    category: 'time',
    backend: 'worklet',
    params: [
      {
        key: 'select',
        label: 'Room',
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.0625,
        format: (v) => `Room ${Math.trunc(v * 16.999) + 1}`,
      },
      { key: 'regen', label: 'Regen', min: 0, max: 1, default: 0.5, step: 0.01, format: fmtPct },
      { key: 'derez', label: 'DeRez', min: 0, max: 1, default: 1, step: 0.01, format: fmtPct },
      {
        key: 'predelay',
        label: 'Predelay',
        min: 0,
        max: 1,
        default: 0,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'mix', label: 'Wetness', min: 0, max: 1, default: 0.35, step: 0.01, format: fmtPct },
    ],
  },
  combResonator: {
    id: 'combResonator',
    label: 'Tuned Resonator',
    category: 'time',
    backend: 'worklet',
    params: [
      {
        key: 'freqHz',
        label: 'Freq',
        min: 20,
        max: 4000,
        default: 261.63,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      {
        key: 'feedback',
        label: 'Feedback',
        min: -0.98,
        max: 0.98,
        default: 0.72,
        step: 0.01,
        format: fmtPct,
      },
      {
        key: 'dampingHz',
        label: 'Damp',
        min: 200,
        max: 18000,
        default: 4800,
        curve: 'exp',
        unit: 'Hz',
        format: fmtHz,
      },
      { key: 'allpass', label: 'Allpass', min: 0, max: 1, default: 0, step: 0.01, format: fmtPct },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.45, step: 0.01, format: fmtPct },
    ],
  },
  granularCloud: {
    id: 'granularCloud',
    label: 'Granular Cloud',
    category: 'time',
    backend: 'worklet',
    params: [
      {
        key: 'freeze',
        label: 'Freeze',
        min: 0,
        max: 1,
        default: 0,
        step: 1,
        format: (v) => (v >= 0.5 ? 'Frozen' : 'Live'),
      },
      {
        key: 'position',
        label: 'Position',
        min: 0,
        max: 1,
        default: 0.2,
        step: 0.01,
        format: fmtPct,
      },
      {
        key: 'grainSizeMs',
        label: 'Grain',
        min: 20,
        max: 450,
        default: 110,
        step: 5,
        unit: 'ms',
        format: (v) => `${Math.round(v)} ms`,
      },
      {
        key: 'density',
        label: 'Density',
        min: 4,
        max: 48,
        default: 18,
        step: 1,
        format: (v) => `${Math.round(v)}/s`,
      },
      {
        key: 'pitchSemitones',
        label: 'Pitch',
        min: -24,
        max: 24,
        default: 0,
        step: 0.5,
        unit: 'st',
        format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} st`,
      },
      { key: 'spray', label: 'Spray', min: 0, max: 1, default: 0.55, step: 0.01, format: fmtPct },
      {
        key: 'reverse',
        label: 'Reverse',
        min: 0,
        max: 1,
        default: 0.2,
        step: 0.01,
        format: fmtPct,
      },
      { key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.45, step: 0.01, format: fmtPct },
    ],
  },
} satisfies Record<InsertFxTypeId, InsertFxDescriptor>;

export const INSERT_FX_REGISTRY: Record<InsertFxTypeId, InsertFxDescriptor> = REGISTRY;

/** Ids whose registry entry has `backend: 'worklet'`; derived, so the worklet catalog must cover exactly these. */
export type WorkletFxTypeId = {
  [K in InsertFxTypeId]: (typeof REGISTRY)[K]['backend'] extends 'worklet' ? K : never;
}[InsertFxTypeId];

export const INSERT_FX_TYPES = Object.keys(INSERT_FX_REGISTRY) as InsertFxTypeId[];

export function isInsertFxTypeId(value: unknown): value is InsertFxTypeId {
  return typeof value === 'string' && value in INSERT_FX_REGISTRY;
}

export function getInsertFxDescriptor(type: InsertFxTypeId): InsertFxDescriptor {
  return INSERT_FX_REGISTRY[type];
}

export function defaultInsertFxParams(type: InsertFxTypeId): Record<string, number> {
  const params: Record<string, number> = {};
  for (const spec of INSERT_FX_REGISTRY[type].params) {
    params[spec.key] = spec.default;
  }
  return params;
}
