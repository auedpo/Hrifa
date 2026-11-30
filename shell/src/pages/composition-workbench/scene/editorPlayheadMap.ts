import type { StoredDataBlock } from "../dataBlocks/registry";
import { rationalToNumber } from "../musicalTime";
import {
  chainPlacement,
  collectionDataOf,
  objectChain,
  objectDataOf,
  resolvedObjectFields,
  sceneDataOf,
  trackDataOf,
  type ObjectData,
} from "./sceneTypes";

const EPSILON = 1e-9;

export interface PlacedObjectContext {
  objectId: string;
  startQ: number;
  durationQ: number;
  contentOffsetQ: number;
  mapping: ObjectData["mapping"];
  cycleLengthQ: number;
}

function positiveMod(value: number, modulus: number): number {
  const m = ((value % modulus) + modulus) % modulus;
  return Math.abs(m - modulus) < EPSILON ? 0 : m;
}

/**
 * Collects every placed Object in `activeSceneId` whose effective `primaryDataRef` points to
 * `dataBlockId` (including Aliases via `resolvedObjectFields`), in scene traversal order.
 */
export function placementsForDataBlock(
  blocks: readonly StoredDataBlock[],
  activeSceneId: string | null,
  dataBlockId: string,
  cycleLengthByObjectId?: Readonly<Record<string, { cycleLengthQ?: number | null }>>,
  fallbackCycleLengthQ?: number,
): PlacedObjectContext[] {
  if (!activeSceneId) {
    return [];
  }
  const byId = new Map<string, StoredDataBlock>();
  const objectsOfTrack = new Map<string, string[]>();
  for (const block of blocks) {
    byId.set(block.id, block);
    const trackId = objectDataOf(block)?.trackRef?.id;
    if (trackId !== undefined) {
      const list = objectsOfTrack.get(trackId);
      if (list) {
        list.push(block.id);
      } else {
        objectsOfTrack.set(trackId, [block.id]);
      }
    }
  }

  const scene = sceneDataOf(byId.get(activeSceneId));
  if (!scene || scene.rootCollectionRef === null) {
    return [];
  }

  const seenCollections = new Set<string>();
  const seenTracks = new Set<string>();
  const seenObjects = new Set<string>();
  const placements: PlacedObjectContext[] = [];

  const walk = (id: string) => {
    const block = byId.get(id);
    if (!block) {
      return;
    }
    const track = trackDataOf(block);
    if (track) {
      if (seenTracks.has(id)) {
        return;
      }
      seenTracks.add(id);
      for (const objectId of objectsOfTrack.get(id) ?? []) {
        walk(objectId);
      }
      return;
    }
    const collection = collectionDataOf(block);
    if (collection) {
      if (seenCollections.has(id)) {
        return;
      }
      seenCollections.add(id);
      for (const ref of collection.memberRefs) {
        walk(ref.id);
      }
      return;
    }
    const object = objectDataOf(block);
    if (!object || seenObjects.has(id)) {
      return;
    }
    seenObjects.add(id);

    const { effective } = resolvedObjectFields(object, byId);
    if (effective.primaryDataRef?.id !== dataBlockId) {
      return;
    }
    const chain = objectChain(byId, block.id);
    if (chain === null) {
      return;
    }
    const startQ = rationalToNumber(chainPlacement(chain).start);
    const durationQ = rationalToNumber(object.timeSpan.duration);
    const contentOffsetQ = rationalToNumber(object.contentOffset);
    const evaluatedCycleQ = cycleLengthByObjectId?.[block.id]?.cycleLengthQ;
    const cycleLengthQ =
      typeof evaluatedCycleQ === "number" && Number.isFinite(evaluatedCycleQ) && evaluatedCycleQ > 0
        ? evaluatedCycleQ
        : typeof fallbackCycleLengthQ === "number" &&
            Number.isFinite(fallbackCycleLengthQ) &&
            fallbackCycleLengthQ > 0
          ? fallbackCycleLengthQ
          : durationQ;

    placements.push({
      objectId: block.id,
      startQ,
      durationQ,
      contentOffsetQ,
      mapping: effective.mapping,
      cycleLengthQ,
    });
  };

  walk(scene.rootCollectionRef.id);
  return placements;
}

/**
 * Maps an Arranger world quarter-note position into a placed Object's local data-block quarters,
 * or `undefined` when the Arranger playhead is outside the Object's `[start, start + duration)` span.
 */
export function worldToLocalQuarters(
  worldQ: number,
  placement: PlacedObjectContext,
): number | undefined {
  if (
    !Number.isFinite(worldQ) ||
    placement.durationQ <= 0 ||
    worldQ < placement.startQ - EPSILON ||
    worldQ >= placement.startQ + placement.durationQ - EPSILON
  ) {
    return undefined;
  }
  const rel = Math.max(0, worldQ - placement.startQ);
  if (placement.mapping === "stretch") {
    if (placement.cycleLengthQ <= 0) {
      return undefined;
    }
    return (rel / placement.durationQ) * placement.cycleLengthQ;
  }
  if (placement.mapping === "one-shot") {
    const localQ = rel + placement.contentOffsetQ;
    return localQ < -EPSILON ? undefined : Math.max(0, localQ);
  }
  if (placement.cycleLengthQ <= 0) {
    return undefined;
  }
  return positiveMod(rel + placement.contentOffsetQ, placement.cycleLengthQ);
}

/**
 * Inverse-maps a local data-block ruler position back to Arranger world quarters inside `placement`.
 * For looped Objects, keeps the seek inside the tile containing `currentWorldQ` when active.
 */
export function localToWorldQuarters(
  localQ: number,
  placement: PlacedObjectContext,
  currentWorldQ?: number,
): number {
  const local = Math.max(0, Number.isFinite(localQ) ? localQ : 0);
  const startQ = Math.max(0, placement.startQ);
  const endQ = Math.max(startQ, placement.startQ + placement.durationQ);
  const clampToSpan = (q: number) => Math.max(0, Math.max(startQ, Math.min(endQ, q)));

  if (placement.mapping === "stretch") {
    if (placement.cycleLengthQ <= 0 || placement.durationQ <= 0) {
      return startQ;
    }
    return clampToSpan(placement.startQ + (local / placement.cycleLengthQ) * placement.durationQ);
  }
  if (placement.mapping === "one-shot") {
    return clampToSpan(placement.startQ + (local - placement.contentOffsetQ));
  }
  if (placement.cycleLengthQ <= 0) {
    return startQ;
  }
  const c = placement.cycleLengthQ;
  const offsetMod = positiveMod(placement.contentOffsetQ, c);
  const anchor = placement.startQ - offsetMod;
  const localMod = positiveMod(local, c);

  if (
    currentWorldQ !== undefined &&
    Number.isFinite(currentWorldQ) &&
    currentWorldQ >= placement.startQ - EPSILON &&
    currentWorldQ < placement.startQ + placement.durationQ - EPSILON
  ) {
    const tile = Math.floor((currentWorldQ - anchor) / c + EPSILON);
    const sameTile = anchor + tile * c + localMod;
    if (
      sameTile >= placement.startQ - EPSILON &&
      sameTile < placement.startQ + placement.durationQ
    ) {
      return clampToSpan(sameTile);
    }
    const nextTile = anchor + (tile + 1) * c + localMod;
    if (
      nextTile >= placement.startQ - EPSILON &&
      nextTile < placement.startQ + placement.durationQ
    ) {
      return clampToSpan(nextTile);
    }
    const prevTile = anchor + (tile - 1) * c + localMod;
    if (
      prevTile >= placement.startQ - EPSILON &&
      prevTile < placement.startQ + placement.durationQ
    ) {
      return clampToSpan(prevTile);
    }
  }

  const firstTile = Math.ceil((placement.startQ - anchor - localMod - EPSILON) / c);
  return clampToSpan(anchor + firstTile * c + localMod);
}

/**
 * Option A playhead resolver: if `selectedId` names a placed Object in `placements`, strictly
 * anchor to that Object (returns `undefined` while Arranger is elsewhere). Otherwise (Desk-opened
 * fallback), follow whichever placement is currently under `worldQ`.
 */
export function resolveEditorPlayhead(
  worldQ: number,
  placements: readonly PlacedObjectContext[],
  selectedId: string | null,
): number | undefined {
  if (selectedId !== null) {
    const anchored = placements.find((p) => p.objectId === selectedId);
    if (anchored) {
      return worldToLocalQuarters(worldQ, anchored);
    }
  }
  for (const placement of placements) {
    const localQ = worldToLocalQuarters(worldQ, placement);
    if (localQ !== undefined) {
      return localQ;
    }
  }
  return undefined;
}

/**
 * Option A seek resolver: maps local editor ruler quarters back to Arranger world quarters on the
 * selected Object, or on the currently playing / first placement when opened from the Desk.
 */
export function resolveEditorSeek(
  localQ: number,
  placements: readonly PlacedObjectContext[],
  selectedId: string | null,
  currentWorldQ?: number,
): number | undefined {
  if (placements.length === 0) {
    return undefined;
  }
  if (selectedId !== null) {
    const anchored = placements.find((p) => p.objectId === selectedId);
    if (anchored) {
      return localToWorldQuarters(localQ, anchored, currentWorldQ);
    }
  }
  const active =
    currentWorldQ !== undefined
      ? placements.find((p) => worldToLocalQuarters(currentWorldQ, p) !== undefined)
      : undefined;
  return localToWorldQuarters(localQ, active ?? placements[0], currentWorldQ);
}
