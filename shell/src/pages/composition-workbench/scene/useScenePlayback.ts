import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { volumePercentToGain } from '../audio';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { recordAudioTelemetryEvent, reportAudioUnderrun } from '../audio/audioTelemetryStore';
import { usePlaybackRuntimeFor } from '../audio/playbackRuntime';
import { RollingScheduler } from '../audio/rollingScheduler';
import { transportStore, type LoopRegion, type ToggleRegistration } from '../audio/transportStore';
import { useAuditionSettings } from '../auditionPreferences';
import { useCompositionSettings } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { transportRhythmContext } from '../rhythmRealization';
import { layerSound } from '../sounds';
import { transportTimeline } from '../transport';
import { createSceneEvaluator } from './evaluateScene';
import {
  createStructuralProjector,
  useOptionalSceneEvaluationContext,
} from './SceneEvaluationContext';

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
  const shared = useOptionalSceneEvaluationContext();
  const evaluator = useSceneEvaluator();
  const projectorRef = useRef<ReturnType<typeof createStructuralProjector> | null>(null);
  if (!projectorRef.current) {
    projectorRef.current = createStructuralProjector();
  }
  const sharedHit =
    shared !== null &&
    sceneId !== null &&
    shared.activeSceneId === sceneId &&
    shared.sourceBlocks === blocks;
  const structuralBlocks = projectorRef.current(blocks);

  const localEvaluation = useMemo(
    () => (sharedHit || !sceneId ? null : evaluator.evaluate(structuralBlocks, sceneId)),
    [sharedHit, evaluator, structuralBlocks, sceneId]
  );

  return sharedHit ? shared.evaluation : localEvaluation;
}

/**
 * The same evaluation with muted objects included, for the Arranger's ghosted note previews ONLY (memoized
 * separately; its plan is never played and its length equals the playing plan's).
 */
export function useScenePreviewEvaluation(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null
) {
  const shared = useOptionalSceneEvaluationContext();
  const evaluator = useSceneEvaluator();
  const projectorRef = useRef<ReturnType<typeof createStructuralProjector> | null>(null);
  if (!projectorRef.current) {
    projectorRef.current = createStructuralProjector();
  }
  const sharedHit =
    shared !== null &&
    sceneId !== null &&
    shared.activeSceneId === sceneId &&
    shared.sourceBlocks === blocks;
  const structuralBlocks = projectorRef.current(blocks);

  const localEvaluation = useMemo(
    () =>
      sharedHit || !sceneId
        ? null
        : evaluator.evaluate(structuralBlocks, sceneId, { includeMuted: true }),
    [sharedHit, evaluator, structuralBlocks, sceneId]
  );

  return sharedHit ? shared.previewEvaluation : localEvaluation;
}

type Evaluation = ReturnType<typeof useSceneEvaluation>;

const SCENE_VOLUME = 30;

type LivePlan = NonNullable<Evaluation>['plan'] | null;

/**
 * `evaluation` is null/undefined only while it is pending (cold start, no active scene yet): keep the
 * previous plan then. A settled evaluation without a plan clears it, so a stale plan never keeps playing.
 */
export function nextLivePlan(
  previous: LivePlan,
  evaluation: { plan?: LivePlan } | null | undefined
): LivePlan {
  if (evaluation === null || evaluation === undefined) {
    return previous;
  }
  return evaluation.plan ?? null;
}

/**
 * The scene playback owner. Only the Arranger mounts it; the header transport Play is the only Play
 * button and drives it through `transportStore.requestToggle` (AUDITFIXES-6).
 */
export function useScenePlayback(sceneId: string | null, evaluation: Evaluation) {
  const engine = useAudioEngine();
  const runtime = usePlaybackRuntimeFor(engine);
  const [note, setNote] = useState('');
  const supportsRolling =
    typeof engine.triggerAt === 'function' && typeof engine.ensureReady === 'function';

  const transport = useSyncExternalStore(
    transportStore.subscribeCoarse,
    transportStore.getCoarseSnapshot
  );
  if (
    sceneId !== null &&
    (transport.activeSceneId === null || transport.activeSceneId === sceneId)
  ) {
    runtime.livePlan = nextLivePlan(runtime.livePlan, evaluation);
  }

  const subscribe = useCallback((listener: () => void) => engine.subscribe(listener), [engine]);
  const sessionLive = useSyncExternalStore(
    subscribe,
    () => sceneId !== null && engine.clock?.(sceneId) !== undefined
  );
  const subscribeStarting = useCallback(
    (listener: () => void) => runtime.subscribeStarting(listener),
    [runtime]
  );
  const starting = useSyncExternalStore(subscribeStarting, () => runtime.hasStarting(sceneId));
  const rollingPlaying =
    supportsRolling && sceneId !== null && transport.playing && transport.activeSceneId === sceneId;
  const playing = supportsRolling ? rollingPlaying || starting : sessionLive || starting;

  // Switching the active scene ends the old scene's play (closing a panel does not: no cleanup here).
  const previousScene = useRef(sceneId);
  useEffect(() => {
    const previous = previousScene.current;
    previousScene.current = sceneId;
    if (previous !== null && previous !== sceneId) {
      runtime.clearRequest(previous);
      if (runtime.activeScheduler && transportStore.getSnapshot().activeSceneId === previous) {
        runtime.stopActiveScheduler();
      }
      engine.stopSource(previous);
    }
  }, [engine, runtime, sceneId]);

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
      runtime.clearRequest(sceneId);
      if (supportsRolling) {
        runtime.stopActiveScheduler();
        transportStore.registerController(null);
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
    const request = runtime.beginRequest(sceneId);
    setNote('');
    const settle = () => {
      runtime.settleRequest(sceneId, request);
    };
    try {
      if (supportsRolling) {
        await engine.ensureReady();
        if (!runtime.isCurrentRequest(sceneId, request)) {
          return;
        }
        settle();
        runtime.livePlan = evaluation.plan;
        transportStore.setActiveSceneId(sceneId);
        const scheduler = new RollingScheduler({
          store: transportStore,
          getPlan: () => runtime.livePlan,
          getAudioTime: () => engine.getAudioTime(),
          triggerAt: (busId, event, audioTime) => engine.triggerAt(busId, event, audioTime),
          releaseAllChannels: () => engine.releaseAllChannels(),
          releaseChannel: (busId) => engine.releaseChannel(busId),
          cancelNote: engine.cancelNote ? (b, id) => engine.cancelNote?.(b, id) : undefined,
          onUnderrun: () => reportAudioUnderrun(1),
          onComplete: () => {
            transportStore.registerController(null);
            setNote('Preview complete.');
          },
        });
        runtime.replaceScheduler(scheduler);
        transportStore.registerController({
          seek: (q) => runtime.activeScheduler?.seek(q),
          stop: () => {
            runtime.stopActiveScheduler();
            transportStore.registerController(null);
            engine.releaseAllChannels?.();
          },
        });
        scheduler.start();
        return;
      }

      const session = await engine.play({
        plan: evaluation.plan,
        busGains: { preview: volumePercentToGain(SCENE_VOLUME) },
        followTransport: true,
        loop: false,
        onComplete: () => setNote('Preview complete.'),
      });
      if (!runtime.isCurrentRequest(sceneId, request)) {
        session.stop();
        return;
      }
      settle();
    } catch (error) {
      settle();
      if (error instanceof Error && error.name === 'AbortError') {
        return;
      }
      const msg = error instanceof Error ? error.message : 'The scene could not start.';
      recordAudioTelemetryEvent('playback-error', msg);
      setNote(msg);
    }
  }

  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const registrationRef = useRef<ToggleRegistration | null>(null);
  useEffect(() => {
    const registration = transportStore.registerToggle(() => {
      void toggleRef.current();
    });
    registrationRef.current = registration;
    return () => {
      registrationRef.current = null;
      registration();
    };
  }, []);

  // The owner publishes its refusal so the header Play can state why it is disabled; it goes
  // away with the owner.
  useEffect(() => {
    registrationRef.current?.setRefusal(refusal);
  }, [refusal]);

  const seek = useCallback(
    (quarters: number) => {
      if (
        supportsRolling &&
        runtime.activeScheduler &&
        transportStore.getSnapshot().activeSceneId === sceneId
      ) {
        runtime.activeScheduler.seek(quarters);
      } else {
        transportStore.setPlayheadQuarters(quarters);
      }
    },
    [runtime, sceneId, supportsRolling]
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
    playheadQuarters: transportStore.getSnapshot().playheadQuarters,
    loop: transport.loop,
    seek,
    setLoop,
    toggleLoop,
  };
}
