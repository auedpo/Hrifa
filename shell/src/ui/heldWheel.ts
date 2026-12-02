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
  let remainder = 0;
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const up = -normalizeWheelDelta(event).dy;
    let notches: number;
    if (Math.abs(up) >= HELD_WHEEL_NOTCH_PX) {
      notches = Math.sign(up);
      remainder = 0;
    } else {
      remainder += up;
      notches = Math.trunc(remainder / HELD_WHEEL_NOTCH_PX);
      remainder -= notches * HELD_WHEEL_NOTCH_PX;
    }
    if (notches !== 0) {
      onNotches(notches, event.shiftKey);
    }
  };
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
  return () => window.removeEventListener('wheel', onWheel, { capture: true });
}
