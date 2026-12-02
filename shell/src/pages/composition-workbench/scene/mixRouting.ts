import type { StoredDataBlock } from '../dataBlocks/registry';
import { collectionDataOf, sceneDataOf, trackDataOf } from './sceneTypes';

export interface BusMixState {
  id: string;
  kind: 'collection' | 'track';
  muted: boolean;
  inheritedMute: boolean;
  effectiveMuted: boolean;
  solo: boolean;
  /** True when an ancestor Collection is soloed (so this entire bus/track is soloed by inheritance). */
  inheritedSolo: boolean;
  /** True on a Collection when a descendant Track/Collection is soloed (Group Bus passes audio through). */
  passThroughSolo: boolean;
  audible: boolean;
}

export interface SceneMixRouting {
  anySolo: boolean;
  masterMuted: boolean;
  buses: ReadonlyMap<string, BusMixState>;
}

/**
 * Computes nested Collection/Track solo and mute routing for a scene:
 * - Solo is additive; soloing a Collection solos its entire subtree (`inheritedSolo = true`).
 * - Soloing a Track passes through all ancestor Group Buses (`passThroughSolo = true`).
 * - Explicit mute on a bus or an ancestor Collection overrides solo (`audible = false`).
 */
export function computeSceneMixRouting(
  blocks: readonly StoredDataBlock[],
  sceneId: string
): SceneMixRouting {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const scene = sceneDataOf(byId.get(sceneId));
  const rootId = scene?.rootCollectionRef?.id ?? null;
  const masterMuted = scene?.masterMute ?? false;
  const buses = new Map<string, BusMixState>();

  if (!rootId) {
    return { anySolo: false, masterMuted, buses };
  }

  const parentCollection = new Map<string, string | null>();
  const childCollections = new Map<string, string[]>();
  const childTracks = new Map<string, string[]>();
  const visibleCollections: string[] = [];
  const visibleTracks: string[] = [];
  const visitedCols = new Set<string>();

  const walk = (colId: string, parentColId: string | null) => {
    if (visitedCols.has(colId)) {
      return;
    }
    const col = collectionDataOf(byId.get(colId));
    if (!col) {
      return;
    }
    visitedCols.add(colId);
    parentCollection.set(colId, parentColId);
    if (colId !== rootId) {
      visibleCollections.push(colId);
    }
    const subCols: string[] = [];
    const subTracks: string[] = [];
    for (const member of col.memberRefs) {
      const block = byId.get(member.id);
      if (!block) {
        continue;
      }
      if (collectionDataOf(block)) {
        subCols.push(block.id);
        walk(block.id, colId);
      } else if (trackDataOf(block)) {
        if (!parentCollection.has(block.id)) {
          parentCollection.set(block.id, colId);
          visibleTracks.push(block.id);
        }
        subTracks.push(block.id);
      }
    }
    childCollections.set(colId, subCols);
    childTracks.set(colId, subTracks);
  };

  walk(rootId, null);

  let anySolo = false;
  for (const colId of visibleCollections) {
    if (collectionDataOf(byId.get(colId))?.solo) {
      anySolo = true;
    }
  }
  // A soloed return track isolates among returns only (the audio graph's return solo, W-134): it never
  // silences the other tracks.
  for (const trackId of visibleTracks) {
    const track = trackDataOf(byId.get(trackId));
    if (track?.solo && track.isReturn !== true) {
      anySolo = true;
    }
  }

  const hasMutedAncestor = (busId: string): boolean => {
    let cursor = parentCollection.get(busId) ?? null;
    const seen = new Set<string>();
    while (cursor !== null) {
      if (seen.has(cursor)) {
        break;
      }
      seen.add(cursor);
      if (collectionDataOf(byId.get(cursor))?.mute) {
        return true;
      }
      cursor = parentCollection.get(cursor) ?? null;
    }
    return false;
  };

  const hasSoloAncestor = (busId: string): boolean => {
    let cursor = parentCollection.get(busId) ?? null;
    const seen = new Set<string>();
    while (cursor !== null) {
      if (seen.has(cursor)) {
        break;
      }
      seen.add(cursor);
      if (cursor !== rootId && collectionDataOf(byId.get(cursor))?.solo) {
        return true;
      }
      cursor = parentCollection.get(cursor) ?? null;
    }
    return false;
  };

  const descendantSoloMemo = new Map<string, boolean>();
  const hasSoloDescendant = (colId: string, stack = new Set<string>()): boolean => {
    if (descendantSoloMemo.has(colId)) {
      return descendantSoloMemo.get(colId)!;
    }
    if (stack.has(colId)) {
      return false;
    }
    stack.add(colId);
    for (const trackId of childTracks.get(colId) ?? []) {
      if (trackDataOf(byId.get(trackId))?.solo) {
        descendantSoloMemo.set(colId, true);
        return true;
      }
    }
    for (const subId of childCollections.get(colId) ?? []) {
      if (collectionDataOf(byId.get(subId))?.solo || hasSoloDescendant(subId, stack)) {
        descendantSoloMemo.set(colId, true);
        return true;
      }
    }
    descendantSoloMemo.set(colId, false);
    return false;
  };

  for (const colId of visibleCollections) {
    const col = collectionDataOf(byId.get(colId))!;
    const muted = col.mute;
    const solo = col.solo ?? false;
    const ancMute = hasMutedAncestor(colId);
    const ancSolo = hasSoloAncestor(colId);
    const descSolo = hasSoloDescendant(colId);
    const inheritedSolo = !solo && ancSolo;
    const passThroughSolo = !solo && !ancSolo && descSolo;
    const soloMuted = anySolo && !solo && !ancSolo && !descSolo;
    const inheritedMute = ancMute || soloMuted;
    const effectiveMuted = muted || inheritedMute;
    buses.set(colId, {
      id: colId,
      kind: 'collection',
      muted,
      inheritedMute,
      effectiveMuted,
      solo,
      inheritedSolo,
      passThroughSolo,
      audible: !masterMuted && !effectiveMuted,
    });
  }

  for (const trackId of visibleTracks) {
    const track = trackDataOf(byId.get(trackId))!;
    const muted = track.mute;
    const solo = track.solo ?? false;
    const ancMute = hasMutedAncestor(trackId);
    const ancSolo = hasSoloAncestor(trackId);
    const inheritedSolo = !solo && ancSolo;
    const soloMuted = anySolo && !solo && !ancSolo;
    const inheritedMute = ancMute || soloMuted;
    const effectiveMuted = muted || inheritedMute;
    buses.set(trackId, {
      id: trackId,
      kind: 'track',
      muted,
      inheritedMute,
      effectiveMuted,
      solo,
      inheritedSolo,
      passThroughSolo: false,
      audible: !masterMuted && !effectiveMuted,
    });
  }

  return { anySolo, masterMuted, buses };
}
