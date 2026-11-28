import { describe, expect, it } from 'vitest';
import { MIN_NOTE_QUARTERS, type PianoRollNote } from './model';
import {
  computeGesturePreview,
  deriveGhostNotes,
  deriveShownNotes,
  isGhostingPreview,
  startEdgeShift,
  VELOCITY_RANGE_PIXELS,
  type Gesture,
} from './pianoRollController';
import { DEFAULT_12EDO_ROWS } from './rollRows';

const SAMPLE_NOTES: PianoRollNote[] = [
  { id: 'n1', label: 'C4', start: 1, duration: 2, pitchMidicents: 6000, velocity: 0.5 },
  { id: 'n2', label: 'C5', start: 3, duration: 1, pitchMidicents: 7200, velocity: 0.8 },
];

const BASE_CTX = {
  notes: SAMPLE_NOTES,
  pixelsPerQuarter: 40,
  pixelsPerSemitone: 12,
  axis: DEFAULT_12EDO_ROWS,
  customRows: false,
  snapUnit: 1,
};

describe('pianoRollController', () => {
  it('clamps startEdgeShift at time 0 and MIN_NOTE_QUARTERS', () => {
    const note = SAMPLE_NOTES[0];
    expect(startEdgeShift(note, { kind: 'move', dStart: 1 })).toBeNull();
    expect(startEdgeShift(note, { kind: 'resizeStart', dStart: -5 })).toBe(-1);
    expect(startEdgeShift(note, { kind: 'resizeStart', dStart: 5 })).toBe(2 - MIN_NOTE_QUARTERS);
  });

  it('detects ghosting previews for timeMove, ghostDrag gestures, and copy moves', () => {
    const base = {
      ids: new Set(['n1']),
      dStart: 0,
      dPitch: 0,
      dRows: 0,
      dDuration: 0,
      dVelocity: 0,
    };
    expect(isGhostingPreview(null, true)).toBe(false);
    expect(isGhostingPreview({ ...base, kind: 'timeMove' }, false)).toBe(true);
    expect(isGhostingPreview({ ...base, kind: 'move' }, false)).toBe(false);
    expect(isGhostingPreview({ ...base, kind: 'move', copy: true }, false)).toBe(true);
    expect(isGhostingPreview({ ...base, kind: 'resize' }, true)).toBe(true);
    expect(isGhostingPreview({ ...base, kind: 'resizeStart' }, true)).toBe(true);
  });

  it('clamps group move start/pitch and reports Copy readout', () => {
    const gesture: Gesture = {
      kind: 'move',
      ids: ['n1', 'n2'],
      x: 100,
      y: 100,
      moved: true,
      copy: true,
    };
    // Left by 200px (-5q -> clamped to -1q because min start is 1), up by 6000px (+500 rows -> clamped so 7200 reaches 12700)
    const preview = computeGesturePreview(gesture, { x: -100, y: -5900 }, BASE_CTX);
    expect(preview.dStart).toBe(-1);
    expect(preview.dPitch).toBe(5500);
    expect(preview.copy).toBe(true);
    expect(preview.readout).toEqual({ text: 'Copy', x: -100, y: -5900 });
  });

  it('computes resize, resizeStart, and velocity previews with clamping and readout', () => {
    const resize = computeGesturePreview(
      { kind: 'resize', ids: ['n1'], x: 0, y: 0, moved: true },
      { x: 40, y: 0 },
      BASE_CTX
    );
    expect(resize.dDuration).toBe(1);
    expect(resize.dStart).toBe(0);

    const resizeStart = computeGesturePreview(
      { kind: 'resizeStart', ids: ['n1'], x: 0, y: 0, moved: true },
      { x: -40, y: 0 },
      BASE_CTX
    );
    expect(resizeStart.dStart).toBe(-1);

    const velocity = computeGesturePreview(
      { kind: 'velocity', ids: ['n1'], x: 10, y: 100, moved: true, base: 0.5 },
      { x: 10, y: 100 - VELOCITY_RANGE_PIXELS / 2 },
      BASE_CTX
    );
    expect(velocity.dVelocity).toBeCloseTo(0.5);
    expect(velocity.readout?.text).toBe('100%');
  });

  it('computes draw preview in dead-zone vs dragged length/velocity', () => {
    const gesture: Gesture = {
      kind: 'draw',
      start: 2,
      pitchMidicents: 6000,
      x: 50,
      y: 50,
      length: 1.5,
      velocity: 0.75,
    };
    const click = computeGesturePreview(gesture, { x: 52, y: 51 }, BASE_CTX);
    expect(click.lengthSet).toBe(false);
    expect(click.velocitySet).toBe(false);
    expect(click.drawn).toMatchObject({ start: 2, duration: 1.5, velocity: 0.75 });

    const dragged = computeGesturePreview(gesture, { x: 130, y: 14 }, BASE_CTX);
    expect(dragged.lengthSet).toBe(true);
    expect(dragged.velocitySet).toBe(true);
    expect(dragged.drawn).toMatchObject({ start: 2, duration: 2, pitchMidicents: 6000 });
    expect((dragged.drawn?.velocity ?? 0) > 0.75).toBe(true);
  });

  it('clamps timeMove at -range.start and formats Copy + Merge readout', () => {
    const gesture: Gesture = {
      kind: 'timeMove',
      range: { start: 2, end: 5 },
      x: 100,
      moved: true,
      copy: true,
      merge: true,
    };
    const preview = computeGesturePreview(gesture, { x: -100, y: 0 }, BASE_CTX);
    expect(preview.dStart).toBe(-2);
    expect(preview.timeRange).toEqual({ start: 0, end: 3 });
    expect(preview.readout?.text).toBe('Copy + Merge');
  });

  it('projects shownNotes and deriveGhostNotes accurately', () => {
    const opts = { axis: DEFAULT_12EDO_ROWS, customRows: false };
    const idleShown = deriveShownNotes(SAMPLE_NOTES, null, false, opts);
    expect(idleShown).toBe(SAMPLE_NOTES);

    const drawPreview = computeGesturePreview(
      {
        kind: 'draw',
        start: 4,
        pitchMidicents: 6400,
        x: 0,
        y: 0,
        length: 1,
        velocity: 0.8,
      },
      { x: 0, y: 0 },
      BASE_CTX
    );
    const drawnShown = deriveShownNotes(SAMPLE_NOTES, drawPreview, false, opts);
    expect(drawnShown).toHaveLength(3);
    expect(drawnShown[2]).toMatchObject({ id: '\u0000drawing', start: 4, pitchMidicents: 6400 });

    const movePreview = computeGesturePreview(
      { kind: 'move', ids: ['n1'], x: 0, y: 0, moved: true, copy: true },
      { x: 40, y: -12 },
      BASE_CTX
    );
    const ghosts = deriveGhostNotes(SAMPLE_NOTES, movePreview, true, opts);
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0]).toMatchObject({
      id: 'ghost:n1',
      sourceId: 'n1',
      start: 2,
      pitchMidicents: 6100,
    });

    const timePreview = computeGesturePreview(
      {
        kind: 'timeMove',
        range: { start: 2, end: 6 },
        x: 0,
        moved: true,
        copy: false,
        merge: false,
      },
      { x: 40, y: 0 },
      BASE_CTX
    );
    const timeGhosts = deriveGhostNotes(SAMPLE_NOTES, timePreview, true, opts);
    expect(timeGhosts.map((n) => ({ id: n.id, start: n.start, duration: n.duration }))).toEqual([
      { id: 'ghost:n1', start: 3, duration: 1 },
      { id: 'ghost:n2', start: 4, duration: 1 },
    ]);
  });
});
