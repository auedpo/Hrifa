import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { PlayheadSource } from '../../../components/PianoRoll';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { useDeskSelector } from '../desk';
import {
  placementsForDataBlock,
  resolveEditorPlayhead,
  resolveEditorSeek,
} from './editorPlayheadMap';
import {
  useOptionalSceneEvaluationSelector,
  useSharedStructuralBlocks,
  type SceneEvaluationContextValue,
} from './SceneEvaluationContext';
import { useSceneSessionSelector } from './sceneSession';

const NO_BLOCKS: readonly StoredDataBlock[] = [];

type CycleLengths = Record<string, { cycleLengthQ?: number | null }>;

/** Each object's evaluated cycle length only: a tempo change builds a new evaluation but leaves these as they were. */
function selectCycleLengths(value: SceneEvaluationContextValue | null): CycleLengths | undefined {
  const objects = value?.previewEvaluation?.objects;
  return objects
    ? Object.fromEntries(
        Object.entries(objects).map(([id, object]) => [id, { cycleLengthQ: object.cycleLengthQ }])
      )
    : undefined;
}

function sameCycleLengths(a: CycleLengths | undefined, b: CycleLengths | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && a[key].cycleLengthQ === b[key].cycleLengthQ)
  );
}

/**
 * Anchors a data-block editor's playhead and ruler seek to the currently selected Arranger Object
 * (falling back to any playing placement when opened from the Desk). Zero React renders per frame.
 */
export function useEditorPlayhead(
  dataBlockId: string,
  fallbackCycleLengthQ: number
): {
  playheadSource: PlayheadSource;
  isPlaying: boolean;
  onSeek: (localQuarters: number) => void;
} {
  const sharedBlocks = useSharedStructuralBlocks();
  // Inside the shared evaluation the scene's structural blocks are enough (placements read structure
  // only) and change only with the playable content; alone, read the desk list.
  const deskBlocks = useDeskSelector((snapshot) =>
    sharedBlocks ? NO_BLOCKS : snapshot.allDataBlocks
  );
  const allDataBlocks = sharedBlocks ?? deskBlocks;
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const selectedId = useSceneSessionSelector((session) => session.selectedId);
  const engine = useAudioEngine();
  const transport = useSyncExternalStore(
    transportStore.subscribeCoarse,
    transportStore.getCoarseSnapshot
  );

  const cycleLengthByObjectId = useOptionalSceneEvaluationSelector(
    selectCycleLengths,
    sameCycleLengths
  );
  const placements = useMemo(
    () =>
      placementsForDataBlock(
        allDataBlocks,
        activeSceneId,
        dataBlockId,
        cycleLengthByObjectId,
        fallbackCycleLengthQ
      ),
    [allDataBlocks, activeSceneId, dataBlockId, cycleLengthByObjectId, fallbackCycleLengthQ]
  );

  const playheadSource = useMemo<PlayheadSource>(
    () => ({
      getQuarters: () => {
        const snap = transportStore.getSnapshot();
        const worldQ = snap.playing
          ? transportStore.getInterpolatedPlayheadQuarters(engine.getAudioTime?.())
          : snap.playheadQuarters;
        if (!snap.playing && worldQ <= 0) {
          return undefined;
        }
        return resolveEditorPlayhead(worldQ, placements, selectedId);
      },
      subscribe: transportStore.subscribePlayhead,
    }),
    [engine, placements, selectedId]
  );

  const onSeek = useCallback(
    (localQuarters: number) => {
      const worldQ = resolveEditorSeek(
        localQuarters,
        placements,
        selectedId,
        transportStore.getSnapshot().playheadQuarters
      );
      if (worldQ !== undefined) {
        transportStore.requestSeek(worldQ);
      }
    },
    [placements, selectedId]
  );

  return { playheadSource, isPlaying: transport.playing, onSeek };
}
