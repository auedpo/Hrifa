import { useMemo } from 'react';
import { useDataBlockOpsActions } from '../dataBlockOps';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { newDataBlockId, useDeskActions, useDeskSelector, useDeskStatus } from '../desk';
import { recordGroup } from '../history';
import { deleteSelected, type SceneOpResult } from '../scene/sceneOps';
import {
  useSceneSessionSelector,
  writeSceneSession,
  type SceneSession,
} from '../scene/sceneSession';
import { sceneDataOf } from '../scene/sceneTypes';
import {
  deriveSceneView,
  sameBlockList,
  sceneViewBlocks,
  scenesOf,
  type SceneView,
  type SceneViewKind,
  type SceneViewScope,
} from '../scene/sceneViews';

export const NO_DESK = 'The desk is not accepting changes right now.';

export function newSceneEnv() {
  return { newId: newDataBlockId, now: new Date().toISOString() };
}

const updateSession = (patch: Partial<SceneSession>) => writeSceneSession(patch);

/**
 * The scene panels' actions: `commit` and `remove` read the LATEST list at call time and the hook never
 * subscribes, so an action-only reader does not redraw on a desk or session change.
 */
export function useSceneActions() {
  const { latestDataBlockList, applyDataBlockList } = useDeskActions();
  const { latestProject } = useDataBlockOpsActions();
  return useMemo(() => {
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
      const next = deleteSelected(
        { dataBlocks: latestDataBlockList(), instances: latestProject().instances },
        id
      );
      let accepted = true;
      recordGroup(() => {
        accepted = applyDataBlockList(next.dataBlocks);
      });
      return accepted
        ? { ok: true, blocks: next.dataBlocks, created: [] }
        : { ok: false, error: NO_DESK };
    }

    return { commit, remove, updateSession };
  }, [latestDataBlockList, applyDataBlockList, latestProject]);
}

/** Whether the desk accepts changes; redraws only when that changes. */
export function useSceneWritable(): boolean {
  const { loading, locked } = useDeskStatus();
  return !loading && !locked;
}

/**
 * The scene, its rows and the selection for one panel kind (`sceneViews.ts`). Redraws only when a
 * block the panel shows, the active scene or the selection changes.
 */
export function useSceneView(
  kind: SceneViewKind,
  scope?: SceneViewScope
): SceneView & { selectedId: string | null } {
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const selectedId = useSceneSessionSelector((session) => session.selectedId);
  const blocks = useDeskSelector((snapshot) => {
    const view = sceneViewBlocks(kind, snapshot.allDataBlocks);
    return scope ? scope(view, selectedId) : view;
  }, sameBlockList);
  return useMemo(
    () => ({ ...deriveSceneView(blocks, activeSceneId, selectedId), selectedId }),
    [blocks, activeSceneId, selectedId]
  );
}

/**
 * The Mixer's view: the scene, collection and track records only (every mix field) and the selection.
 * A send level redraws it; a clip move, a Desk drop or a zoom does not.
 */
export function useMixerView() {
  const blocks = useDeskSelector(
    (snapshot) => sceneViewBlocks('mixer', snapshot.allDataBlocks),
    sameBlockList
  );
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const selectedId = useSceneSessionSelector((session) => session.selectedId);
  const scene = useMemo(
    () => scenesOf(blocks).find((block) => block.id === activeSceneId) ?? null,
    [blocks, activeSceneId]
  );
  return { blocks, scene, selectedId };
}

interface SelectionBlocks {
  scene: StoredDataBlock | null;
  block: StoredDataBlock | undefined;
}

function sameSelectionBlocks(a: SelectionBlocks, b: SelectionBlocks): boolean {
  return a.scene === b.scene && a.block === b.block;
}

/**
 * The active scene block and the selected block, whole (every mix field), for the Device chain.
 * Redraws only when one of those two blocks or the selection changes.
 */
export function useSelectionBlocks() {
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const selectedId = useSceneSessionSelector((session) => session.selectedId);
  const blocks = useDeskSelector(
    (snapshot): SelectionBlocks => ({
      scene:
        snapshot.allDataBlocks.find((block) => block.id === activeSceneId && sceneDataOf(block)) ??
        null,
      block: snapshot.allDataBlocks.find((block) => block.id === selectedId),
    }),
    sameSelectionBlocks
  );
  return { ...blocks, selectedId };
}
