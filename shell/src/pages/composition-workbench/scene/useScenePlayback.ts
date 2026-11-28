import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { volumePercentToGain } from '../audio';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { RollingScheduler } from '../audio/rollingScheduler';
import { transportStore, type LoopRegion } from '../audio/transportStore';
import type { MusicalPerformancePlan } from '../audio/types';
import { useAuditionSettings } from '../auditionPreferences';
import { useCompositionSettings } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { transportRhythmContext } from '../rhythmRealization';
import { layerSound } from '../sounds';
import { transportTimeline } from '../transport';
import { createSceneEvaluator } from './evaluateScene';

/**
 * The scene's evaluation and ONE play controller (workbench O2b / M2b), shared by the Outliner's and the
 * Arranger's Play buttons and the Arranger's playhead. Drives `transportStore` + `RollingScheduler` on the
 * persistent `ToneAudioEngine` (falling back to `engine.play` when mocked engines omit `triggerAt`).
 */

/** The scene's compiled plan. One evaluator per settings change, never per render. */
function useSceneEvaluator() {
  const { settings } = useCompositionSettings();
  const [auditionSettings] = useAuditionSettings();
  return useMemo(
    () =>
      createSceneEvaluator({
        settings: { ...auditionSettings, loop: false },
        context: {
          pulseUnit: transportRhythmContext(settings.transport).pulseUnit,
          rhythmSound: layerSound(settings.sounds.rhythm, 0),
        },
        timeline: transportTimeline(settings.transport),
      }),
    [auditionSettings, settings.transport, settings.sounds.rhythm]
  );
}

export function useSceneEvaluation(blocks: readonly StoredDataBlock[], sceneId: string | null) {
  const evaluator = useSceneEvaluator();
  return useMemo(
    () => (sceneId ? evaluator.evaluate(blocks, sceneId) : null),
    [evaluator, blocks, sceneId]
  );
}

/**
 * The same evaluation with muted objects included, for the Arranger's ghosted note previews ONLY (memoized
 * separately; its plan is never played and its length equals the playing plan's).
 */
export function useScenePreviewEvaluation(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null
) {
  const evaluator = useSceneEvaluator();
  return useMemo(
    () => (sceneId ? evaluator.evaluate(blocks, sceneId, { includeMuted: true }) : null),
    [evaluator, blocks, sceneId]
  );
}

type Evaluation = ReturnType<typeof useSceneEvaluation>;

const SCENE_VOLUME = 30;

/**
 * Scenes whose start is pending (the engine's async start: Tone start, sample loading), by scene id,
 * with the request that is pending. ONE store shared by every panel using the controller.
 */
const startingRequests = new Map<string, number>();
const startingListeners = new Set<() => void>();
let requestCounter = 0;
let activeScheduler: RollingScheduler | null = null;
let livePlan: MusicalPerformancePlan | null = null;
const notifyStarting = () => startingListeners.forEach((listener) => listener());
const subscribeStarting = (listener: () => void) => {
  startingListeners.add(listener);
  return () => {
    startingListeners.delete(listener);
  };
};

export function useScenePlayback(sceneId: string | null, evaluation: Evaluation) {
  const engine = useAudioEngine();
  const [note, setNote] = useState('');
  const supportsRolling =
    typeof engine.triggerAt === 'function' && typeof engine.ensureReady === 'function';

  const transport = useSyncExternalStore(transportStore.subscribe, transportStore.getSnapshot);
  if (
    sceneId !== null &&
    (transport.activeSceneId === null || transport.activeSceneId === sceneId)
  ) {
    livePlan = evaluation?.plan ?? null;
  }

  const subscribe = useCallback((listener: () => void) => engine.subscribe(listener), [engine]);
  const sessionLive = useSyncExternalStore(
    subscribe,
    () => sceneId !== null && engine.clock?.(sceneId) !== undefined
  );
  const starting = useSyncExternalStore(
    subscribeStarting,
    () => sceneId !== null && startingRequests.has(sceneId)
  );
  const rollingPlaying =
    supportsRolling && sceneId !== null && transport.playing && transport.activeSceneId === sceneId;
  const playing = supportsRolling ? rollingPlaying || starting : sessionLive || starting;

  // Switching the active scene ends the old scene's play (closing a panel does not: no cleanup here).
  const previousScene = useRef(sceneId);
  useEffect(() => {
    const previous = previousScene.current;
    previousScene.current = sceneId;
    if (previous !== null && previous !== sceneId) {
      if (startingRequests.delete(previous)) {
        notifyStarting();
      }
      if (activeScheduler && transportStore.getSnapshot().activeSceneId === previous) {
        activeScheduler.stop();
      }
      engine.stopSource(previous);
    }
  }, [engine, sceneId]);

  const hasSound =
    evaluation !== null &&
    evaluation.plan.events.length > 0 &&
    evaluation.plan.duration.quarterNotes.numerator > 0;
  const refusal =
    sceneId === null
      ? 'Create or choose a scene first.'
      : hasSound
        ? null
        : 'Add an object with data to hear anything.';

  async function toggle() {
    if (sceneId === null) {
      return;
    }
    if (playing) {
      if (startingRequests.delete(sceneId)) {
        notifyStarting();
      }
      if (supportsRolling) {
        activeScheduler?.stop();
        engine.releaseAllChannels?.();
      } else {
        engine.stopSource(sceneId);
      }
      setNote('');
      return;
    }
    if (!evaluation || !hasSound) {
      return;
    }
    requestCounter += 1;
    const request = requestCounter;
    startingRequests.set(sceneId, request);
    notifyStarting();
    setNote('');
    const settle = () => {
      if (startingRequests.get(sceneId) === request) {
        startingRequests.delete(sceneId);
        notifyStarting();
      }
    };
    try {
      if (supportsRolling) {
        await engine.ensureReady();
        if (startingRequests.get(sceneId) !== request) {
          return;
        }
        settle();
        livePlan = evaluation.plan;
        transportStore.setActiveSceneId(sceneId);
        activeScheduler?.dispose();
        activeScheduler = new RollingScheduler({
          store: transportStore,
          getPlan: () => livePlan,
          getAudioTime: () => engine.getAudioTime(),
          triggerAt: (busId, event, audioTime) => engine.triggerAt(busId, event, audioTime),
          releaseAllChannels: () => engine.releaseAllChannels(),
          releaseChannel: (busId) => engine.releaseChannel(busId),
          onComplete: () => setNote('Preview complete.'),
        });
        activeScheduler.start();
        return;
      }

      const session = await engine.play({
        plan: evaluation.plan,
        busGains: { preview: volumePercentToGain(SCENE_VOLUME) },
        followTransport: true,
        loop: false,
        onComplete: () => setNote('Preview complete.'),
      });
      if (startingRequests.get(sceneId) !== request) {
        session.stop();
        return;
      }
      settle();
    } catch (error) {
      settle();
      setNote(error instanceof Error ? error.message : 'The scene could not start.');
    }
  }

  const seek = useCallback(
    (quarters: number) => {
      if (
        supportsRolling &&
        activeScheduler &&
        transportStore.getSnapshot().activeSceneId === sceneId
      ) {
        activeScheduler.seek(quarters);
      } else {
        transportStore.setPlayheadQuarters(quarters);
      }
    },
    [sceneId, supportsRolling]
  );

  const setLoop = useCallback((patch: Partial<LoopRegion>) => {
    transportStore.setLoop(patch);
  }, []);

  const toggleLoop = useCallback(() => {
    transportStore.toggleLoop();
  }, []);

  return {
    playing,
    starting,
    refusal,
    status: playing ? 'Playing the scene.' : note,
    toggle,
    playheadQuarters: transport.playheadQuarters,
    loop: transport.loop,
    seek,
    setLoop,
    toggleLoop,
  };
}
