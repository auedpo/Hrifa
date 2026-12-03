/**
 * Pure helpers for the Arranger's playhead: where the view pages to while following playback, and how a
 * marker is cut at the name column's edge. No React, so the numbers are unit-tested.
 */

/** Pixels the cap of a marker reaches left of its line (0.25 rem, see `.playheadCap`). */
export const CAP_REACH_PX = 4;

/** Where the playhead lands in the lane after a page flip, as a share of the visible lane width. */
const LEAD_SHARE = 0.05;

/**
 * The scrollLeft to page to, or null when the playhead is already inside the visible lane
 * (`scrollLeft .. scrollLeft + visibleWidth`, timeline pixels). A page flip puts the playhead a small
 * lead from the lane's left edge, never a continuous scroll.
 */
export function followScrollLeft(
  scrollLeft: number,
  visibleWidth: number,
  playheadPx: number
): number | null {
  if (visibleWidth <= 0 || !Number.isFinite(playheadPx)) {
    return null;
  }
  if (playheadPx >= scrollLeft && playheadPx <= scrollLeft + visibleWidth) {
    return null;
  }
  return Math.max(0, playheadPx - visibleWidth * LEAD_SHARE);
}

export type FollowMode = 'page' | 'continuous';

export interface FollowState {
  /** The Follow switch. */
  on: boolean;
  /** Page flips, or a continuous scroll that keeps the playhead at `CONTINUOUS_SHARE` of the lane. */
  mode: FollowMode;
  /** The user scrolled or zoomed by hand during this play; following waits for the next Play. */
  paused: boolean;
}

export type FollowEvent =
  | { type: 'playStart' }
  | { type: 'userScroll' }
  | { type: 'toggle' }
  | { type: 'mode'; mode: FollowMode }
  | {
      type: 'frame';
      here: number;
      visibleWidth: number;
      playheadPx: number;
      /** The largest scrollLeft (lane width minus the visible width). */
      maxScroll: number;
    };

export const initialFollow: FollowState = { on: true, mode: 'page', paused: false };

/** Where the playhead sits in the visible lane while following continuously. */
export const CONTINUOUS_SHARE = 0.4;
/** A continuous target closer than this to the current scroll is not applied. */
const CONTINUOUS_EPSILON_PX = 0.5;

/** The continuous follow's scrollLeft: the playhead at 40% of the lane, clamped to the scroll range. */
export function continuousScrollLeft(
  visibleWidth: number,
  playheadPx: number,
  maxScroll: number
): number {
  const wanted = Math.max(0, playheadPx - CONTINUOUS_SHARE * visibleWidth);
  return Math.min(Math.max(0, maxScroll), wanted);
}

/**
 * The follow state machine. Every Play start, every switch toggle and every mode change clears the
 * pause; a real user input (wheel, ruler drag, scrollbar, keys, zoom) sets it for the rest of the
 * play; a frame scrolls the view only when the switch is on and not paused. Our own scrolling is never
 * reported as a user input, so it cannot pause itself. The first frame after a Play start or a
 * switch-on moves the view at once.
 */
export function followStep(
  state: FollowState,
  event: FollowEvent
): { state: FollowState; scrollLeft: number | null } {
  switch (event.type) {
    case 'playStart':
      return { state: { ...state, paused: false }, scrollLeft: null };
    case 'userScroll':
      return { state: { ...state, paused: true }, scrollLeft: null };
    case 'toggle':
      return { state: { ...state, on: !state.on, paused: false }, scrollLeft: null };
    case 'mode':
      return { state: { ...state, mode: event.mode, paused: false }, scrollLeft: null };
    case 'frame': {
      if (!state.on || state.paused) {
        return { state, scrollLeft: null };
      }
      if (state.mode === 'page') {
        return {
          state,
          scrollLeft: followScrollLeft(event.here, event.visibleWidth, event.playheadPx),
        };
      }
      const target = continuousScrollLeft(event.visibleWidth, event.playheadPx, event.maxScroll);
      const moves = Math.abs(target - event.here) > CONTINUOUS_EPSILON_PX;
      return { state, scrollLeft: moves ? target : null };
    }
  }
}

/**
 * How a marker at layer x is shown when the scroller is scrolled `scrollLeft` (layer pixels): hidden
 * once its line is behind the name column, else a clip that cuts the cap at the column's edge
 * (`inset` left value, negative = extends the box) or none when nothing overlaps.
 */
export function markerClip(x: number, scrollLeft: number): { hidden: boolean; clipPath: string } {
  if (x < scrollLeft) {
    return { hidden: true, clipPath: 'none' };
  }
  if (x - scrollLeft >= CAP_REACH_PX) {
    return { hidden: false, clipPath: 'none' };
  }
  return { hidden: false, clipPath: `inset(0 -10px 0 ${scrollLeft - x}px)` };
}
