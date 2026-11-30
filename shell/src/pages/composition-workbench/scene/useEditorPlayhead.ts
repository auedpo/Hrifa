import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { PlayheadSource } from "../../../components/PianoRoll";
import { useAudioEngine } from "../audio/AudioEngineProvider";
import { transportStore } from "../audio/transportStore";
import { useDesk } from "../desk";
import {
  placementsForDataBlock,
  resolveEditorPlayhead,
  resolveEditorSeek,
} from "./editorPlayheadMap";
import { useOptionalSceneEvaluationContext } from "./SceneEvaluationContext";
import { useSceneSession } from "./sceneSession";

/**
 * Anchors a data-block editor's playhead and ruler seek to the currently selected Arranger Object
 * (falling back to any playing placement when opened from the Desk). Zero React renders per frame.
 */
export function useEditorPlayhead(
  dataBlockId: string,
  fallbackCycleLengthQ: number,
): {
  playheadSource: PlayheadSource;
  isPlaying: boolean;
  onSeek: (localQuarters: number) => void;
} {
  const { allDataBlocks } = useDesk();
  const [sceneSession] = useSceneSession();
  const sceneEval = useOptionalSceneEvaluationContext();
  const engine = useAudioEngine();
  const transport = useSyncExternalStore(
    transportStore.subscribeCoarse,
    transportStore.getCoarseSnapshot,
  );

  const cycleLengthByObjectId = sceneEval?.previewEvaluation?.objects;
  const placements = useMemo(
    () =>
      placementsForDataBlock(
        allDataBlocks,
        sceneSession.activeSceneId,
        dataBlockId,
        cycleLengthByObjectId,
        fallbackCycleLengthQ,
      ),
    [
      allDataBlocks,
      sceneSession.activeSceneId,
      dataBlockId,
      cycleLengthByObjectId,
      fallbackCycleLengthQ,
    ],
  );

  const selectedId = sceneSession.selectedId;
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
    [engine, placements, selectedId],
  );

  const onSeek = useCallback(
    (localQuarters: number) => {
      const worldQ = resolveEditorSeek(
        localQuarters,
        placements,
        selectedId,
        transportStore.getSnapshot().playheadQuarters,
      );
      if (worldQ !== undefined) {
        transportStore.requestSeek(worldQ);
      }
    },
    [placements, selectedId],
  );

  return { playheadSource, isPlaying: transport.playing, onSeek };
}
