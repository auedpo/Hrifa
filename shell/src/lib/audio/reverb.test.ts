import { describe, expect, it } from 'vitest';
import { BUILT_IN, makeImpulse, mixGains, resampleLinear, sanitizeReverb } from './reverb';

describe('shared lib/audio/reverb', () => {
  it('generates deterministic stereo impulses matching built-in decay durations', () => {
    const roomA = makeImpulse('room', 1000);
    const roomB = makeImpulse('room', 1000);
    expect(roomA).toHaveLength(2);
    expect(roomA[0]).toHaveLength(Math.round(BUILT_IN.room.seconds * 1000));
    expect(roomA[0]).toEqual(roomB[0]);
    expect(roomA[0]).not.toEqual(roomA[1]);
  });

  it('computes equal-power dry/wet gains and resamples linearly', () => {
    const mid = mixGains(0.5);
    expect(mid.dry ** 2 + mid.wet ** 2).toBeCloseTo(1, 6);
    expect(sanitizeReverb({ preset: 'hall', mix: 2 })).toEqual({ preset: 'hall', mix: 1 });
    expect(resampleLinear(new Float32Array([0, 1]), 1000, 2000)).toHaveLength(4);
  });
});
