import type { AudioEngine } from '../audio/types';

/** Fast attack time constant (ms) — kills single-frame phase ripple while staying snappy on transients. */
export const METER_ATTACK_TAU_MS = 10;
/** Smooth IEC/Bitwig linear bar fall rate (%/ms ≈ 21 dB/s over a 66 dB meter span). */
export const METER_FALL_PCT_PER_MS = 0.032;
/** RMS integration time constant (ms) for the Bitwig-style hover readout. */
export const METER_RMS_TAU_MS = 300;
/** Peak-hold duration (ms) before the floating peak marker glides down. */
export const METER_PEAK_HOLD_MS = 1100;
export const METER_PEAK_FALL_PCT_PER_MS = 0.018;
export const METER_EPSILON = 0.05;
export const METER_CLIP_THRESHOLD_DB = 0;

export interface MeterChannelState {
  level: number;
  peak: number;
  peakHoldMs: number;
  clipped: boolean;
  /** Smoothed instantaneous peak level in dBFS (for live detail readout). */
  peakDb: number;
  /** Slower RMS-smoothed level in dBFS (300 ms integration, for hover readout). */
  rmsDb: number;
  /** Sticky maximum dBFS observed since start or last reset (for top rolling peak readout). */
  peakHoldDb: number;
}

export function createMeterChannelState(): MeterChannelState {
  return {
    level: 0,
    peak: 0,
    peakHoldMs: 0,
    clipped: false,
    peakDb: Number.NEGATIVE_INFINITY,
    rmsDb: Number.NEGATIVE_INFINITY,
    peakHoldDb: Number.NEGATIVE_INFINITY,
  };
}

/** Clear sticky clip-hold latch and rolling peak-hold dB on a meter channel; returns true when state changed. */
export function resetMeterClip(state: MeterChannelState): boolean {
  const hadState = state.clipped || Number.isFinite(state.peakHoldDb);
  if (!hadState) {
    return false;
  }
  state.clipped = false;
  state.peakHoldDb = Number.NEGATIVE_INFINITY;
  return true;
}

/** Format a meter dB readout compactly (`-8.7`, `+0.4`, `-∞`). */
export function formatMeterDb(db: number, withUnit = false): string {
  if (!Number.isFinite(db) || db <= -90) {
    return withUnit ? '-∞ dB' : '-∞';
  }
  const rounded = Math.round(db * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}${withUnit ? ' dB' : ''}`;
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
 * Advances one meter channel using frame-rate-independent Bitwig/IEC ballistics: smoothed fast
 * attack, constant-rate linear fall (~21 dB/s), instant peak-hold capture with 1.1 s hold,
 * 300 ms RMS tracking, and sticky clip/peak-hold dB. Returns `true` when visible state changed.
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
  const prevPeakHoldDb = state.peakHoldDb;
  const target = Number.isFinite(targetPct) ? Math.max(0, Math.min(100, targetPct)) : 0;
  const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(100, dtMs)) : 16.67;

  if (
    (rawDb !== undefined && Number.isFinite(rawDb) && rawDb >= METER_CLIP_THRESHOLD_DB) ||
    (rawDb === undefined && target >= 100)
  ) {
    state.clipped = true;
  }

  // Update dB telemetry (live peak, 300 ms RMS, sticky peak-hold dB).
  if (rawDb !== undefined && Number.isFinite(rawDb) && rawDb > -90) {
    const peakAlpha = 1 - Math.exp(-dt / 45);
    const rmsAlpha = 1 - Math.exp(-dt / METER_RMS_TAU_MS);
    state.peakDb =
      !Number.isFinite(state.peakDb) || rawDb >= state.peakDb
        ? rawDb
        : state.peakDb + (rawDb - state.peakDb) * peakAlpha;
    state.rmsDb = !Number.isFinite(state.rmsDb)
      ? rawDb
      : state.rmsDb + (rawDb - state.rmsDb) * rmsAlpha;
    if (!Number.isFinite(state.peakHoldDb) || rawDb > state.peakHoldDb) {
      state.peakHoldDb = rawDb;
    }
  } else {
    const decayDb = dt * 0.024;
    if (Number.isFinite(state.peakDb)) {
      const next = state.peakDb - decayDb;
      state.peakDb = next <= -90 ? Number.NEGATIVE_INFINITY : next;
    }
    if (Number.isFinite(state.rmsDb)) {
      const next = state.rmsDb - decayDb * 0.7;
      state.rmsDb = next <= -90 ? Number.NEGATIVE_INFINITY : next;
    }
  }

  // Main bar: smoothed attack kills single-frame ripple; constant-rate linear fall prevents blur.
  if (target >= state.level) {
    const alpha = 1 - Math.exp(-dt / METER_ATTACK_TAU_MS);
    const risen = state.level + (target - state.level) * alpha;
    state.level = Math.abs(target - risen) < METER_EPSILON ? target : risen;
  } else {
    const decayed = state.level - dt * METER_FALL_PCT_PER_MS;
    state.level = decayed <= target ? target : decayed < METER_EPSILON ? 0 : decayed;
  }

  // Peak-hold marker catches instantaneous true peaks immediately, holds 1.1 s, then glides down.
  const peakCandidate = Math.max(target, state.level);
  if (peakCandidate > METER_EPSILON && peakCandidate >= state.peak) {
    state.peak = peakCandidate;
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
  const holdDbChanged =
    state.peakHoldDb !== prevPeakHoldDb &&
    (Number.isFinite(state.peakHoldDb) || Number.isFinite(prevPeakHoldDb));

  return levelChanged || peakChanged || state.clipped !== prevClipped || holdDbChanged;
}
