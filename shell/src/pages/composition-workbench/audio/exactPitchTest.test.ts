import { describe, expect, it } from 'vitest';
import { eventFrequencyHz } from './eventFrequency';
import { exactPitchTestPlan } from './exactPitchTest';

function gap(kind: Parameters<typeof exactPitchTestPlan>[0]) {
  const [a, b] = exactPitchTestPlan(kind).events;
  return { a: eventFrequencyHz(a), b: eventFrequencyHz(b) };
}

describe('exactPitchTestPlan', () => {
  it('81/80 pair beats about 3.27 times per second', () => {
    const plan = exactPitchTestPlan('comma-81-80');
    expect(plan.timebase.kind).toBe('seconds');
    expect(plan.id).toBe('dev:exact-pitch-test:comma-81-80');
    expect(plan.sourceId).toBe('dev:exact-pitch-test');
    expect(plan.durationSeconds).toBe(8);
    expect(plan.events).toHaveLength(2);
    expect(plan.events.every((e) => e.durationSeconds === 8 && e.atSeconds === 0)).toBe(true);
    const { a, b } = gap('comma-81-80');
    expect(Math.abs(b - a - 3.27)).toBeLessThan(0.01);
  });

  it('10001/10000 pair beats about 0.105 times per second', () => {
    const plan = exactPitchTestPlan('slow-10001');
    expect(plan.durationSeconds).toBe(24);
    expect(plan.events).toHaveLength(2);
    expect(plan.events.every((e) => e.durationSeconds === 24)).toBe(true);
    const { a, b } = gap('slow-10001');
    expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
    expect(Math.abs(b - a - 0.1047)).toBeLessThan(0.001);
  });

  it('control uses cents pitch and has no gap', () => {
    const plan = exactPitchTestPlan('control-rounded');
    expect(plan.durationSeconds).toBe(8);
    expect(plan.events).toHaveLength(2);
    for (const event of plan.events) {
      expect(event.pitch).toEqual({ kind: 'cents', cents: 0 });
    }
    const { a, b } = gap('control-rounded');
    expect(b - a).toBe(0);
  });
});
