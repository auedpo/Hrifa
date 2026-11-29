import { useMemo } from 'react';
import { useDataBlockOps } from '../dataBlockOps';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { newDataBlockId, useDesk } from '../desk';
import { recordGroup } from '../history';
import { outlinerRows } from '../scene/outlinerRows';
import { deleteSelected, type SceneOpResult } from '../scene/sceneOps';
import { useSceneSession } from '../scene/sceneSession';
import { isLibraryObject, sceneDataOf } from '../scene/sceneTypes';

export const NO_DESK = 'The desk is not accepting changes right now.';

export function newSceneEnv() {
  return { newId: newDataBlockId, now: new Date().toISOString() };
}

/** The shared state of both panels: the scene, its rows, the selection and the one apply. */
export function useSceneEditor() {
  const desk = useDesk();
  const ops = useDataBlockOps();
  const [session, updateSession] = useSceneSession();
  const blocks = desk.allDataBlocks;
  const { latestDataBlockList, applyDataBlockList } = desk;
  const scenes = useMemo(() => blocks.filter((block) => sceneDataOf(block)), [blocks]);
  const scene = scenes.find((block) => block.id === session.activeSceneId) ?? null;
  const rows = useMemo(() => (scene ? outlinerRows(blocks, scene.id) : []), [blocks, scene]);
  const selectedRow = rows.find((row) => row.id === session.selectedId) ?? null;
  const selected = selectedRow
    ? blocks.find((block) => block.id === selectedRow.id)
    : session.selectedId !== null && isLibraryObject(blocks, session.selectedId)
      ? blocks.find((block) => block.id === session.selectedId)
      : undefined;
  const writable = !desk.loading && !desk.locked;

  /** Runs an op on the LATEST list and applies the result as one undo step. */
  function commit(
    run: (list: readonly StoredDataBlock[]) => SceneOpResult,
    coalesceKey?: string
  ): SceneOpResult {
    const result = run(latestDataBlockList());
    if (!result.ok) {
      return result;
    }
    let accepted = true;
    recordGroup(
      () => {
        accepted = applyDataBlockList(
          result.blocks,
          coalesceKey === undefined ? undefined : { coalesce: true, coalesceKey }
        );
      },
      coalesceKey === undefined ? undefined : { coalesceKey }
    );
    return accepted ? result : { ok: false, error: NO_DESK };
  }

  /** Delete through the existing path, as one undo step. */
  function remove(id: string): SceneOpResult {
    const before = latestDataBlockList();
    const next = deleteSelected({ dataBlocks: before, instances: ops.project.instances }, id);
    let accepted = true;
    recordGroup(() => {
      accepted = applyDataBlockList(next.dataBlocks);
    });
    return accepted
      ? { ok: true, blocks: next.dataBlocks, created: [] }
      : { ok: false, error: NO_DESK };
  }

  return {
    blocks,
    scenes,
    scene,
    rows,
    selectedRow,
    selected,
    writable,
    session,
    updateSession,
    commit,
    remove,
    project: ops.project,
  };
}
