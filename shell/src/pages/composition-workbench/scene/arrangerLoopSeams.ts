import type { StoredDataBlock } from '../dataBlocks/registry';
import { addRational, rationalToNumber, subtractRational, type Rational } from '../musicalTime';
import { groupEventsByObject, previewRects, rectsToPath, toPreviewNotes } from './arrangerPreview';
import { createSceneEvaluator } from './evaluateScene';
import { objectDataOf } from './sceneTypes';

/**
 * Pure geometry for Arranger loop-iteration visual guides (M2): computes visible cycle bands
 * (for subtle left-to-right gradient shading) and vertical seam x-positions (for dashed dividers),
 * matching `placeCycle`'s exact `anchor = -(offset mod cycleLength)` grid in `evaluateScene.ts`.
 */

export interface LoopBandGeometry {
  index: number;
  /** Left edge in pixels relative to the visible clipped block element. */
  leftPx: number;
  /** Width in pixels of this visible portion of the iteration. */
  widthPx: number;
}

export interface LoopGuideGeometry {
  bands: LoopBandGeometry[];
  /** Seam positions in pixels relative to the visible clipped block element. */
  seamsPx: number[];
}

const MAX_RENDERED_SEAMS = 256;

export function computeLoopGuide({
  durationQ,
  cycleLengthQ,
  offsetQ,
  pixelsPerQuarter,
  clipOffsetPx,
  clipWidthPx,
}: {
  durationQ: number;
  cycleLengthQ: number;
  offsetQ: number;
  pixelsPerQuarter: number;
  clipOffsetPx: number;
  clipWidthPx: number;
}): LoopGuideGeometry {
  if (
    !Number.isFinite(durationQ) ||
    !Number.isFinite(cycleLengthQ) ||
    !Number.isFinite(pixelsPerQuarter) ||
    durationQ <= 0 ||
    cycleLengthQ <= 0 ||
    pixelsPerQuarter <= 0 ||
    clipWidthPx <= 0
  ) {
    return { bands: [], seamsPx: [] };
  }

  // Match evaluateScene.ts modRational: offset reduced into [0, cycleLengthQ).
  const modOffset = ((offsetQ % cycleLengthQ) + cycleLengthQ) % cycleLengthQ;
  const anchorQ = -modOffset;
  const cyclePx = cycleLengthQ * pixelsPerQuarter;

  // Avoid visual clutter when zoomed way out (each loop narrower than 8 px).
  if (cyclePx < 8) {
    return { bands: [], seamsPx: [] };
  }

  const blockWidthPx = durationQ * pixelsPerQuarter;
  const visStartPx = Math.max(0, clipOffsetPx);
  const visEndPx = Math.min(blockWidthPx, clipOffsetPx + clipWidthPx);
  if (visEndPx <= visStartPx) {
    return { bands: [], seamsPx: [] };
  }

  const firstTile = Math.max(
    0,
    Math.floor((visStartPx / pixelsPerQuarter - anchorQ) / cycleLengthQ)
  );
  const lastTile = Math.ceil((visEndPx / pixelsPerQuarter - anchorQ) / cycleLengthQ);
  if (lastTile - firstTile > MAX_RENDERED_SEAMS) {
    return { bands: [], seamsPx: [] };
  }

  const bands: LoopBandGeometry[] = [];
  const seamsPx: number[] = [];

  for (let tile = firstTile; tile <= lastTile; tile += 1) {
    const startPx = (anchorQ + tile * cycleLengthQ) * pixelsPerQuarter;
    const endPx = startPx + cyclePx;
    const clampedStart = Math.max(visStartPx, startPx);
    const clampedEnd = Math.min(visEndPx, endPx);
    if (clampedEnd > clampedStart + 0.5) {
      bands.push({
        index: tile,
        leftPx: clampedStart - clipOffsetPx,
        widthPx: clampedEnd - clampedStart,
      });
    }
    if (startPx > 1 && startPx < blockWidthPx - 1 && startPx >= visStartPx && startPx <= visEndPx) {
      seamsPx.push(startPx - clipOffsetPx);
    }
  }

  return { bands, seamsPx };
}

const liveResizeEvaluator = createSceneEvaluator();

/**
 * Computes the live SVG note-preview path for a single Arranger object while dragging its left or
 * right edge (M2 polish), so looping/trimmed notes appear continuously during the drag rather than
 * waiting for mouse-up. Uses `liveResizeEvaluator`'s WeakMap cycle cache so drag updates are instant.
 */
export function buildLiveResizePreviewPath(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null,
  objectId: string,
  liveStart: Rational,
  liveDuration: Rational,
  worldStart: Rational,
  resizeLeft: boolean,
  previewPxPerQuarter: number
): string | undefined {
  if (!sceneId) {
    return undefined;
  }
  const origBlock = blocks.find((b) => b.id === objectId);
  const origData = objectDataOf(origBlock);
  if (!origBlock || !origData || !origData.primaryDataRef) {
    return undefined;
  }
  const deltaStart = subtractRational(liveStart, origData.timeSpan.start);
  const nextOffset = resizeLeft
    ? addRational(origData.contentOffset, deltaStart)
    : origData.contentOffset;
  const patchedBlocks: StoredDataBlock[] = blocks.map((b): StoredDataBlock => {
    if (b.id !== objectId || b.payload.kind !== 'record') {
      return b;
    }
    const nextRecord: StoredDataBlock = {
      schemaVersion: b.schemaVersion,
      id: b.id,
      typeId: b.typeId,
      name: b.name,
      createdAt: b.createdAt,
      ...(b.note !== undefined ? { note: b.note } : {}),
      ...(b.origin !== undefined ? { origin: b.origin } : {}),
      payload: {
        kind: 'record',
        data: {
          ...origData,
          timeSpan: { start: liveStart, duration: liveDuration },
          contentOffset: nextOffset,
        },
      },
    };
    return nextRecord;
  });
  const evaluated = liveResizeEvaluator.evaluate(patchedBlocks, sceneId, { includeMuted: true });
  const events = groupEventsByObject(evaluated.plan.events).get(objectId);
  if (!events || events.length === 0) {
    return undefined;
  }
  const effectiveWorldStart = addRational(worldStart, deltaStart);
  const notes = toPreviewNotes(events, rationalToNumber(effectiveWorldStart));
  const path = rectsToPath(
    previewRects(notes, rationalToNumber(liveDuration), previewPxPerQuarter)
  );
  return path === '' ? undefined : path;
}
