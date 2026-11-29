import type { AudioEngine } from '../audio/types';

export const METER_FALL_TAU_MS = 110;
export const METER_PEAK_HOLD_MS = 650;
export const METER_PEAK_FALL_PCT_PER_MS = 0.015;
export const METER_EPSILON = 0.05;
export const METER_CLIP_THRESHOLD_DB = 0;

export interface MeterChannelState {
  level: number;
  peak: number;
  peakHoldMs: number;
  clipped: boolean;
}

export function createMeterChannelState(): MeterChannelState {
  return {
    level: 0,
    peak: 0,
    peakHoldMs: 0,
    clipped: false,
  };
}

/** Clear sticky clip-hold latch on a meter channel; returns true when state changed. */
export function resetMeterClip(state: MeterChannelState): boolean {
  if (!state.clipped) {
    return false;
  }
  state.clipped = false;
  return true;
}

/**
 * Reads independent stereo `[leftDb, rightDb]` from the audio engine, falling back to scalar
 * meters when a minimal test mock only stubs `getChannelMeterDb` / `getMasterMeterDb`.
 */
export function readStereoMeterDb(
  engine: Pick<
    AudioEngine,
    'getChannelMeterDb' | 'getChannelMeterStereoDb' | 'getMasterMeterDb' | 'getMasterMeterStereoDb'
  >,
  id: string,
  audible: boolean
): [number, number] {
  if (!audible) {
    return [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  }
  if (id === 'master') {
    if (typeof engine.getMasterMeterStereoDb === 'function') {
      return engine.getMasterMeterStereoDb();
    }
    const mono = engine.getMasterMeterDb?.() ?? Number.NEGATIVE_INFINITY;
    return [mono, mono];
  }
  if (typeof engine.getChannelMeterStereoDb === 'function') {
    return engine.getChannelMeterStereoDb(id);
  }
  const mono = engine.getChannelMeterDb?.(id) ?? Number.NEGATIVE_INFINITY;
  return [mono, mono];
}

/**
 * Advances one meter channel using frame-rate-independent exponential decay, timed peak hold,
 * and sticky clip-hold detection. Returns `true` when visible state changed.
 */
export function stepMeterChannel(
  state: MeterChannelState,
  targetPct: number,
  dtMs: number,
  rawDb?: number
): boolean {
  const prevLevel = state.level;
  const prevPeak = state.peak;
  const prevClipped = state.clipped;
  const target = Number.isFinite(targetPct) ? Math.max(0, Math.min(100, targetPct)) : 0;
  const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(100, dtMs)) : 16.67;

  if (
    (rawDb !== undefined && Number.isFinite(rawDb) && rawDb >= METER_CLIP_THRESHOLD_DB) ||
    (rawDb === undefined && target >= 100)
  ) {
    state.clipped = true;
  }

  if (target >= state.level) {
    state.level = target;
  } else {
    const decayed = state.level * Math.exp(-dt / METER_FALL_TAU_MS);
    state.level = decayed < METER_EPSILON ? 0 : decayed;
  }

  if (state.level > METER_EPSILON && state.level >= state.peak) {
    state.peak = state.level;
    state.peakHoldMs = METER_PEAK_HOLD_MS;
  } else if (state.peak > 0) {
    if (state.peakHoldMs > 0) {
      state.peakHoldMs = Math.max(0, state.peakHoldMs - dt);
    } else {
      const nextPeak = state.peak - dt * METER_PEAK_FALL_PCT_PER_MS;
      state.peak = nextPeak < METER_EPSILON ? 0 : nextPeak;
    }
  }

  const levelChanged =
    Math.abs(state.level - prevLevel) >= METER_EPSILON || (prevLevel !== 0 && state.level === 0);
  const peakChanged =
    Math.abs(state.peak - prevPeak) >= METER_EPSILON || (prevPeak !== 0 && state.peak === 0);

  return levelChanged || peakChanged || state.clipped !== prevClipped;
}
