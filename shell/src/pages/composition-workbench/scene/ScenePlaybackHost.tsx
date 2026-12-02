import { useEffect, useLayoutEffect } from 'react';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { useDeskSelector } from '../desk';
import { useOptionalSceneEvaluationContext } from './SceneEvaluationContext';
import { playbackNoteStore } from './scenePlaybackStore';
import { useSceneSessionSelector } from './sceneSession';
import { sceneDataOf } from './sceneTypes';
import { useSceneEvaluation, useScenePlayback } from './useScenePlayback';

const NO_BLOCKS: readonly StoredDataBlock[] = [];

/**
 * The ONE owner of scene playback (M4d): keeps a playing scene in step with edits and registers the
 * header Play / Space toggle (W-128: the Arranger timeline only, never the selected node), whatever panels
 * are open, closed or parked. Renders nothing. Mounted by `WorkbenchSessions` beside `SceneAudioSyncHost`;
 * without an audio engine above it, it does nothing. Nothing is published from an effect: the Arranger reads what
 * it shows through `usePlaybackView`, which derives it from the transport, the engine and the runtime.
 */
export function ScenePlaybackHost() {
  // The remembered loop and playhead come back once, when the page mounts and before the first play (M9). A layout
  // effect, so the Loop button, loop band, playhead and readouts never paint the defaults first (UI-RULES 1).
  useLayoutEffect(() => {
    transportStore.hydrateSaved();
  }, []);
  let hasEngine = true;
  try {
    // useContext is the only hook inside, so a throw here leaves the hook order unchanged.
    useAudioEngine();
  } catch {
    hasEngine = false;
  }
  return hasEngine ? <PlaybackRunner /> : null;
}

function PlaybackRunner() {
  const shared = useOptionalSceneEvaluationContext();
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  // Inside the shared evaluation the list is not needed; alone, the host evaluates the desk list itself.
  const blocks = useDeskSelector((snapshot) => (shared ? NO_BLOCKS : snapshot.allDataBlocks));
  const sceneId = useDeskSelector((snapshot) =>
    activeSceneId !== null &&
    snapshot.allDataBlocks.some((block) => block.id === activeSceneId && sceneDataOf(block))
      ? activeSceneId
      : null
  );
  const evaluation = useSceneEvaluation(blocks, sceneId);
  useScenePlayback(sceneId, evaluation);
  // The host going away leaves no note behind (the note is the only thing it keeps outside the sources).
  useEffect(() => () => playbackNoteStore.reset(), []);
  return null;
}
