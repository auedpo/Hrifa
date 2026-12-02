import { normalizeWheelDelta } from '../lib/core';

/** A held-wheel notch (M10): a mouse notch normalizes to at least this; trackpad deltas add up to it. */
export const HELD_WHEEL_NOTCH_PX = 32;

/**
 * Held wheel (M10): call when a scrubber's pointer goes down, call the returned `stop` when the hold ends.
 * While listening, every wheel event is swallowed (the panel does not scroll; native and non-passive
 * because React's `onWheel` is passive) and turned into whole notches (wheel up is positive; `fine` is
 * Shift). Notches smaller than 32 px add up, one notch per 32 px.
 */
export function listenHeldWheel(onNotches: (notches: number, fine: boolean) => void): () => void {
  const toNotches = createNotchCounter();
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const notches = toNotches(event);
    if (notches !== 0) {
      onNotches(notches, event.shiftKey);
    }
  };
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
  return () => window.removeEventListener('wheel', onWheel, { capture: true });
}

/**
 * Turns wheel events into whole notches (wheel up is positive): a mouse notch (normalized >= 32 px) is one
 * notch, smaller trackpad deltas add up, one notch per 32 px. Shared by the held wheel and the focused wheel
 * of `ScrubNumber` so a notch means the same everywhere (M10 c).
 */
export function createNotchCounter(): (event: WheelEvent) => number {
  let remainder = 0;
  return (event) => {
    const up = -normalizeWheelDelta(event).dy;
    if (Math.abs(up) >= HELD_WHEEL_NOTCH_PX) {
      remainder = 0;
      return Math.sign(up);
    }
    remainder += up;
    const notches = Math.trunc(remainder / HELD_WHEEL_NOTCH_PX);
    remainder -= notches * HELD_WHEEL_NOTCH_PX;
    return notches;
  };
}

/**
 * Shift is 5 times finer, everywhere (M10 c, human 2026-12-02): with Shift one unit takes 5 times the drag
 * distance or 5 wheel notches. This is the only Shift factor; no scrubber hard-codes its own.
 */
export const SHIFT_FINE = 0.2;

/**
 * Whole-unit held wheel (M10 c): counts notches as exact fifths of a unit in an integer counter (a plain
 * notch is 5, a Shift notch is 1) and returns the whole units released by each call, toward zero, so 4 Shift
 * notches release nothing and the 5th releases one unit. A fraction is never stored.
 */
export function createFifthsCounter(): (notches: number, fine: boolean) => number {
  const perUnit = Math.round(1 / SHIFT_FINE); // 5 Shift notches per unit, from the one factor
  let fifths = 0;
  return (notches, fine) => {
    fifths += notches * (fine ? 1 : perUnit);
    const units = Math.trunc(fifths / perUnit);
    fifths -= units * perUnit;
    return units;
  };
}
