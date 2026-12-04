import { describe, expect, it } from 'vitest';
import {
  createMeterChannelState,
  formatMeterDb,
  METER_PEAK_HOLD_MS,
  resetMeterClip,
  stepMeterChannel,
} from './meterBallistics';

describe('meterBallistics', () => {
  it('decays smoothly and frame-rate-independently across 60 Hz and 120 Hz steps', () => {
    const at60 = createMeterChannelState();
    const at120 = createMeterChannelState();

    // Attack to 80% over ~60ms (4 frames at 60 Hz vs 8 frames at 120 Hz)
    for (let i = 0; i < 4; i += 1) {
      stepMeterChannel(at60, 80, 16.67, -6);
    }
    for (let i = 0; i < 8; i += 1) {
      stepMeterChannel(at120, 80, 8.33, -6);
    }
    expect(at60.level).toBeCloseTo(at120.level, 0);
    expect(at60.level).toBeGreaterThan(78);

    // Silence for ~500ms: smooth linear fall (~21 dB/s) matches across 60 Hz and 120 Hz
    for (let i = 0; i < 30; i += 1) {
      stepMeterChannel(at60, 0, 16.67);
    }
    for (let i = 0; i < 60; i += 1) {
      stepMeterChannel(at120, 0, 8.33);
    }
    expect(at60.level).toBeCloseTo(at120.level, 0);
    expect(at60.level).toBeGreaterThan(55);
    expect(at60.level).toBeLessThan(70);
  });

  it('holds peak for 1100 ms before decaying, tracks RMS/peakHoldDb, and short-circuits idle frames', () => {
    const state = createMeterChannelState();
    expect(stepMeterChannel(state, 0, 16.67)).toBe(false);

    expect(stepMeterChannel(state, 75, 16.67, -8.7)).toBe(true);
    expect(state.peak).toBe(75);
    expect(state.peakHoldDb).toBe(-8.7);
    expect(formatMeterDb(state.peakHoldDb, true)).toBe('-8.7 dB');

    // Hold window: advance 1000ms (in 50ms chunks) -> peak remains pinned at 75
    for (let i = 0; i < 20; i += 1) {
      stepMeterChannel(state, 0, 50);
    }
    expect(state.peak).toBe(75);

    // After 1100ms peak hold expires, peak glides down linearly
    stepMeterChannel(state, 0, 100);
    stepMeterChannel(state, 0, 100);
    expect(state.peak).toBeLessThan(75);
    expect(METER_PEAK_HOLD_MS).toBe(1100);

    // Reset clears sticky peakHoldDb and clip
    expect(resetMeterClip(state)).toBe(true);
    expect(state.peakHoldDb).toBe(Number.NEGATIVE_INFINITY);
    expect(formatMeterDb(state.peakHoldDb)).toBe('-∞');

    // Drain completely to zero -> idle frames return false cleanly
    for (let i = 0; i < 120; i += 1) {
      stepMeterChannel(state, 0, 100);
    }
    expect(state.level).toBe(0);
    expect(state.peak).toBe(0);
    expect(stepMeterChannel(state, 0, 16.67)).toBe(false);
  });
});
