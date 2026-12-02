import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { createStore } from '../../../lib/core';
import { useStoreSelector } from '../../../lib/core/react';
import type { ReadonlyStore } from '../../../lib/core/store';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { usePlaybackRuntimeFor, type PlaybackRuntime } from '../audio/playbackRuntime';
import { transportStore, type LoopRegion } from '../audio/transportStore';
import type { AudioEngine } from '../audio/types';
import { useGatedStore } from '../PanelParkGate';

/**
 * What the panels that show the scene playback read (M4d). The always-running host (`ScenePlaybackHost`,
 * `useScenePlayback`) owns the playback: the evaluation follow, the scheduler and the transport toggle. Nothing is
 * published from an effect: `usePlaybackView` DERIVES `playing` on read from its sources (the transport, the
 * engine and the runtime's pending starts), so the commit where Play starts already sees it, and the host's
 * local note lives in a small store it writes where the note changes.
 */

/** The host's note ("Preview complete.", a start error), written synchronously where it changes. */
export const playbackNoteStore = createStore<string>('');

/** Whether the engine plays a rolling scheduler (mocked engines without `triggerAt` fall back to `engine.play`). */
export function engineSupportsRolling(engine: AudioEngine): boolean {
  return typeof engine.triggerAt === 'function' && typeof engine.ensureReady === 'function';
}

/** Whether the scene is playing, or its start is pending, as the sources say right now. */
export function scenePlayingNow(
  engine: AudioEngine,
  runtime: PlaybackRuntime,
  sceneId: string | null
): boolean {
  if (sceneId === null) {
    return false;
  }
  if (runtime.hasStarting(sceneId)) {
    return true;
  }
  if (engineSupportsRolling(engine)) {
    const transport = transportStore.getCoarseSnapshot();
    return transport.playing && transport.activeSceneId === sceneId;
  }
  return engine.clock?.(sceneId) !== undefined;
}

/**
 * A user seek (the Arranger ruler): moves the play start and the playhead, and the running scheduler when this
 * scene is the one playing (fixes-2 M11).
 */
export function seekScene(
  engine: AudioEngine | null,
  runtime: PlaybackRuntime,
  sceneId: string | null,
  quarters: number
): void {
  transportStore.setPlayStartQuarters(quarters);
  if (
    engine !== null &&
    engineSupportsRolling(engine) &&
    runtime.activeScheduler &&
    transportStore.getSnapshot().activeSceneId === sceneId
  ) {
    runtime.activeScheduler.seek(quarters);
  } else {
    transportStore.setPlayheadQuarters(quarters);
  }
}

/** A store derived on read from its sources: no copy to keep in step, so no lag. */
function derivedStore<T>(
  get: () => T,
  subscribeSources: (listener: () => void) => () => void
): ReadonlyStore<T> {
  return {
    get,
    subscribe: (listener) => ({ terminate: subscribeSources(listener) }),
    subscribeReact: subscribeSources,
  };
}

function useOptionalEngine(): AudioEngine | null {
  try {
    // useContext is the only hook inside, so a throw here leaves the hook order unchanged.
    return useAudioEngine();
  } catch {
    return null;
  }
}

const NO_ENGINE = {};

/**
 * The Arranger's read of the playback: `playing` derived from the transport, the engine and the runtime (the same
 * sources the playback hook reads), plus the transport's loop region, so the Arranger redraws as it did when
 * `playing`, `loop` or the active scene change, never per playhead tick. Without an engine above, nothing plays and
 * seek moves the playhead.
 */
export function usePlaybackView(sceneId: string | null) {
  const engine = useOptionalEngine();
  const runtime = usePlaybackRuntimeFor(engine ?? NO_ENGINE);
  const playingStore = useMemo(
    () =>
      derivedStore(
        () => engine !== null && scenePlayingNow(engine, runtime, sceneId),
        (listener) => {
          const stops = [
            transportStore.subscribeCoarse(listener),
            runtime.subscribeStarting(listener),
            engine ? engine.subscribe(listener) : () => undefined,
          ];
          return () => stops.forEach((stop) => stop());
        }
      ),
    [engine, runtime, sceneId]
  );
  const playing = useStoreSelector(useGatedStore(playingStore), (value) => value);
  const seek = useCallback(
    (quarters: number) => seekScene(engine, runtime, sceneId, quarters),
    [engine, runtime, sceneId]
  );
  const loop = useSyncExternalStore(
    transportStore.subscribeCoarse,
    () => transportStore.getCoarseSnapshot().loop
  );
  const setLoop = useCallback((patch: Partial<LoopRegion>) => transportStore.setLoop(patch), []);
  return {
    playing,
    seek,
    loop,
    setLoop,
    playheadQuarters: transportStore.getSnapshot().playheadQuarters,
  };
}
