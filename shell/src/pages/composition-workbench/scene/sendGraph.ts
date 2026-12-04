import type { SendConfig } from '../audio/audioSchema';
import type { StoredDataBlock } from '../dataBlocks/registry';
import {
  collectionDataOf,
  sceneDataOf,
  trackDataOf,
  type CollectionData,
  type TrackData,
} from './sceneTypes';

/**
 * Return tracks and send checks (workbench M4e). Pure, and it imports no ops module, so `sceneOps` can
 * use it. A send's `targetBusId` is a track id: any track in the same scene (or a group).
 */

type Blocks = readonly StoredDataBlock[];

/** The `isReturn` tracks listed by the scene's root collection, in stored order. */
export function returnTracksOf(blocks: Blocks, sceneId: string): StoredDataBlock[] {
  const rootId = sceneDataOf(blocks.find((block) => block.id === sceneId))?.rootCollectionRef?.id;
  const root = collectionDataOf(blocks.find((block) => block.id === rootId));
  if (!root) {
    return [];
  }
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const out: StoredDataBlock[] = [];
  for (const member of root.memberRefs) {
    const block = byId.get(member.id);
    if (block && trackDataOf(block)?.isReturn === true) {
      out.push(block);
    }
  }
  return out;
}

/** Ids of every block reachable from `rootId` through `memberRefs`, the root included. */
function reachableFrom(byId: ReadonlyMap<string, StoredDataBlock>, rootId: string): Set<string> {
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    for (const member of collectionDataOf(byId.get(id))?.memberRefs ?? []) {
      stack.push(member.id);
    }
  }
  return seen;
}

/**
 * Why `sends` may not be written on `sourceId`, or null. Only sends that are NEW on the source are
 * checked (a gain edit never re-judges an old send). Refused: a send to itself, a target that is not a
 * track or group of the same scene, and a loop. The graph edges are the sends plus each child's routing
 * into its parent group, so a track sending to a group that contains it is not a loop, but A to B and B to
 * A is, and so is a group sending to a track inside it.
 */
export function checkSendTargets(
  blocks: Blocks,
  sourceId: string,
  sends: readonly SendConfig[]
): string | null {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  let members: Set<string> | null = null;
  let rootId: string | null = null;
  for (const block of blocks) {
    const root = sceneDataOf(block)?.rootCollectionRef?.id;
    if (root !== undefined && reachableFrom(byId, root).has(sourceId)) {
      members = reachableFrom(byId, root);
      rootId = root;
      break;
    }
  }
  if (members === null) {
    return null; // not in any scene: nothing to judge
  }
  const sourceBlock = byId.get(sourceId);
  const oldTargets = new Set(
    (trackDataOf(sourceBlock) ?? collectionDataOf(sourceBlock))?.sends?.map((s) => s.targetBusId)
  );
  const added = sends.map((send) => send.targetBusId).filter((target) => !oldTargets.has(target));
  if (added.length === 0) {
    return null;
  }
  const edges = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => edges.set(from, [...(edges.get(from) ?? []), to]);
  for (const id of members) {
    const block = byId.get(id);
    const data = trackDataOf(block) ?? collectionDataOf(block);
    const list = id === sourceId ? sends : (data?.sends ?? []);
    for (const send of list) {
      addEdge(id, send.targetBusId);
    }
    const collection = collectionDataOf(block);
    if (collection && id !== rootId) {
      for (const member of collection.memberRefs) {
        addEdge(member.id, id);
      }
    }
  }
  for (const target of added) {
    if (target === sourceId) {
      return 'A track cannot send to itself.';
    }
    const targetBlock = byId.get(target);
    const valid =
      members.has(target) &&
      target !== rootId &&
      (trackDataOf(targetBlock) !== null || collectionDataOf(targetBlock) !== null);
    if (!valid) {
      return 'That send target is not a track in this scene.';
    }
    const seen = new Set<string>();
    const stack = [target];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (id === sourceId) {
        return 'That send would loop back to the track it comes from.';
      }
      if (!seen.has(id)) {
        seen.add(id);
        stack.push(...(edges.get(id) ?? []));
      }
    }
  }
  return null;
}

/**
 * Why moving `movedId` (a track or group) into the group `collectionId` would close a loop, or null. The
 * edges are the sends plus each child's routing into its parent group, with the move already applied, so
 * a group that sends to a track cannot take that track in. A scene's root collection is no group.
 */
export function checkMoveLoop(
  blocks: Blocks,
  movedId: string,
  collectionId: string
): string | null {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const rootId = blocks
    .map((block) => sceneDataOf(block)?.rootCollectionRef?.id)
    .find((root) => root !== undefined && reachableFrom(byId, root).has(collectionId));
  if (rootId === undefined || rootId === collectionId) {
    return null;
  }
  const edges = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => edges.set(from, [...(edges.get(from) ?? []), to]);
  for (const id of reachableFrom(byId, rootId)) {
    const block = byId.get(id);
    for (const send of (trackDataOf(block) ?? collectionDataOf(block))?.sends ?? []) {
      addEdge(id, send.targetBusId);
    }
    const collection = collectionDataOf(block);
    if (collection && id !== rootId) {
      for (const member of collection.memberRefs) {
        if (member.id !== movedId) {
          addEdge(member.id, id);
        }
      }
    }
  }
  addEdge(movedId, collectionId);
  const seen = new Set<string>();
  const stack = [collectionId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === movedId) {
      return 'That send would loop back to the track it comes from.';
    }
    if (!seen.has(id)) {
      seen.add(id);
      stack.push(...(edges.get(id) ?? []));
    }
  }
  return null;
}

/** Removes any send entries targeting one of `removedIds` from every track and collection. */
export function stripSendsTo(blocks: Blocks, removedIds: ReadonlySet<string>): StoredDataBlock[] {
  if (removedIds.size === 0) {
    return blocks as StoredDataBlock[];
  }
  return blocks.map((block): StoredDataBlock => {
    if (block.payload.kind !== 'record') {
      return block;
    }
    const track = trackDataOf(block);
    if (track?.sends?.some((s) => removedIds.has(s.targetBusId))) {
      const nextSends = track.sends.filter((s) => !removedIds.has(s.targetBusId));
      const { sends: _removed, ...rest } = track;
      const nextData: TrackData = nextSends.length === 0 ? rest : { ...rest, sends: nextSends };
      return { ...block, payload: { kind: 'record', data: nextData } } as StoredDataBlock;
    }
    const col = collectionDataOf(block);
    if (col?.sends?.some((s) => removedIds.has(s.targetBusId))) {
      const nextSends = col.sends.filter((s) => !removedIds.has(s.targetBusId));
      const { sends: _removed, ...rest } = col;
      const nextData: CollectionData =
        nextSends.length === 0 ? rest : { ...rest, sends: nextSends };
      return { ...block, payload: { kind: 'record', data: nextData } } as StoredDataBlock;
    }
    return block;
  });
}
