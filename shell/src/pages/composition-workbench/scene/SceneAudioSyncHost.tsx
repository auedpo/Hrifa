import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useDeskSelector } from '../desk';
import { useSceneSessionSelector } from './sceneSession';
import { sceneDataOf } from './sceneTypes';
import { useSceneAudioSync } from './useSceneAudioSync';

/**
 * Keeps the audio engine in step with the desk's scene: the ONE place that runs the sync (M4d), so it
 * runs once per change whatever scene panels are open, closed or parked. Renders nothing. Mounted by
 * `WorkbenchSessions`; without an audio engine above it, it does nothing.
 */
export function SceneAudioSyncHost() {
  let hasEngine = true;
  try {
    // useContext is the only hook inside, so a throw here leaves the hook order unchanged.
    useAudioEngine();
  } catch {
    hasEngine = false;
  }
  return hasEngine ? <SyncRunner /> : null;
}

function SyncRunner() {
  const blocks = useDeskSelector((snapshot) => snapshot.allDataBlocks);
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const sceneId = useDeskSelector((snapshot) =>
    activeSceneId !== null &&
    snapshot.allDataBlocks.some((block) => block.id === activeSceneId && sceneDataOf(block))
      ? activeSceneId
      : null
  );
  useSceneAudioSync(blocks, sceneId);
  return null;
}
