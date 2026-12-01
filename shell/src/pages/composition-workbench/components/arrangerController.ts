import type { MusicalPerformanceEvent } from '../audio/types';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { rationalToNumber, subtractRational, type Rational } from '../musicalTime';
import {
  DRAG_THRESHOLD_PX,
  quartersToPx,
  type DragResult,
  type DragState,
} from '../scene/arrangerGeometry';
import type { ArrangerLane } from '../scene/arrangerLanes';
import {
  PREVIEW_HEIGHT,
  groupEventsByObject,
  previewRects,
  rectsToPath,
  toPreviewNotes,
} from '../scene/arrangerPreview';
import { relationLinks, type RelationLink } from '../scene/arrangerRelations';
import {
  chainPlacement,
  objectChain,
  objectDataOf,
  resolvedObjectFields,
  type ObjectData,
  type ObjectMapping,
} from '../scene/sceneTypes';

/** The name column's width in rem (the CSS uses the same). */
export const NAME_REM = 14;

/** The gap above and below a block inside its sub-lane, in rem (the same value the CSS had). */
export const BLOCK_GAP_REM = 0.15;

/** The height of a Collection band in rem. */
export const BAND_REM = 1.5;

/** Sensitivity for vertical ruler drag-zoom (matching PianoRoll). */
export const ZOOM_DRAG_SENSITIVITY = 0.008;
export const ZOOM_WHEEL_SENSITIVITY = 0.002;
/** Fixed SVG coordinate scale for block previews (viewBox scales vectors on zoom without recomputing paths). */
export const PREVIEW_PX_PER_QUARTER = 128;
export const WHEEL_ZOOM_COMMIT_MS = 150;

/** One object's placement: world start and duration, plus the objects from itself up its parents. */
export interface PlacedRowObject {
  key: string;
  world: Rational;
  relative: Rational;
  duration: Rational;
  offset: Rational;
  mapping: ObjectMapping;
  chain: { id: string; data: ObjectData }[];
}

/** A block's pixel box. */
export interface Geometry {
  left: number;
  width: number;
}

/** A body drag's vertical part: where it began, where the pointer is, and the lane under it. */
export interface MoveExtra {
  startY: number;
  y: number;
  over: string | null;
}

/** A drag of the edge two touching blocks share. */
export interface SharedDrag {
  leftId: string;
  rightId: string;
  edge: Rational;
  leftStart: Rational;
  rightEnd: Rational;
  startX: number;
  deltaPx: number;
  shift: boolean;
  moved: boolean;
}

export interface LiveGeometryContext {
  drag: DragState | null;
  live: DragResult | null;
  movedAny: boolean;
  freeShiftPx: number;
  shared: SharedDrag | null;
  sharedEdge: Rational | null;
  pxPerQuarter: number;
}

/** Compute each lane object's world placement and parent chain from committed blocks. */
export function buildPlacedObjects(
  lanes: readonly ArrangerLane[],
  byId: ReadonlyMap<string, StoredDataBlock>
): Map<string, PlacedRowObject> {
  const out = new Map<string, PlacedRowObject>();
  for (const lane of lanes) {
    for (const object of lane.objects) {
      const data = objectDataOf(byId.get(object.id));
      const chain = data ? objectChain(byId, object.id) : null;
      if (!data || chain === null || chain.length === 0) {
        continue;
      }
      const { effective } = resolvedObjectFields(data, byId);
      out.set(object.id, {
        key: object.id,
        world: chainPlacement(chain).start,
        relative: data.timeSpan.start,
        duration: data.timeSpan.duration,
        offset: data.contentOffset,
        mapping: effective.mapping,
        chain,
      });
    }
  }
  return out;
}

/** Build zoomed-invariant SVG paths for each placed object's note preview. */
export function buildPreviewPaths(
  placed: ReadonlyMap<string, PlacedRowObject>,
  previewEvaluation: { plan: { events: readonly MusicalPerformanceEvent[] } } | null
): Map<string, string> {
  const out = new Map<string, string>();
  if (!previewEvaluation) {
    return out;
  }
  const groups = groupEventsByObject(previewEvaluation.plan.events);
  for (const item of placed.values()) {
    const events = groups.get(item.key);
    if (!events || events.length === 0) {
      continue;
    }
    const notes = toPreviewNotes(events, rationalToNumber(item.world));
    const path = rectsToPath(
      previewRects(notes, rationalToNumber(item.duration), PREVIEW_PX_PER_QUARTER)
    );
    if (path !== '') {
      out.set(item.key, path);
    }
  }
  return out;
}

/** The scene's length in quarter notes (0 with no evaluation). */
export const selectPlanQuarters = (
  evaluation: { plan: { duration: { quarterNotes: Rational } } } | null
) => (evaluation ? rationalToNumber(evaluation.plan.duration.quarterNotes) : 0);

/** What the lanes draw of the muted-included evaluation: each clip's note path and cycle length. */
export interface PreviewSlice {
  paths: Map<string, string>;
  cycles: Map<string, number | null | undefined>;
}

/** The selector of the Arranger's preview slice of the evaluation, for the clips as placed. */
export const previewSelector =
  (placed: ReadonlyMap<string, PlacedRowObject>) =>
  (
    evaluation: {
      plan: { events: readonly MusicalPerformanceEvent[] };
      objects: Record<string, { cycleLengthQ?: number | null }>;
    } | null
  ): PreviewSlice => ({
    paths: buildPreviewPaths(placed, evaluation),
    cycles: new Map(
      Object.entries(evaluation?.objects ?? {}).map(([id, realization]) => [
        id,
        realization.cycleLengthQ,
      ])
    ),
  });

function sameMap<V>(a: ReadonlyMap<string, V>, b: ReadonlyMap<string, V>): boolean {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}

/** Equal while every path and cycle length is: a tempo change builds a new evaluation with the same ones. */
export function samePreviewSlice(a: PreviewSlice, b: PreviewSlice): boolean {
  return sameMap(a.paths, b.paths) && sameMap(a.cycles, b.cycles);
}

export const PREVIEW_SVG_HEIGHT = PREVIEW_HEIGHT;

/** Derive parent-to-child relation links across lanes. */
export function buildRelationLinks(
  lanes: readonly ArrangerLane[],
  placed: ReadonlyMap<string, PlacedRowObject>
): RelationLink[] {
  const parentOf = new Map<string, string>();
  for (const item of placed.values()) {
    const parentId = item.chain[0].data.parentRef?.id;
    if (parentId !== undefined) {
      parentOf.set(item.key, parentId);
    }
  }
  return relationLinks(lanes, parentOf);
}

/** Map each object id to its primary data block's display name. */
export function buildDataNameMap(
  lanes: readonly ArrangerLane[],
  byId: ReadonlyMap<string, StoredDataBlock>
): Map<string, string> {
  const names = new Map<string, string>();
  for (const lane of lanes) {
    for (const object of lane.objects) {
      const raw = objectDataOf(byId.get(object.id));
      const dataId = raw ? resolvedObjectFields(raw, byId).effective.primaryDataRef?.id : undefined;
      const name = dataId === undefined ? undefined : byId.get(dataId)?.name;
      if (name !== undefined) {
        names.set(object.id, name);
      }
    }
  }
  return names;
}

/** Map each child object id to its parent object's name. */
export function buildParentNameMap(
  links: readonly RelationLink[],
  byId: ReadonlyMap<string, StoredDataBlock>
): Map<string, string> {
  const names = new Map<string, string>();
  for (const link of links) {
    const parent = byId.get(link.parentId);
    if (parent) {
      names.set(link.childId, parent.name);
    }
  }
  return names;
}

/** True once a block body drag has crossed the horizontal or vertical drag threshold. */
export function isMoveDragActive(drag: DragState | null, moveExtra: MoveExtra | null): boolean {
  return (
    drag !== null &&
    drag.kind === 'move' &&
    (drag.moved ||
      (moveExtra !== null && Math.abs(moveExtra.y - moveExtra.startY) >= DRAG_THRESHOLD_PX))
  );
}

/** Horizontal free-drag shift in pixels, clamped at the scene start (0). */
export function computeFreeShiftPx(
  drag: DragState | null,
  movedAny: boolean,
  pxPerQuarter: number
): number {
  return drag && movedAny
    ? Math.max(drag.deltaPx, -quartersToPx(drag.base.worldStart, pxPerQuarter))
    : 0;
}

/** Compute an object block's live pixel box (start & width) accounting for active drags or shared edges. */
export function computeBlockGeometry(item: PlacedRowObject, ctx: LiveGeometryContext): Geometry {
  const { drag, live, movedAny, freeShiftPx, shared, sharedEdge, pxPerQuarter } = ctx;
  const base = (() => {
    if (drag && drag.kind === 'move' && movedAny && item.chain.some((l) => l.id === drag.id)) {
      let start = 0;
      for (let index = item.chain.length - 1; index >= 0; index -= 1) {
        const link = item.chain[index];
        start +=
          quartersToPx(link.data.timeSpan.start, pxPerQuarter) +
          (link.id === drag.id ? freeShiftPx : 0);
      }
      const width = quartersToPx(item.chain[0].data.timeSpan.duration, pxPerQuarter);
      return { left: start, width };
    }
    const chain =
      drag && live && drag.kind !== 'move' && item.chain.some((link) => link.id === drag.id)
        ? item.chain.map((link) =>
            link.id === drag.id
              ? {
                  ...link,
                  data: {
                    ...link.data,
                    timeSpan: { start: live.start, duration: live.duration },
                  },
                }
              : link
          )
        : item.chain;
    const { start } = chainPlacement(chain);
    const { duration } = chain[0].data.timeSpan;
    return {
      left: quartersToPx(start, pxPerQuarter),
      width: quartersToPx(duration, pxPerQuarter),
    };
  })();
  if (shared && sharedEdge) {
    if (item.key === shared.leftId) {
      const width = quartersToPx(subtractRational(sharedEdge, item.world), pxPerQuarter);
      return { ...base, width };
    }
    if (item.key === shared.rightId) {
      const left = quartersToPx(sharedEdge, pxPerQuarter);
      const width = quartersToPx(subtractRational(shared.rightEnd, sharedEdge), pxPerQuarter);
      return { left, width };
    }
  }
  return base;
}

/** Return the furthest right edge (pixels) among all placed objects under current live drags. */
export function computeLiveEndPx(
  placed: ReadonlyMap<string, PlacedRowObject>,
  ctx: LiveGeometryContext
): number {
  let maxEnd = 0;
  for (const item of placed.values()) {
    const g = computeBlockGeometry(item, ctx);
    maxEnd = Math.max(maxEnd, g.left + g.width);
  }
  return maxEnd;
}
