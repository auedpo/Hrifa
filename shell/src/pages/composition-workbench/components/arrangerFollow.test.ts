import { describe, expect, it } from 'vitest';
import {
  continuousScrollLeft,
  followScrollLeft,
  followStep,
  initialFollow,
  markerClip,
  type FollowEvent,
  type FollowState,
} from './arrangerFollow';

describe('followScrollLeft', () => {
  it('stays put while the playhead is inside the visible lane', () => {
    expect(followScrollLeft(100, 1000, 100)).toBeNull();
    expect(followScrollLeft(100, 1000, 1100)).toBeNull();
  });
  it('pages so the playhead sits near the left of the lane when it passes the right edge', () => {
    expect(followScrollLeft(0, 1000, 1200)).toBe(1150);
  });
  it('pages back when the playhead is left of the lane, never below 0', () => {
    expect(followScrollLeft(500, 1000, 100)).toBe(50);
    expect(followScrollLeft(500, 1000, 10)).toBe(0);
  });
  it('does nothing for an unmeasured lane', () => {
    expect(followScrollLeft(0, 0, 50)).toBeNull();
  });
});

describe('markerClip', () => {
  it('hides a marker scrolled behind the name column', () => {
    expect(markerClip(50, 100).hidden).toBe(true);
  });
  it('draws a marker clear of the edge whole', () => {
    expect(markerClip(200, 100)).toEqual({ hidden: false, clipPath: 'none' });
  });
  it('cuts the cap of a marker at the edge', () => {
    expect(markerClip(100, 100)).toEqual({ hidden: false, clipPath: 'inset(0 -10px 0 0px)' });
    expect(markerClip(102, 100).clipPath).toBe('inset(0 -10px 0 -2px)');
  });
});

describe('followStep', () => {
  const frame = (here: number, playheadPx: number): FollowEvent => ({
    type: 'frame',
    here,
    visibleWidth: 1000,
    playheadPx,
    maxScroll: 1e9,
  });
  const run = (events: FollowEvent[], start: FollowState = initialFollow) => {
    let state = start;
    const out: Array<number | null> = [];
    for (const event of events) {
      const step = followStep(state, event);
      state = step.state;
      out.push(step.scrollLeft);
    }
    return out;
  };

  it('pages at once when the playhead is off-screen at Play start', () => {
    expect(run([{ type: 'playStart' }, frame(0, 5000)])).toEqual([null, 4950]);
  });
  it('a programmatic flip does not pause: later frames still follow', () => {
    expect(run([{ type: 'playStart' }, frame(0, 1500), frame(1450, 2600)])).toEqual([
      null,
      1450,
      2550,
    ]);
  });
  it('drag, stop, play: follows again', () => {
    expect(
      run([{ type: 'userScroll' }, frame(0, 5000), { type: 'playStart' }, frame(0, 5000)])
    ).toEqual([null, null, null, 4950]);
  });
  it('drag then Play again while playing: follows again', () => {
    expect(run([{ type: 'userScroll' }, { type: 'playStart' }, frame(0, 3000)])[2]).toBe(2950);
  });
  it('a zoom during play is a user input and pauses', () => {
    expect(run([{ type: 'userScroll' }, frame(0, 5000)])[1]).toBeNull();
  });
  it('toggle off stops following; on again clears a pause and pages', () => {
    expect(
      run([
        { type: 'userScroll' },
        { type: 'toggle' },
        frame(0, 5000),
        { type: 'toggle' },
        frame(0, 5000),
      ])
    ).toEqual([null, null, null, null, 4950]);
  });
  it('a loop wrap back off-screen pages when not paused, not when paused', () => {
    expect(run([frame(4000, 100)])[0]).toBe(50);
    expect(run([{ type: 'userScroll' }, frame(4000, 100)])[1]).toBeNull();
  });
});

describe('continuous follow', () => {
  const continuous: FollowState = { on: true, mode: 'continuous', paused: false };
  const frame = (here: number, playheadPx: number, maxScroll = 10_000): FollowEvent => ({
    type: 'frame',
    here,
    visibleWidth: 1000,
    playheadPx,
    maxScroll,
  });
  const run = (events: FollowEvent[], start: FollowState = continuous) => {
    let state = start;
    const out: Array<number | null> = [];
    for (const event of events) {
      const step = followStep(state, event);
      state = step.state;
      out.push(step.scrollLeft);
    }
    return out;
  };

  it('puts the playhead at 40% of the lane, clamped to the scroll range', () => {
    expect(continuousScrollLeft(1000, 100, 5000)).toBe(0);
    expect(continuousScrollLeft(1000, 400, 5000)).toBe(0);
    expect(continuousScrollLeft(1000, 3000, 5000)).toBe(2600);
    expect(continuousScrollLeft(1000, 9000, 5000)).toBe(5000);
    expect(continuousScrollLeft(1000, 9000, -20)).toBe(0);
  });
  it('does not scroll near the start until the playhead reaches 40%', () => {
    expect(run([frame(0, 100), frame(0, 399)])).toEqual([null, null]);
    expect(run([frame(0, 500)])).toEqual([100]);
  });
  it('keeps the playhead at 40% mid-timeline and clamps near the end', () => {
    expect(run([frame(2600, 3000)])).toEqual([null]);
    expect(run([frame(2600, 3100)])).toEqual([2700]);
    expect(run([frame(4900, 9900, 5000)])).toEqual([5000]);
    expect(run([frame(5000, 9900, 5000)])).toEqual([null]);
  });
  it('ignores moves under half a pixel', () => {
    expect(run([frame(2600, 3000.4)])).toEqual([null]);
  });
  it('a mode switch while playing takes effect on the next frame and clears a pause', () => {
    const page: FollowState = { on: true, mode: 'page', paused: false };
    expect(run([frame(0, 500)], page)).toEqual([null]);
    const events: FollowEvent[] = [
      { type: 'userScroll' },
      { type: 'mode', mode: 'continuous' },
      frame(0, 500),
    ];
    expect(run(events, page)).toEqual([null, null, 100]);
  });
  it('a user input pauses it, the next Play resumes it, a zoom pauses it like any user input', () => {
    expect(run([{ type: 'userScroll' }, frame(0, 3000)])[1]).toBeNull();
    expect(run([{ type: 'userScroll' }, { type: 'playStart' }, frame(0, 3000)])[2]).toBe(2600);
  });
});
