import { describe, expect, it } from 'vitest';
import { rational } from '../musicalTime';
import { dragStart, PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import type { ObjectData } from '../scene/sceneTypes';
import {
  computeBlockGeometry,
  computeFreeShiftPx,
  computeLiveEndPx,
  isMoveDragActive,
  type PlacedRowObject,
} from './arrangerController';

function objData(startQ: number, durationQ: number, parentId?: string): ObjectData {
  return {
    parentRef: parentId ? { id: parentId } : null,
    trackRef: { id: 'trk-1' },
    primaryDataRef: null,
    timeSpan: { start: rational(startQ), duration: rational(durationQ) },
    contentOffset: rational(0),
    mapping: 'loop',
    registerSpan: { lowMc: 0, highMc: 12700 },
    registerMapping: 'show',
    mute: false,
    modifiers: [],
  };
}

function makePlaced(key: string, chain: { id: string; data: ObjectData }[]): PlacedRowObject {
  const leaf = chain[0].data;
  return {
    key,
    world: chain.reduce((acc, link) => acc + link.data.timeSpan.start.numerator, 0)
      ? rational(chain.reduce((acc, link) => acc + link.data.timeSpan.start.numerator, 0))
      : rational(0),
    relative: leaf.timeSpan.start,
    duration: leaf.timeSpan.duration,
    offset: leaf.contentOffset,
    mapping: leaf.mapping,
    chain,
  };
}

describe('arrangerController', () => {
  it('detects move drag activation horizontally or vertically', () => {
    const move = dragStart(
      'o1',
      'move',
      {
        worldStart: rational(4),
        relativeStart: rational(4),
        duration: rational(2),
      },
      100,
      false
    );

    expect(isMoveDragActive(null, null)).toBe(false);
    expect(isMoveDragActive(move, { startY: 50, y: 52, over: null })).toBe(false);
    expect(isMoveDragActive(move, { startY: 50, y: 56, over: 'trk-2' })).toBe(true);
    expect(isMoveDragActive({ ...move, moved: true }, null)).toBe(true);
  });

  it('clamps free body shift at scene start 0', () => {
    const move = dragStart(
      'o1',
      'move',
      {
        worldStart: rational(2),
        relativeStart: rational(2),
        duration: rational(4),
      },
      100,
      false
    );
    const shiftedLeft = { ...move, deltaPx: -500, moved: true };
    expect(computeFreeShiftPx(shiftedLeft, true, PIXELS_PER_QUARTER)).toBe(-2 * PIXELS_PER_QUARTER);
    expect(computeFreeShiftPx(shiftedLeft, false, PIXELS_PER_QUARTER)).toBe(0);
  });

  it('computes block geometry for idle, body move, resize, and shared edge drags', () => {
    const parentData = objData(2, 4);
    const childData = objData(1, 2, 'parent');
    const parent = makePlaced('parent', [{ id: 'parent', data: parentData }]);
    const child = makePlaced('child', [
      { id: 'child', data: childData },
      { id: 'parent', data: parentData },
    ]);

    const px = PIXELS_PER_QUARTER;

    // Idle
    expect(
      computeBlockGeometry(child, {
        drag: null,
        live: null,
        movedAny: false,
        freeShiftPx: 0,
        shared: null,
        sharedEdge: null,
        pxPerQuarter: px,
      })
    ).toEqual({ left: 3 * px, width: 2 * px });

    // Moving parent shifts child chain together
    const parentDrag = {
      ...dragStart(
        'parent',
        'move',
        { worldStart: rational(2), relativeStart: rational(2), duration: rational(4) },
        0,
        false
      ),
      moved: true,
    };
    expect(
      computeBlockGeometry(child, {
        drag: parentDrag,
        live: null,
        movedAny: true,
        freeShiftPx: 24,
        shared: null,
        sharedEdge: null,
        pxPerQuarter: px,
      })
    ).toEqual({ left: 3 * px + 24, width: 2 * px });

    // Resizing child updates its width
    const childResize = {
      ...dragStart(
        'child',
        'resize',
        { worldStart: rational(3), relativeStart: rational(1), duration: rational(2) },
        0,
        false
      ),
      moved: true,
    };
    expect(
      computeBlockGeometry(child, {
        drag: childResize,
        live: { start: rational(1), duration: rational(5) },
        movedAny: false,
        freeShiftPx: 0,
        shared: null,
        sharedEdge: null,
        pxPerQuarter: px,
      })
    ).toEqual({ left: 3 * px, width: 5 * px });

    // Shared edge updates leftId width and rightId left + width
    const leftBlock = makePlaced('left', [{ id: 'left', data: objData(0, 4) }]);
    const rightBlock = makePlaced('right', [{ id: 'right', data: objData(4, 4) }]);
    const shared = {
      leftId: 'left',
      rightId: 'right',
      edge: rational(4),
      leftStart: rational(0),
      rightEnd: rational(8),
      startX: 0,
      deltaPx: 48,
      shift: false,
      moved: true,
    };
    expect(
      computeBlockGeometry(leftBlock, {
        drag: null,
        live: null,
        movedAny: false,
        freeShiftPx: 0,
        shared,
        sharedEdge: rational(5),
        pxPerQuarter: px,
      })
    ).toEqual({ left: 0, width: 5 * px });
    expect(
      computeBlockGeometry(rightBlock, {
        drag: null,
        live: null,
        movedAny: false,
        freeShiftPx: 0,
        shared,
        sharedEdge: rational(5),
        pxPerQuarter: px,
      })
    ).toEqual({ left: 5 * px, width: 3 * px });

    const placedMap = new Map<string, PlacedRowObject>([
      ['parent', parent],
      ['child', child],
    ]);
    expect(
      computeLiveEndPx(placedMap, {
        drag: null,
        live: null,
        movedAny: false,
        freeShiftPx: 0,
        shared: null,
        sharedEdge: null,
        pxPerQuarter: px,
      })
    ).toBe(6 * px);
  });
});
