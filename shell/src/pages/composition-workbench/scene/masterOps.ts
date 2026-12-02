import { validateInsertFxList, type InsertFxSlot } from '../audio/audioSchema';
import { done, fail, mapData, update, type Blocks, type SceneOpResult } from './sceneOps';
import { sceneDataOf, type SceneData } from './sceneTypes';

/** The master bus's Insert FX chain (absent on the scene means none). */
export function readMasterInserts(blocks: Blocks, sceneId: string): InsertFxSlot[] {
  return sceneDataOf(blocks.find((candidate) => candidate.id === sceneId))?.masterInserts ?? [];
}

export function setMasterInserts(
  blocks: Blocks,
  sceneId: string,
  inserts: InsertFxSlot[]
): SceneOpResult {
  const error = validateInsertFxList(inserts);
  if (error) {
    return fail(error);
  }
  if (!sceneDataOf(blocks.find((candidate) => candidate.id === sceneId))) {
    return fail('Select a scene first.');
  }
  return done(
    update(blocks, sceneId, (target) =>
      mapData<SceneData>(target, (data) => ({ ...data, masterInserts: inserts }))
    )
  );
}

export function updateMasterInsertsInList(
  blocks: Blocks,
  sceneId: string,
  updater: (current: InsertFxSlot[]) => InsertFxSlot[]
): SceneOpResult {
  return setMasterInserts(blocks, sceneId, updater(readMasterInserts(blocks, sceneId)));
}
