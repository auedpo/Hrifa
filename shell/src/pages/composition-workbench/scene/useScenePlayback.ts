import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useStore } from '../../../lib/core/react';
import { volumePercentToGain } from '../audio';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { recordAudioTelemetryEvent, reportAudioUnderrun } from '../audio/audioTelemetryStore';
import { usePlaybackRuntimeFor } from '../audio/playbackRuntime';
import { RollingScheduler, type SchedulerClicks } from '../audio/rollingScheduler';
import { transportStore, type LoopRegion, type ToggleRegistration } from '../audio/transportStore';
import { useAuditionSettingsSelector } from '../auditionPreferences';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { transportRhythmContext } from '../rhythmRealization';
import { transportTimeline } from '../transport';
import { BARE_RHYTHM_SCENE_SOUND, createSceneEvaluator } from './evaluateScene';
import {
  createStructuralProjector,
  useOptionalSceneEvaluationContext,
  useOptionalSceneEvaluationSelector,
  type SceneEvaluationContextValue,
  type SceneEvaluationResult,
} from './SceneEvaluationContext';
import { playbackNoteStore, seekScene } from './scenePlaybackStore';

/**
 * The scene's evaluation and ONE play controller (workbench O2b / M2b), shared by the Outliner's and the
 * Arranger's Play buttons and the Arranger's playhead. Drives `transportStore` + `RollingScheduler` on the
 * persistent `ToneAudioEngine` (falling back to `engine.play` when mocked engines omit `triggerAt`).
 */

/**
 * The scene's compiled plan. One evaluator per settings change, never per render. `enabled` false (a reader
 * that takes the shared evaluation) subscribes to nothing, so a tempo change does not redraw it.
 */
function useSceneEvaluator(enabled = true) {
  // Through the gated selectors: a parked panel is not redrawn by a tempo change, and a settings write
  // that keeps the transport's identity (Solo in front, notation, color) rebuilds nothing.
  const transport = useCompositionSettingsSelector((settings) =>
    enabled ? settings.transport : null
  );
  const auditionSettings = useAuditionSettingsSelector((value) => (enabled ? value : null));
  return useMemo(
    () =>
      transport === null || auditionSettings === null
        ? null
        : createSceneEvaluator({
            settings: { ...auditionSettings, loop: false },
            context: {
              pulseUnit: transportRhythmContext(transport).pulseUnit,
              rhythmSound: BARE_RHYTHM_SCENE_SOUND,
            },
            timeline: transportTimeline(transport),
          }),
    [auditionSettings, transport]
  );
}

type SharedSlice<S> = { hit: false } | { hit: true; slice: S };

/**
 * A slice of the scene's evaluation (or of the one with muted objects, `kind: 'preview'`), for a panel that draws
 * only part of it. The panel redraws only when the slice changes by `isEqual`, so a tempo change, which builds a
 * new evaluation, redraws a panel whose slice (quarter-note lengths, warnings) is the same. `select` must be
 * stable (a module function or `useCallback`). Without the shared evaluation (a view outside the page) it evaluates
 * the blocks itself and subscribes to the settings, as `useSceneEvaluation` does.
 */
function useEvaluationSlice<S>(
  kind: 'evaluation' | 'preview',
  blocks: readonly StoredDataBlock[],
  sceneId: string | null,
  select: (evaluation: SceneEvaluationResult | null) => S,
  isEqual: (prev: S, next: S) => boolean
): S {
  const pick = useCallback(
    (value: SceneEvaluationContextValue | null): SharedSlice<S> =>
      value === null || sceneId === null || value.activeSceneId !== sceneId
        ? { hit: false }
        : {
            hit: true,
            slice: select(kind === 'preview' ? value.previewEvaluation : value.evaluation),
          },
    [kind, sceneId, select]
  );
  const shared = useOptionalSceneEvaluationSelector(
    pick,
    (a, b) => a.hit === b.hit && (!a.hit || !b.hit || isEqual(a.slice, b.slice))
  );
  const evaluator = useSceneEvaluator(!shared.hit);
  const projectorRef = useRef<ReturnType<typeof createStructuralProjector> | null>(null);
  if (!projectorRef.current) {
    projectorRef.current = createStructuralProjector();
  }
  const projector = projectorRef.current;
  const local = useMemo(
    () =>
      shared.hit
        ? null
        : select(
            sceneId && evaluator
              ? evaluator.evaluate(
                  projector(blocks),
                  sceneId,
                  kind === 'preview' ? { includeMuted: true } : undefined
                )
              : null
          ),
    [shared.hit, evaluator, projector, blocks, sceneId, kind, select]
  );
  const lastLocal = useRef<{ slice: S } | null>(null);
  if (shared.hit) {
    return shared.slice;
  }
  const next = local as S;
  if (lastLocal.current === null || !isEqual(lastLocal.current.slice, next)) {
    lastLocal.current = { slice: next };
  }
  return lastLocal.current.slice;
}

export function useSceneEvaluationSlice<S>(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null,
  select: (evaluation: SceneEvaluationResult | null) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  return useEvaluationSlice('evaluation', blocks, sceneId, select, isEqual);
}

export function useScenePreviewSlice<S>(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null,
  select: (evaluation: SceneEvaluationResult | null) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  return useEvaluationSlice('preview', blocks, sceneId, select, isEqual);
}

export function useSceneEvaluation(blocks: readonly StoredDataBlock[], sceneId: string | null) {
  const shared = useOptionalSceneEvaluationContext();
  const evaluator = useSceneEvaluator();
  const projectorRef = useRef<ReturnType<typeof createStructuralProjector> | null>(null);
  if (!projectorRef.current) {
    projectorRef.current = createStructuralProjector();
  }
  const sharedHit = shared !== null && sceneId !== null && shared.activeSceneId === sceneId;
  // The shared evaluation is of the same desk's structural blocks (one store feeds both), so only a
  // reader outside the shared one needs its own projection.
  const structuralBlocks = sharedHit ? shared.structuralBlocks : projectorRef.current(blocks);

  const localEvaluation = useMemo(
    () =>
      sharedHit || !sceneId || !evaluator ? null : evaluator.evaluate(structuralBlocks, sceneId),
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
  const sharedHit = shared !== null && sceneId !== null && shared.activeSceneId === sceneId;
  // The shared evaluation is of the same desk's structural blocks (one store feeds both), so only a
  // reader outside the shared one needs its own projection.
  const structuralBlocks = sharedHit ? shared.structuralBlocks : projectorRef.current(blocks);

  const localEvaluation = useMemo(
    () =>
      sharedHit || !sceneId || !evaluator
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
 * The scene playback owner. Only `ScenePlaybackHost` mounts it (always, above every panel); the header
 * transport Play is the only Play button and drives it through `transportStore.requestToggle`
 * (AUDITFIXES-6). Panels read its state from `scenePlaybackStore`.
 */
export function useScenePlayback(sceneId: string | null, evaluation: Evaluation) {
  const engine = useAudioEngine();
  const runtime = usePlaybackRuntimeFor(engine);
  const note = useStore(playbackNoteStore);
  const setNote = playbackNoteStore.set;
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

  // The click settings for the running scheduler, read fresh at every window (a change lands on the next beat).
  // A transport write redraws the host, as it already did through `useSceneEvaluator`; other settings do not.
  const clickTransport = useCompositionSettingsSelector((settings) => settings.transport);
  const clickSounds = useCompositionSettingsSelector((settings) => settings.sounds.metronome);
  const clicksRef = useRef<SchedulerClicks | null>(null);
  clicksRef.current = {
    meter: clickTransport.meter,
    metronome: clickTransport.metronome,
    countIn: clickTransport.countIn,
    gain: volumePercentToGain(clickTransport.metronomeVolume),
    sounds: clickSounds,
  };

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
  // Space and Play always start the transport on a scene, even an empty one (human 2026-12-01: "space just
  // starts playing the playhead on an empty timeline"): an empty plan runs open-ended with no sound.
  const refusal = sceneId === null ? 'Create or choose a scene first.' : null;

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
    if (!evaluation || (!supportsRolling && !hasSound)) {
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
          getClicks: () => clicksRef.current,
          getAudioTime: () => engine.getAudioTime(),
          triggerAt: (busId, event, audioTime) => engine.triggerAt(busId, event, audioTime),
          releaseAllChannels: () => engine.releaseAllChannels(),
          releaseChannel: (busId) => engine.releaseChannel(busId),
          cancelNote: engine.cancelNote ? (b, id) => engine.cancelNote?.(b, id) : undefined,
          onUnderrun: () => reportAudioUnderrun(1),
          openEnded: !hasSound,
          onComplete: () => {
            transportStore.registerController(null);
            // Reaching the end is a stop like Space: back to the play start (M11 rows 1 and 6, M11 review).
            transportStore.setPlayheadQuarters(transportStore.getSnapshot().playStartQuarters);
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
    (quarters: number) => seekScene(supportsRolling ? engine : null, runtime, sceneId, quarters),
    [engine, runtime, sceneId, supportsRolling]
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
