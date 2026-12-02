import type { DragEvent, MouseEvent } from 'react';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { barQuarters } from '../meterTime';
import { rationalFromNumber, type Rational } from '../musicalTime';
import { placeOrCopyObject, placeOrPromoteAlias } from './libraryOps';
import { addPopulatedObject, dropDataBlockOnTrack } from './objectCreationOps';
import type { OpEnv, SceneOpResult } from './sceneOps';

/** Dedicated MIME type for Desk -> Arranger data-block drag-and-drop (distinct from text/plain reorder). */
export const DESK_DATABLOCK_DRAG_MIME = 'application/x-hrifa-datablock-id';

/** Dedicated MIME type for Objects panel -> Arranger drag-and-drop (plain = Alias, Alt = Copy; W-121). */
export const LIBRARY_OBJECT_DRAG_MIME = 'application/x-hrifa-library-object-id';

/** Computes a snapped quarter-note start position from a pointer/drag event over a lane element. */
export function snappedStartFromLaneEvent(
  clientX: number,
  laneRectLeft: number,
  layoutOriginPx: number,
  pxPerQuarter: number,
  snapStepQ: number
): Rational {
  const xPx = Math.max(0, clientX - laneRectLeft + layoutOriginPx);
  const rawQ = pxPerQuarter > 0 ? xPx / pxPerQuarter : 0;
  const step = snapStepQ > 0 ? snapStepQ : 1;
  const snapped = Math.max(0, Math.floor(rawQ / step + 1e-9) * step);
  return rationalFromNumber(snapped);
}

/**
 * Returns `onDoubleClick`, `onDragOver`, and `onDrop` handlers for an Arranger track lane (M3):
 * - Double-clicking empty lane space creates a 1-bar populated Notes object and opens it.
 * - Dropping a Desk data-block card creates a linked object at the snapped drop time (`Alt` skips fit).
 */
export function buildLaneCreationHandlers(ctx: {
  writable: boolean;
  sceneId: string | null;
  laneId: string;
  meter: string;
  /** The project's parts per beat, copied into the new Notes block. */
  subdivision?: number | null;
  layoutOriginPx: number;
  pxPerQuarter: number;
  snapStepQ: number;
  newEnv: () => OpEnv;
  commit: (fn: (list: readonly StoredDataBlock[]) => SceneOpResult) => SceneOpResult;
  onSelect: (objectId: string) => void;
  onOpenDataBlock?: (dataBlockId: string) => void;
}) {
  return {
    onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
      if (!ctx.writable || !ctx.sceneId) {
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      const start = snappedStartFromLaneEvent(
        event.clientX,
        rect.left,
        ctx.layoutOriginPx,
        ctx.pxPerQuarter,
        ctx.snapStepQ
      );
      const duration = barQuarters(ctx.meter);
      const result = ctx.commit((list) =>
        addPopulatedObject(list, ctx.newEnv(), ctx.sceneId!, ctx.laneId, 'notes', {
          start,
          duration,
          timeSignature: ctx.meter,
          subdivision: ctx.subdivision,
        })
      );
      if (result.ok && result.created[0]) {
        ctx.onSelect(result.created[0]);
        if (result.created[1]) {
          ctx.onOpenDataBlock?.(result.created[1]);
        }
      }
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (!ctx.writable || !ctx.sceneId) {
        return;
      }
      if (event.dataTransfer.types.includes(LIBRARY_OBJECT_DRAG_MIME)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = event.altKey ? 'copy' : 'link';
        return;
      }
      if (event.dataTransfer.types.includes(DESK_DATABLOCK_DRAG_MIME)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }
    },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!ctx.writable || !ctx.sceneId) {
        return;
      }
      const libraryId = event.dataTransfer.getData(LIBRARY_OBJECT_DRAG_MIME);
      if (libraryId) {
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const start = snappedStartFromLaneEvent(
          event.clientX,
          rect.left,
          ctx.layoutOriginPx,
          ctx.pxPerQuarter,
          ctx.snapStepQ
        );
        const result = ctx.commit((list) =>
          event.altKey
            ? placeOrCopyObject(list, ctx.newEnv(), libraryId, ctx.laneId, start)
            : placeOrPromoteAlias(list, ctx.newEnv(), libraryId, ctx.laneId, start)
        );
        if (result.ok && result.created[0]) {
          ctx.onSelect(result.created[0]);
        }
        return;
      }
      const dataId = event.dataTransfer.getData(DESK_DATABLOCK_DRAG_MIME);
      if (!dataId) {
        return;
      }
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const start = snappedStartFromLaneEvent(
        event.clientX,
        rect.left,
        ctx.layoutOriginPx,
        ctx.pxPerQuarter,
        ctx.snapStepQ
      );
      const result = ctx.commit((list) =>
        dropDataBlockOnTrack(list, ctx.newEnv(), ctx.sceneId!, ctx.laneId, dataId, start, {
          fitDuration: !event.altKey,
        })
      );
      if (result.ok && result.created[0]) {
        ctx.onSelect(result.created[0]);
      }
    },
  };
}
