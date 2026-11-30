import { describe, expect, it } from 'vitest';
import { nextLivePlan } from './useScenePlayback';

type Plan = NonNullable<Parameters<typeof nextLivePlan>[0]>;
const plan = { id: 'p' } as unknown as Plan;

describe('nextLivePlan', () => {
  it('keeps the previous plan while evaluation is pending', () => {
    expect(nextLivePlan(plan, null)).toBe(plan);
    expect(nextLivePlan(plan, undefined)).toBe(plan);
  });

  it('adopts a settled evaluation plan', () => {
    const next = { id: 'q' } as unknown as Plan;
    expect(nextLivePlan(plan, { plan: next })).toBe(next);
  });

  it('clears the plan when evaluation settled with no plan', () => {
    expect(nextLivePlan(plan, { plan: null })).toBeNull();
    expect(nextLivePlan(plan, {})).toBeNull();
  });
});
