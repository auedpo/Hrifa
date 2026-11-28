/**
 * Shared pure reverb data & deterministic impulse generator (promoted from harmonic-field-lab/audio/reverb.ts).
 * No Web Audio, no React, no storage.
 */

export type ReverbPreset = 'dry' | 'room' | 'hall' | 'custom';
export const REVERB_PRESETS: readonly ReverbPreset[] = ['dry', 'room', 'hall', 'custom'];

export interface ReverbSettings {
  preset: ReverbPreset;
  mix: number;
}

export const defaultReverb = (): ReverbSettings => ({ preset: 'dry', mix: 0 });
export const DEFAULT_WET_MIX = 0.3;

export function sanitizeReverb(raw: unknown): ReverbSettings {
  const d = defaultReverb();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return d;
  }
  const o = raw as Record<string, unknown>;
  return {
    preset: REVERB_PRESETS.includes(o.preset as ReverbPreset)
      ? (o.preset as ReverbPreset)
      : d.preset,
    mix:
      typeof o.mix === 'number' && Number.isFinite(o.mix) ? Math.min(1, Math.max(0, o.mix)) : d.mix,
  };
}

export function mixGains(mix: number): { dry: number; wet: number } {
  const m = Number.isFinite(mix) ? Math.min(1, Math.max(0, mix)) : 0;
  return { dry: Math.cos((m * Math.PI) / 2), wet: Math.sin((m * Math.PI) / 2) };
}

export type BuiltInPreset = 'room' | 'hall';

export const BUILT_IN: Record<BuiltInPreset, { seconds: number; bright: number; seed: number }> = {
  room: { seconds: 0.9, bright: 0.55, seed: 0x9e3779b1 },
  hall: { seconds: 2.8, bright: 0.38, seed: 0x85ebca6b },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IMPULSE_ONSET = 0.002;

export function makeImpulse(preset: BuiltInPreset, sampleRate: number): Float32Array[] {
  const { seconds, bright, seed } = BUILT_IN[preset];
  const n = Math.max(1, Math.round(seconds * sampleRate));
  const onset = Math.max(1, Math.round(IMPULSE_ONSET * sampleRate));
  const out: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const rand = mulberry32(seed + c * 0x1234567);
    const ch = new Float32Array(n);
    let y = 0;
    for (let i = 0; i < n; i++) {
      y += (rand() * 2 - 1 - y) * bright;
      const decay = Math.exp((-6.907755 * i) / n);
      ch[i] = y * decay * Math.min(1, (i + 1) / onset);
    }
    out.push(ch);
  }
  return out;
}

export interface ImpulseData {
  name: string;
  sampleRate: number;
  channels: Float32Array[];
}

export const IMPULSE_MAX_SECONDS = 12;
export const IMPULSE_MAX_BYTES = 8 * 1024 * 1024;
export const IMPULSE_NAME_MAX = 80;

export function resampleLinear(data: Float32Array, from: number, to: number): Float32Array {
  if (from === to || data.length === 0 || !(from > 0) || !(to > 0)) {
    return data;
  }
  const n = Math.max(1, Math.round((data.length * to) / from));
  const out = new Float32Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const i0 = Math.min(data.length - 1, Math.floor(x));
    const i1 = Math.min(data.length - 1, i0 + 1);
    const f = x - i0;
    out[i] = data[i0] * (1 - f) + data[i1] * f;
  }
  return out;
}
