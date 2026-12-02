import { duplicateBlock, type StoredDataBlock } from '../dataBlocks/registry';
import { rational } from '../musicalTime';
import {
  addMember,
  collectionOf,
  copyModifiers,
  done,
  fail,
  mapData,
  objectsOnTrack,
  ref,
  targetCollection,
  uniqueName,
  update,
  type Blocks,
  type OpEnv,
  type SceneOpResult,
} from './sceneOps';
import {
  OBJECT_TYPE_ID,
  TRACK_TYPE_ID,
  collectionDataOf,
  createBlankObject,
  createBlankTrack,
  objectDataOf,
  sceneDataOf,
  trackDataOf,
  type CollectionData,
  type ObjectData,
  type TrackColor,
  type TrackData,
} from './sceneTypes';
import { checkMoveLoop } from './sendGraph';

/**
 * Track ops (TK1b-2, W-82), pure like `sceneOps`. A Collection lists Tracks and sub-collections; a Track
 * holds Objects only through `ObjectData.trackRef` (the one truth, never listed by the Track). Objects on
 * one Track may overlap, so nothing here clamps or searches for a free slot.
 */

/** A new Track at the end of the target collection (the scene's root when none is given). */
export function addTrack(
  blocks: Blocks,
  env: OpEnv,
  sceneId: string,
  collectionId: string | null
): SceneOpResult {
  const into = targetCollection(blocks, sceneId, collectionId);
  if (into === null) {
    return fail('That scene has no root collection.');
  }
  const id = env.newId();
  const created = createBlankTrack({
    id,
    name: uniqueName(blocks, TRACK_TYPE_ID, 'Track'),
    createdAt: env.now,
    length: rational(4),
  });
  return done(addMember(blocks, into, id).concat(created), [id]);
}

/** An Empty object on a Track. It is not listed by any collection: the Track reaches it. */
export function addEmptyOnTrack(blocks: Blocks, env: OpEnv, trackId: string): SceneOpResult {
  if (!trackDataOf(blocks.find((block) => block.id === trackId))) {
    return fail('Select a track to add an object to.');
  }
  const id = env.newId();
  const object = mapData<ObjectData>(
    createBlankObject({
      id,
      name: uniqueName(blocks, OBJECT_TYPE_ID, 'Empty'),
      createdAt: env.now,
      length: rational(4),
    }),
    (data) => ({ ...data, trackRef: ref(trackId) })
  );
  return done([...blocks, object], [id]);
}

/**
 * Puts an object on a Track: start, name, data and modifiers are kept, and
 * any direct listing in a collection (the old shape) is removed so it is reached only through the Track.
 * Overlap is allowed. Moving to the Track it is already on changes nothing.
 */
export function moveObjectToTrack(
  blocks: Blocks,
  objectId: string,
  trackId: string
): SceneOpResult {
  const data = objectDataOf(blocks.find((block) => block.id === objectId));
  if (!data) {
    return fail('Only an object can be moved onto a track.');
  }
  if (!trackDataOf(blocks.find((block) => block.id === trackId))) {
    return fail('Move it onto a track.');
  }
  if (data.trackRef?.id === trackId) {
    return done(blocks as StoredDataBlock[]);
  }
  return done(
    blocks.map((block) => {
      if (block.id === objectId) {
        return mapData<ObjectData>(block, (object) => ({ ...object, trackRef: ref(trackId) }));
      }
      return collectionDataOf(block)?.memberRefs.some((member) => member.id === objectId)
        ? mapData<CollectionData>(block, (collection) => ({
            ...collection,
            memberRefs: collection.memberRefs.filter((member) => member.id !== objectId),
          }))
        : block;
    })
  );
}

/** Moves a Track (with its objects, through `trackRef`) to the end of another collection's list. */
export function moveTrackToCollection(
  blocks: Blocks,
  trackId: string,
  collectionId: string
): SceneOpResult {
  if (!trackDataOf(blocks.find((block) => block.id === trackId))) {
    return fail('Only a track can be moved this way.');
  }
  if (!collectionDataOf(blocks.find((block) => block.id === collectionId))) {
    return fail('Move it into a collection.');
  }
  const intoGroup = !blocks.some(
    (block) => sceneDataOf(block)?.rootCollectionRef?.id === collectionId
  );
  if (intoGroup && trackDataOf(blocks.find((block) => block.id === trackId))?.isReturn === true) {
    return fail('Turn off Return first.');
  }
  const loop = checkMoveLoop(blocks, trackId, collectionId);
  if (loop !== null) {
    return fail(loop);
  }
  const without = blocks.map((block) =>
    collectionDataOf(block)?.memberRefs.some((member) => member.id === trackId)
      ? mapData<CollectionData>(block, (collection) => ({
          ...collection,
          memberRefs: collection.memberRefs.filter((member) => member.id !== trackId),
        }))
      : block
  );
  return done(addMember(without, collectionId, trackId));
}

export function setTrackMute(blocks: Blocks, trackId: string, mute: boolean): SceneOpResult {
  if (!trackDataOf(blocks.find((block) => block.id === trackId))) {
    return fail('Select a track first.');
  }
  return done(
    update(blocks, trackId, (block) => mapData<TrackData>(block, (data) => ({ ...data, mute })))
  );
}

/** Sets or clears a track's theme color (`null` picks neutral). */
export function setTrackColor(
  blocks: Blocks,
  trackId: string,
  color: TrackColor | null
): SceneOpResult {
  if (!trackDataOf(blocks.find((block) => block.id === trackId))) {
    return fail('Select a track first.');
  }
  return done(
    update(blocks, trackId, (block) => mapData<TrackData>(block, (data) => ({ ...data, color })))
  );
}

/**
 * Moves a Track or sub-collection to `toIndex` inside its collection's list (the index is clamped).
 * Staying where it is returns the same blocks.
 */
export function reorderMember(
  blocks: Blocks,
  collectionId: string,
  memberId: string,
  toIndex: number
): SceneOpResult {
  const collection = collectionDataOf(blocks.find((block) => block.id === collectionId));
  const member = blocks.find((block) => block.id === memberId);
  if (!collection) {
    return fail('Select a collection first.');
  }
  if (!trackDataOf(member) && !collectionDataOf(member)) {
    return fail('Only a track or a collection can be reordered.');
  }
  const from = collection.memberRefs.findIndex((entry) => entry.id === memberId);
  if (from < 0) {
    return fail('That collection does not list it.');
  }
  const to = Math.min(Math.max(Math.trunc(toIndex), 0), collection.memberRefs.length - 1);
  if (to === from) {
    return done(blocks as StoredDataBlock[]);
  }
  const memberRefs = [...collection.memberRefs];
  const [moved] = memberRefs.splice(from, 1);
  memberRefs.splice(to, 0, moved);
  return done(
    update(blocks, collectionId, (block) =>
      mapData<CollectionData>(block, (data) => ({ ...data, memberRefs }))
    )
  );
}

/**
 * Duplicate Track: a new Track right after the original in the same collection, holding a copy of every
 * object on it (same start, own data-block copy named "<name> (copy)", own modifier ids). A copied
 * object whose parent is also copied points at the parent's copy; a parent outside the Track stays.
 */
export function duplicateTrack(blocks: Blocks, env: OpEnv, trackId: string): SceneOpResult {
  const source = blocks.find((block) => block.id === trackId);
  if (!source || !trackDataOf(source)) {
    return fail('Select a track first.');
  }
  const holder = collectionOf(blocks, trackId);
  if (!holder) {
    return fail('That track is in no collection.');
  }
  const newTrackId = env.newId();
  const created = [newTrackId];
  const sourceIds = objectsOnTrack(blocks, trackId);
  const copyIds = new Map(sourceIds.map((id) => [id, env.newId()]));
  const list: StoredDataBlock[] = [...blocks];
  const copies: StoredDataBlock[] = [];
  for (const objectId of sourceIds) {
    const object = blocks.find((block) => block.id === objectId)!;
    const data = objectDataOf(object)!;
    const copyId = copyIds.get(objectId)!;
    created.push(copyId);
    const isAlias = data.sourceObjectRef != null;
    let primaryDataRef = isAlias ? null : data.primaryDataRef;
    const original =
      !isAlias && data.primaryDataRef
        ? blocks.find((block) => block.id === data.primaryDataRef?.id)
        : undefined;
    if (!isAlias && original) {
      const dataId = env.newId();
      const dataCopy = duplicateBlock(original, { id: dataId, createdAt: env.now });
      const name = uniqueName(list, original.typeId, `${original.name} (copy)`);
      const at = list.findIndex((block) => block.id === original.id);
      list.splice(at + 1, 0, { ...dataCopy, name });
      primaryDataRef = ref(dataId);
      created.push(dataId);
    } else if (!isAlias) {
      primaryDataRef = null;
    }
    copies.push(
      mapData<ObjectData>(
        {
          ...object,
          id: copyId,
          name: uniqueName(blocks, OBJECT_TYPE_ID, object.name),
          createdAt: env.now,
        },
        (entry) => ({
          ...entry,
          primaryDataRef,
          ...(isAlias && entry.sourceObjectRef
            ? { sourceObjectRef: { ...entry.sourceObjectRef } }
            : {}),
          trackRef: ref(newTrackId),
          parentRef:
            entry.parentRef && copyIds.has(entry.parentRef.id)
              ? ref(copyIds.get(entry.parentRef.id)!)
              : entry.parentRef,
          modifiers: isAlias ? [] : copyModifiers(env, entry.modifiers),
        })
      )
    );
  }
  const track: StoredDataBlock = {
    ...source,
    id: newTrackId,
    name: uniqueName(blocks, TRACK_TYPE_ID, source.name),
    createdAt: env.now,
  };
  const next = list.map((block) =>
    block.id === holder.id
      ? mapData<CollectionData>(block, (collection) => {
          const at = collection.memberRefs.findIndex((member) => member.id === trackId);
          const memberRefs = [...collection.memberRefs];
          memberRefs.splice(at + 1, 0, ref(newTrackId));
          return { ...collection, memberRefs };
        })
      : block
  );
  return done([...next, track, ...copies], created);
}

function isDescendantCollection(blocks: Blocks, ancestorId: string, candidateId: string): boolean {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const seen = new Set<string>();
  const stack = [ancestorId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (seen.has(cur)) {
      continue;
    }
    seen.add(cur);
    const col = collectionDataOf(byId.get(cur));
    if (!col) {
      continue;
    }
    for (const member of col.memberRefs) {
      if (member.id === candidateId) {
        return true;
      }
      if (collectionDataOf(byId.get(member.id))) {
        stack.push(member.id);
      }
    }
  }
  return false;
}

/**
 * Moves/reorders a Track or sub-Collection (`draggedId`) relative to `targetId` (`before` | `after`
 * sibling position in `targetId`'s parent Collection, or `into` when `targetId` is a Collection),
 * with cycle prevention for nested Collections.
 */
export function reorderMemberInScene(
  blocks: Blocks,
  draggedId: string,
  targetId: string,
  position: 'before' | 'after' | 'into'
): SceneOpResult {
  if (draggedId === targetId) {
    return done(blocks as StoredDataBlock[]);
  }
  const draggedBlock = blocks.find((b) => b.id === draggedId);
  const targetBlock = blocks.find((b) => b.id === targetId);
  if (!draggedBlock || (!trackDataOf(draggedBlock) && !collectionDataOf(draggedBlock))) {
    return fail('Only a track or collection can be reordered.');
  }
  if (!targetBlock || (!trackDataOf(targetBlock) && !collectionDataOf(targetBlock))) {
    return fail('Drop onto a track or collection.');
  }
  const destCollectionId =
    position === 'into'
      ? collectionDataOf(targetBlock)
        ? targetBlock.id
        : null
      : (collectionOf(blocks, targetId)?.id ?? null);
  if (!destCollectionId) {
    return fail('Target has no parent collection.');
  }
  if (
    collectionDataOf(draggedBlock) &&
    (draggedId === destCollectionId || isDescendantCollection(blocks, draggedId, destCollectionId))
  ) {
    return fail('Cannot move a collection into itself.');
  }

  // Remove `draggedId` from its current owning collection.
  const without = blocks.map((block) =>
    collectionDataOf(block)?.memberRefs.some((m) => m.id === draggedId)
      ? mapData<CollectionData>(block, (col) => ({
          ...col,
          memberRefs: col.memberRefs.filter((m) => m.id !== draggedId),
        }))
      : block
  );

  return done(
    update(without, destCollectionId, (block) =>
      mapData<CollectionData>(block, (col) => {
        if (col.memberRefs.some((m) => m.id === draggedId)) {
          return col;
        }
        const memberRefs = [...col.memberRefs];
        if (position === 'into') {
          memberRefs.push(ref(draggedId));
        } else {
          const targetIdx = memberRefs.findIndex((m) => m.id === targetId);
          const insertAt =
            targetIdx < 0 ? memberRefs.length : position === 'before' ? targetIdx : targetIdx + 1;
          memberRefs.splice(insertAt, 0, ref(draggedId));
        }
        return { ...col, memberRefs };
      })
    )
  );
}

/**
 * Reorders an Object before or after `targetObjectId` (also moving it onto `targetObjectId`'s Track
 * if they differ) in one undo step.
 */
export function reorderObjectInScene(
  blocks: Blocks,
  objectId: string,
  targetObjectId: string,
  position: 'before' | 'after'
): SceneOpResult {
  if (objectId === targetObjectId) {
    return done(blocks as StoredDataBlock[]);
  }
  const source = blocks.find((b) => b.id === objectId);
  const target = blocks.find((b) => b.id === targetObjectId);
  const sourceData = objectDataOf(source);
  const targetData = objectDataOf(target);
  if (!source || !sourceData || !target || !targetData) {
    return fail('Select two objects to reorder.');
  }

  const updatedSource: StoredDataBlock =
    sourceData.trackRef?.id === targetData.trackRef?.id
      ? source
      : mapData<ObjectData>(source, (data) => ({ ...data, trackRef: targetData.trackRef }));

  const remaining = blocks.filter((b) => b.id !== objectId);
  const targetIdx = remaining.findIndex((b) => b.id === targetObjectId);
  if (targetIdx < 0) {
    return done(blocks as StoredDataBlock[]);
  }
  const insertAt = position === 'before' ? targetIdx : targetIdx + 1;
  remaining.splice(insertAt, 0, updatedSource);
  return done(remaining);
}
