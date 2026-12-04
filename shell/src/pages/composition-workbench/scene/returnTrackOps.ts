import type { StoredDataBlock } from '../dataBlocks/registry';
import { rational } from '../musicalTime';
import {
  collectionOf,
  done,
  fail,
  mapData,
  ref,
  update,
  type Blocks,
  type OpEnv,
  type SceneOpResult,
} from './sceneOps';
import {
  collectionDataOf,
  createBlankTrack,
  sceneDataOf,
  trackDataOf,
  validateTrackData,
  type CollectionData,
  type ReturnBusData,
  type TrackData,
} from './sceneTypes';
import { returnTracksOf, stripSendsTo } from './sendGraph';

/**
 * Return tracks are Tracks with `isReturn: true` in the scene's root collection (workbench M4e). These
 * ops keep the old return-bus names so the Mixer panel code stays thin; the ids are now Track ids.
 */

export { returnTracksOf };

/** The Mixer's view of a return track (id = the Track id). */
export function returnBusOf(block: StoredDataBlock): ReturnBusData {
  const track = trackDataOf(block);
  const bus: ReturnBusData = { id: block.id, name: block.name };
  if (track?.color !== undefined) {
    bus.color = track.color;
  }
  if (track?.gainDb !== undefined) {
    bus.gainDb = track.gainDb;
  }
  if (track?.pan !== undefined) {
    bus.pan = track.pan;
  }
  bus.mute = track?.mute ?? false;
  if (track?.solo !== undefined) {
    bus.solo = track.solo;
  }
  if (track?.inserts !== undefined) {
    bus.inserts = track.inserts;
  }
  return bus;
}

export function returnBusesOf(blocks: Blocks, sceneId: string): ReturnBusData[] {
  return returnTracksOf(blocks, sceneId).map(returnBusOf);
}

export function addReturnBus(
  blocks: Blocks,
  env: OpEnv,
  sceneId: string,
  name?: string
): SceneOpResult {
  const scene = sceneDataOf(blocks.find((candidate) => candidate.id === sceneId));
  const rootId = scene?.rootCollectionRef?.id;
  if (!scene || !rootId || !collectionDataOf(blocks.find((block) => block.id === rootId))) {
    return fail('Select a scene first.');
  }
  const id = `ret-${env.newId()}`;
  const label = (name?.trim() || `Return ${returnTracksOf(blocks, sceneId).length + 1}`).trim();
  const track = createBlankTrack({ id, name: label, createdAt: env.now, length: rational(4) });
  const data: TrackData = {
    mute: false,
    isReturn: true,
    color: 'blue',
    gainDb: 0,
    pan: 0,
    solo: false,
    inserts: [],
  };
  const next = [
    ...update(blocks, rootId, (block) =>
      mapData<CollectionData>(block, (col) => ({
        ...col,
        memberRefs: [...col.memberRefs, ref(id)],
      }))
    ),
    mapData<TrackData>(track, () => data),
  ];
  return done(next, [id]);
}

/** Edits a return track's mix fields (and name) through the Track data. */
export function updateReturnBus(
  blocks: Blocks,
  sceneId: string,
  returnId: string,
  patch: Partial<ReturnBusData>
): SceneOpResult {
  const block = returnTracksOf(blocks, sceneId).find((candidate) => candidate.id === returnId);
  if (!block) {
    return fail('Return bus not found.');
  }
  const { id: _id, name, reverbPreset: _preset, ...fields } = patch;
  const data = { ...(trackDataOf(block) as TrackData), ...fields };
  const err = validateTrackData(data);
  if (err) {
    return fail(err);
  }
  if (name !== undefined && name.trim() === '') {
    return fail('Each return bus requires an id and name.');
  }
  return done(
    update(blocks, returnId, (target) => ({
      ...mapData<TrackData>(target, () => data),
      ...(name === undefined ? {} : { name }),
    }))
  );
}

/** Deletes a return track, removes it from the root listing, and strips all sends targeting it. */
export function removeReturnBus(blocks: Blocks, sceneId: string, returnId: string): SceneOpResult {
  const rootId = sceneDataOf(blocks.find((block) => block.id === sceneId))?.rootCollectionRef?.id;
  if (!rootId || !returnTracksOf(blocks, sceneId).some((block) => block.id === returnId)) {
    return fail('Return bus not found.');
  }
  const withoutReturn = update(blocks, rootId, (block) =>
    mapData<CollectionData>(block, (col) => ({
      ...col,
      memberRefs: col.memberRefs.filter((member) => member.id !== returnId),
    }))
  ).filter((block) => block.id !== returnId);
  return done(stripSendsTo(withoutReturn, new Set([returnId])));
}

/** Why a track cannot become (or stop being) a return track, or null. Pure and cheap: setTrackReturn uses it too. */
export function returnToggleReason(blocks: Blocks, trackId: string): string | null {
  const block = blocks.find((candidate) => candidate.id === trackId);
  if (!trackDataOf(block)) {
    return 'Only a track can be a return track.';
  }
  const parent = collectionOf(blocks, trackId);
  const isRoot = parent
    ? blocks.some((candidate) => sceneDataOf(candidate)?.rootCollectionRef?.id === parent.id)
    : false;
  return isRoot ? null : 'Move the track out of its group first.';
}

/**
 * Turns a track into a return track or back. Only a track listed directly by a scene's root collection
 * may change; turning it off keeps every send that targets it.
 */
export function setTrackReturn(blocks: Blocks, trackId: string, on: boolean): SceneOpResult {
  const reason = returnToggleReason(blocks, trackId);
  if (reason !== null) {
    return fail(reason);
  }
  return done(
    update(blocks, trackId, (target) =>
      mapData<TrackData>(target, (data) => {
        const { isReturn: _removed, ...rest } = data;
        return on ? { ...rest, isReturn: true } : rest;
      })
    )
  );
}
