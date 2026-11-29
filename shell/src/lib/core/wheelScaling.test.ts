import { describe, expect, it } from 'vitest';
import { normalizeWheelDelta, wheelDeltaToSteps } from './wheelScaling';

describe('wheelScaling', () => {
  it('preserves fine pixel ticks and compresses coarse notched / line / page events', () => {
    // Small trackpad delta passes through 1:1
    expect(normalizeWheelDelta({ deltaX: -6, deltaY: 12, deltaMode: 0 })).toEqual({
      dx: -6,
      dy: 12,
    });

    // Large mouse notch (>= 32) is compressed and clamped
    const notch = normalizeWheelDelta({ deltaX: 0, deltaY: 120, deltaMode: 0 });
    expect(notch.dy).toBeGreaterThan(32);
    expect(notch.dy).toBeLessThan(120);

    // DOM_DELTA_LINE (mode 1) and DOM_DELTA_PAGE (mode 2) normalize to bounded pixels
    const line = normalizeWheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 });
    expect(line.dy).toBeGreaterThan(32);
    const page = normalizeWheelDelta({ deltaX: 0, deltaY: 5, deltaMode: 2 });
    expect(page.dy).toBe(240);
  });

  it('converts normalized deltaY to directional steps with 0.1x Shift scaling', () => {
    expect(wheelDeltaToSteps(-48, false)).toBe(1);
    expect(wheelDeltaToSteps(48, false)).toBe(-1);
    expect(wheelDeltaToSteps(-48, true)).toBeCloseTo(0.1, 6);
  });
});
