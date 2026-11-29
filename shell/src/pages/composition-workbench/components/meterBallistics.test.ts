import { describe, expect, it } from 'vitest';
import { createMeterChannelState, METER_PEAK_HOLD_MS, stepMeterChannel } from './meterBallistics';

describe('meterBallistics', () => {
  it('decays frame-rate-independently across 60 Hz and 120 Hz steps', () => {
    const at60 = createMeterChannelState();
    const at120 = createMeterChannelState();

    // Attack to 80% on initial frame
    expect(stepMeterChannel(at60, 80, 16.67)).toBe(true);
    expect(stepMeterChannel(at120, 80, 8.33)).toBe(true);

    // Silence for ~100ms: 6 frames at 16.67ms vs 12 frames at 8.33ms must match closely
    for (let i = 0; i < 6; i += 1) {
      stepMeterChannel(at60, 0, 16.67);
    }
    for (let i = 0; i < 12; i += 1) {
      stepMeterChannel(at120, 0, 8.33);
    }
    expect(at60.level).toBeCloseTo(at120.level, 1);
    expect(at60.level).toBeGreaterThan(25);
    expect(at60.level).toBeLessThan(40);
  });

  it('holds peak for 650 ms before decaying and short-circuits idle frames', () => {
    const state = createMeterChannelState();
    expect(stepMeterChannel(state, 0, 16.67)).toBe(false);

    expect(stepMeterChannel(state, 75, 16.67)).toBe(true);
    expect(state.peak).toBe(75);

    // Hold window: advance 600ms (in 50ms chunks) -> peak remains pinned at 75
    for (let i = 0; i < 12; i += 1) {
      stepMeterChannel(state, 0, 50);
    }
    expect(state.peak).toBe(75);

    // After peak hold expires, peak falls linearly
    stepMeterChannel(state, 0, 100);
    stepMeterChannel(state, 0, 100);
    expect(state.peak).toBeLessThan(75);
    expect(METER_PEAK_HOLD_MS).toBe(650);

    // Drain completely to zero -> idle frames return false cleanly
    for (let i = 0; i < 100; i += 1) {
      stepMeterChannel(state, 0, 100);
    }
    expect(state.level).toBe(0);
    expect(state.peak).toBe(0);
    expect(stepMeterChannel(state, 0, 16.67)).toBe(false);
  });
});
