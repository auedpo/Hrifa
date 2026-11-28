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
  | 'compressor';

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

export const INSERT_FX_REGISTRY: Record<InsertFxTypeId, InsertFxDescriptor> = {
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
};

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
