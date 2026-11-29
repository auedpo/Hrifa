import {
  INSERT_FX_REGISTRY,
  defaultInsertFxParams,
  isInsertFxTypeId,
  type InsertFxTypeId,
} from './insertFxRegistry';
import type { InstrumentId } from './instrumentIds';

export const GAIN_DB_MIN = -60;
export const GAIN_DB_MAX = 6;
export const PAN_MIN = -1;
export const PAN_MAX = 1;

export interface AdsrEnvelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export type OscillatorWave = 'sine' | 'triangle' | 'sawtooth' | 'square';

export type SynthPatch =
  | { kind: 'preset'; instrumentId: InstrumentId }
  | {
      kind: 'subtractive';
      oscillator: OscillatorWave;
      detuneCents: number;
      subLevel: number;
      filterCutoffHz: number;
      filterQ: number;
      filterType: 'lowpass' | 'bandpass' | 'highpass';
      envelope: AdsrEnvelope;
    }
  | {
      kind: 'fm';
      harmonicity: number;
      modulationIndex: number;
      carrierType: OscillatorWave;
      modulatorType: OscillatorWave;
      envelope: AdsrEnvelope;
    }
  | {
      kind: 'am';
      harmonicity: number;
      carrierType: OscillatorWave;
      modulatorType: OscillatorWave;
      envelope: AdsrEnvelope;
    }
  | {
      kind: 'pluck';
      attackNoise: number;
      dampeningHz: number;
      resonance: number;
    }
  | {
      kind: 'additive';
      partials: number[];
      envelope: AdsrEnvelope;
    }
  | {
      kind: 'sampler';
      sampleUrls: Record<string, string>;
      baseUrl?: string;
      envelope?: Partial<AdsrEnvelope>;
    }
  | {
      kind: 'modal';
      ratios: number[];
      decaySec: number;
      damping: number;
      strikeHardness: number;
      inharmonicity: number;
      exciter?: 'mallet' | 'bow' | 'both';
      noiseTone?: number;
      attackSec?: number;
      bodyResonance?: number;
    }
  | {
      kind: 'waveguide';
      pluckPosition: number;
      damping: number;
      brightness: number;
      exciter: 'pluck' | 'bow';
      stiffness: number;
    }
  | {
      kind: 'granular';
      sampleId?: string;
      position: number;
      grainSizeMs: number;
      density: number;
      scatter: number;
      spray: number;
      reverse: number;
    }
  | {
      kind: 'csound';
      presetId: string;
      orc?: string;
      k1: number;
      k2: number;
      k3: number;
      k4: number;
    };

/**
 * Backend-agnostic insert slot persisted on TrackData and CollectionData.
 * Stores no Tone.js class names or Tone-specific shapes; parameters are flat numeric values
 * keyed by `InsertFxParamSpec.key`.
 */
export interface InsertFxSlot {
  id: string;
  type: InsertFxTypeId;
  enabled: boolean;
  params: Record<string, number>;
  mix?: number;
}

export interface SendConfig {
  id: string;
  targetBusId: string;
  /** Gain in dB (`-60..+6`), or `null` for `-∞` (JSON-safe). */
  gainDb: number | null;
  preFader?: boolean;
}

/** Converts dB (`-60..+6`, or `null` for `-∞`) to linear gain (`0..~1.99526`). */
export function dbToLinearGain(gainDb: number | null): number {
  if (gainDb === null || !Number.isFinite(gainDb) || gainDb <= GAIN_DB_MIN) {
    return 0;
  }
  const clamped = Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, gainDb));
  return 10 ** (clamped / 20);
}

export const MAX_LINEAR_GAIN = dbToLinearGain(GAIN_DB_MAX);

/** Converts linear gain (`0..MAX_LINEAR_GAIN`) to dB (`-60..+6`, or `null` for `-∞`). */
export function linearGainToDb(linear: number): number | null {
  if (!Number.isFinite(linear) || linear <= 0) {
    return null;
  }
  const db = 20 * Math.log10(linear);
  if (db <= GAIN_DB_MIN) {
    return null;
  }
  return Math.min(GAIN_DB_MAX, db);
}

/** Formats dB (`null` -> `"-∞ dB"`, `0` -> `"0.00 dB"`, `>0` -> `"+X.XX dB"`, `<0` -> `"-X.XX dB"`). */
export function formatGainDb(gainDb: number | null): string {
  if (gainDb === null || !Number.isFinite(gainDb) || gainDb <= GAIN_DB_MIN) {
    return '-∞ dB';
  }
  const clamped = Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, gainDb));
  if (Math.abs(clamped) < 0.005) {
    return '0.00 dB';
  }
  return `${clamped > 0 ? '+' : ''}${clamped.toFixed(2)} dB`;
}

export function createInsertFxSlot(id: string, type: InsertFxTypeId): InsertFxSlot {
  return {
    id,
    type,
    enabled: true,
    params: defaultInsertFxParams(type),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const OSCILLATORS: readonly OscillatorWave[] = ['sine', 'triangle', 'sawtooth', 'square'];

function isAdsr(value: unknown): value is AdsrEnvelope {
  return (
    isRecord(value) &&
    typeof value.attack === 'number' &&
    Number.isFinite(value.attack) &&
    value.attack >= 0 &&
    typeof value.decay === 'number' &&
    Number.isFinite(value.decay) &&
    value.decay >= 0 &&
    typeof value.sustain === 'number' &&
    Number.isFinite(value.sustain) &&
    value.sustain >= 0 &&
    value.sustain <= 1 &&
    typeof value.release === 'number' &&
    Number.isFinite(value.release) &&
    value.release >= 0
  );
}

export function validateGainDb(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'Gain must be a finite dB number or -∞.';
  }
  if (value < GAIN_DB_MIN || value > GAIN_DB_MAX) {
    return `Gain must stay between ${GAIN_DB_MIN} dB and +${GAIN_DB_MAX} dB.`;
  }
  return null;
}

export function validatePan(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < PAN_MIN || value > PAN_MAX) {
    return 'Pan must be between -1 and 1.';
  }
  return null;
}

export function validateSynthPatch(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return 'A synth patch must specify a valid kind.';
  }
  switch (value.kind) {
    case 'preset':
      return typeof value.instrumentId === 'string' && value.instrumentId.length > 0
        ? null
        : 'A preset patch requires an instrument id.';
    case 'subtractive':
      return OSCILLATORS.includes(value.oscillator as OscillatorWave) &&
        typeof value.detuneCents === 'number' &&
        Number.isFinite(value.detuneCents) &&
        typeof value.subLevel === 'number' &&
        Number.isFinite(value.subLevel) &&
        typeof value.filterCutoffHz === 'number' &&
        Number.isFinite(value.filterCutoffHz) &&
        value.filterCutoffHz > 0 &&
        typeof value.filterQ === 'number' &&
        Number.isFinite(value.filterQ) &&
        ['lowpass', 'bandpass', 'highpass'].includes(String(value.filterType)) &&
        isAdsr(value.envelope)
        ? null
        : 'Invalid subtractive synth patch.';
    case 'fm':
    case 'am':
      return typeof value.harmonicity === 'number' &&
        Number.isFinite(value.harmonicity) &&
        value.harmonicity > 0 &&
        OSCILLATORS.includes(value.carrierType as OscillatorWave) &&
        OSCILLATORS.includes(value.modulatorType as OscillatorWave) &&
        isAdsr(value.envelope) &&
        (value.kind === 'am' ||
          (typeof value.modulationIndex === 'number' && Number.isFinite(value.modulationIndex)))
        ? null
        : `Invalid ${value.kind.toUpperCase()} synth patch.`;
    case 'pluck':
      return typeof value.attackNoise === 'number' &&
        Number.isFinite(value.attackNoise) &&
        typeof value.dampeningHz === 'number' &&
        Number.isFinite(value.dampeningHz) &&
        typeof value.resonance === 'number' &&
        Number.isFinite(value.resonance)
        ? null
        : 'Invalid pluck synth patch.';
    case 'additive':
      return Array.isArray(value.partials) &&
        value.partials.length > 0 &&
        value.partials.every((p) => typeof p === 'number' && Number.isFinite(p)) &&
        isAdsr(value.envelope)
        ? null
        : 'Invalid additive synth patch.';
    case 'sampler':
      return isRecord(value.sampleUrls) &&
        Object.values(value.sampleUrls).every((url) => typeof url === 'string')
        ? null
        : 'Invalid sampler patch.';
    case 'modal':
      return Array.isArray(value.ratios) &&
        value.ratios.length > 0 &&
        value.ratios.length <= 24 &&
        value.ratios.every((r) => typeof r === 'number' && Number.isFinite(r) && r > 0) &&
        typeof value.decaySec === 'number' &&
        Number.isFinite(value.decaySec) &&
        value.decaySec > 0 &&
        typeof value.damping === 'number' &&
        Number.isFinite(value.damping) &&
        typeof value.strikeHardness === 'number' &&
        Number.isFinite(value.strikeHardness) &&
        typeof value.inharmonicity === 'number' &&
        Number.isFinite(value.inharmonicity) &&
        (value.exciter === undefined ||
          value.exciter === 'mallet' ||
          value.exciter === 'bow' ||
          value.exciter === 'both') &&
        (value.noiseTone === undefined ||
          (typeof value.noiseTone === 'number' && Number.isFinite(value.noiseTone))) &&
        (value.attackSec === undefined ||
          (typeof value.attackSec === 'number' && Number.isFinite(value.attackSec))) &&
        (value.bodyResonance === undefined ||
          (typeof value.bodyResonance === 'number' && Number.isFinite(value.bodyResonance)))
        ? null
        : 'Invalid modal synth patch.';
    case 'waveguide':
      return typeof value.pluckPosition === 'number' &&
        Number.isFinite(value.pluckPosition) &&
        typeof value.damping === 'number' &&
        Number.isFinite(value.damping) &&
        typeof value.brightness === 'number' &&
        Number.isFinite(value.brightness) &&
        (value.exciter === 'pluck' || value.exciter === 'bow') &&
        typeof value.stiffness === 'number' &&
        Number.isFinite(value.stiffness)
        ? null
        : 'Invalid waveguide synth patch.';
    case 'granular':
      return (value.sampleId === undefined || typeof value.sampleId === 'string') &&
        typeof value.position === 'number' &&
        Number.isFinite(value.position) &&
        typeof value.grainSizeMs === 'number' &&
        Number.isFinite(value.grainSizeMs) &&
        typeof value.density === 'number' &&
        Number.isFinite(value.density) &&
        typeof value.scatter === 'number' &&
        Number.isFinite(value.scatter) &&
        typeof value.spray === 'number' &&
        Number.isFinite(value.spray) &&
        typeof value.reverse === 'number' &&
        Number.isFinite(value.reverse)
        ? null
        : 'Invalid granular synth patch.';
    case 'csound':
      return typeof value.presetId === 'string' &&
        value.presetId.length > 0 &&
        (value.orc === undefined || typeof value.orc === 'string') &&
        typeof value.k1 === 'number' &&
        Number.isFinite(value.k1) &&
        typeof value.k2 === 'number' &&
        Number.isFinite(value.k2) &&
        typeof value.k3 === 'number' &&
        Number.isFinite(value.k3) &&
        typeof value.k4 === 'number' &&
        Number.isFinite(value.k4)
        ? null
        : 'Invalid csound synth patch.';
    default:
      return 'Unknown synth patch kind.';
  }
}

export function validateInsertFxList(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    return 'Insert FX must be a list.';
  }
  const ids = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') {
      return 'Each insert FX slot requires an id.';
    }
    if (ids.has(item.id)) {
      return 'Insert FX slot ids must be unique.';
    }
    ids.add(item.id);
    if (
      !isInsertFxTypeId(item.type) ||
      typeof item.enabled !== 'boolean' ||
      !isRecord(item.params)
    ) {
      return 'Invalid insert FX slot.';
    }
    if (
      item.mix !== undefined &&
      (typeof item.mix !== 'number' || !Number.isFinite(item.mix) || item.mix < 0 || item.mix > 1)
    ) {
      return 'Insert FX mix must be between 0 and 1.';
    }
    for (const paramVal of Object.values(item.params)) {
      if (typeof paramVal !== 'number' || !Number.isFinite(paramVal)) {
        return `Insert FX ${INSERT_FX_REGISTRY[item.type].label} parameters must be finite numbers.`;
      }
    }
  }
  return null;
}

export function validateSendList(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    return 'Sends must be a list.';
  }
  const ids = new Set<string>();
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id === '' ||
      typeof item.targetBusId !== 'string' ||
      item.targetBusId === ''
    ) {
      return 'Each send requires an id and target bus.';
    }
    if (ids.has(item.id)) {
      return 'Send ids must be unique.';
    }
    ids.add(item.id);
    const gainError = validateGainDb(item.gainDb);
    if (gainError) {
      return gainError;
    }
    if (item.preFader !== undefined && typeof item.preFader !== 'boolean') {
      return 'Send preFader must be boolean.';
    }
  }
  return null;
}

export function validateReturnBusList(
  value: unknown,
  isValidColor?: (color: unknown) => boolean
): string | null {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    return 'Return buses must be a list.';
  }
  const ids = new Set<string>();
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id === '' ||
      typeof item.name !== 'string' ||
      item.name.trim() === ''
    ) {
      return 'Each return bus requires an id and name.';
    }
    if (ids.has(item.id)) {
      return 'Return bus ids must be unique.';
    }
    ids.add(item.id);
    if (
      item.color !== undefined &&
      item.color !== null &&
      isValidColor &&
      !isValidColor(item.color)
    ) {
      return 'Return bus color must be a theme hue or neutral.';
    }
    const gainErr = validateGainDb(item.gainDb);
    if (gainErr) {
      return gainErr;
    }
    const panErr = validatePan(item.pan);
    if (panErr) {
      return panErr;
    }
    if (item.mute !== undefined && typeof item.mute !== 'boolean') {
      return 'Return bus mute must be boolean.';
    }
    if (item.solo !== undefined && typeof item.solo !== 'boolean') {
      return 'Return bus solo must be boolean.';
    }
    const insertsErr = validateInsertFxList(item.inserts);
    if (insertsErr) {
      return insertsErr;
    }
    if (
      item.reverbPreset !== undefined &&
      item.reverbPreset !== 'dry' &&
      item.reverbPreset !== 'room' &&
      item.reverbPreset !== 'hall'
    ) {
      return 'Invalid return reverb preset.';
    }
  }
  return null;
}
