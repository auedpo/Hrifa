import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import { useAuditionSettings } from '../auditionPreferences';
import { useCompositionSettings } from '../compositionSettings';
import type { RecordBlock, StoredDataBlock } from '../dataBlocks/registry';
import { useDesk } from '../desk';
import { transportRhythmContext } from '../rhythmRealization';
import { layerSound } from '../sounds';
import { transportTimeline } from '../transport';
import { createSceneEvaluator } from './evaluateScene';
import { useSceneSession } from './sceneSession';
import {
  COLLECTION_TYPE_ID,
  SCENE_TYPE_ID,
  TRACK_TYPE_ID,
  type CollectionData,
  type SceneData,
  type TrackData,
} from './sceneTypes';

export type SceneEvaluationResult = ReturnType<ReturnType<typeof createSceneEvaluator>['evaluate']>;

export interface SceneEvaluationContextValue {
  activeSceneId: string | null;
  sourceBlocks: readonly StoredDataBlock[];
  structuralBlocks: readonly StoredDataBlock[];
  evaluation: SceneEvaluationResult | null;
  previewEvaluation: SceneEvaluationResult | null;
}

const SceneEvaluationContext = createContext<SceneEvaluationContextValue | null>(null);

function isRecordBlock(block: StoredDataBlock): block is RecordBlock {
  return block.payload.kind === 'record';
}

function stripMixFields(block: StoredDataBlock): StoredDataBlock {
  if (!isRecordBlock(block)) {
    return block;
  }
  if (block.typeId === SCENE_TYPE_ID) {
    const data = block.payload.data as SceneData;
    if (data.masterGainDb === undefined && data.returnBuses === undefined) {
      return block;
    }
    const { masterGainDb: _mg, returnBuses: _rb, ...structural } = data;
    return {
      ...block,
      payload: { kind: 'record', data: structural },
    };
  }
  if (block.typeId === COLLECTION_TYPE_ID) {
    const data = block.payload.data as CollectionData;
    if (
      data.gainDb === undefined &&
      data.pan === undefined &&
      data.inserts === undefined &&
      data.sends === undefined
    ) {
      return block;
    }
    const { gainDb: _g, pan: _p, inserts: _i, sends: _s, ...structural } = data;
    return {
      ...block,
      payload: { kind: 'record', data: structural },
    };
  }
  if (block.typeId === TRACK_TYPE_ID) {
    const data = block.payload.data as TrackData;
    if (
      data.gainDb === undefined &&
      data.pan === undefined &&
      data.synthPatch === undefined &&
      data.inserts === undefined &&
      data.sends === undefined
    ) {
      return block;
    }
    const { gainDb: _g, pan: _p, synthPatch: _sp, inserts: _i, sends: _s, ...structural } = data;
    return {
      ...block,
      payload: { kind: 'record', data: structural },
    };
  }
  return block;
}

function shallowRecordEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a === b) {
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (!Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function structuralBlockEqual(a: StoredDataBlock, b: StoredDataBlock): boolean {
  if (a === b) {
    return true;
  }
  if (
    a.schemaVersion !== b.schemaVersion ||
    a.id !== b.id ||
    a.typeId !== b.typeId ||
    a.name !== b.name ||
    a.createdAt !== b.createdAt ||
    a.note !== b.note ||
    a.lineage !== b.lineage ||
    a.origin !== b.origin
  ) {
    return false;
  }
  if (a.payload === b.payload) {
    return true;
  }
  if (a.payload.kind !== 'record' || b.payload.kind !== 'record') {
    return false;
  }
  return shallowRecordEqual(
    a.payload.data as Record<string, unknown>,
    b.payload.data as Record<string, unknown>
  );
}

/**
 * Projects out audio mix-only fields (`gainDb`, `pan`, `inserts`, `sends`, `synthPatch`,
 * `masterGainDb`, `returnBuses`) so mix scrubs never invalidate musical scene evaluation.
 * Keeps `mute`, `solo`, `masterMute`, `rootCollectionRef`, and `memberRefs` because routing depends on them.
 */
export function projectStructuralBlocks(
  blocks: readonly StoredDataBlock[]
): readonly StoredDataBlock[] {
  let changed = false;
  const next = blocks.map((block) => {
    const stripped = stripMixFields(block);
    if (stripped !== block) {
      changed = true;
    }
    return stripped;
  });
  return changed ? next : blocks;
}

/** Stateful projector preserving previous block & array references across mix-only updates. */
export function createStructuralProjector() {
  let prevSource: readonly StoredDataBlock[] | null = null;
  let prevProjected: readonly StoredDataBlock[] = [];
  let prevById = new Map<string, StoredDataBlock>();

  return (blocks: readonly StoredDataBlock[]): readonly StoredDataBlock[] => {
    if (blocks === prevSource) {
      return prevProjected;
    }
    const nextById = new Map<string, StoredDataBlock>();
    let sameAsPrev = blocks.length === prevProjected.length;
    const next: StoredDataBlock[] = new Array(blocks.length);

    for (let i = 0; i < blocks.length; i += 1) {
      const stripped = stripMixFields(blocks[i]);
      const prior = prevById.get(stripped.id);
      const chosen = prior && structuralBlockEqual(prior, stripped) ? prior : stripped;
      next[i] = chosen;
      nextById.set(chosen.id, chosen);
      if (sameAsPrev && prevProjected[i] !== chosen) {
        sameAsPrev = false;
      }
    }

    prevSource = blocks;
    prevById = nextById;
    if (sameAsPrev) {
      return prevProjected;
    }
    prevProjected = next;
    return next;
  };
}

/** Evaluates the active scene once per structural change and shares the result across all panels. */
export function SceneEvaluationProvider({ children }: { children: ReactNode }) {
  const { allDataBlocks } = useDesk();
  const [session] = useSceneSession();
  const { settings } = useCompositionSettings();
  const [auditionSettings] = useAuditionSettings();

  const projectorRef = useRef<ReturnType<typeof createStructuralProjector> | null>(null);
  if (!projectorRef.current) {
    projectorRef.current = createStructuralProjector();
  }
  const structuralBlocks = projectorRef.current(allDataBlocks);
  const activeSceneId = session.activeSceneId;

  const evaluator = useMemo(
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

  const evaluation = useMemo(
    () => (activeSceneId ? evaluator.evaluate(structuralBlocks, activeSceneId) : null),
    [evaluator, structuralBlocks, activeSceneId]
  );

  const previewEvaluation = useMemo(
    () =>
      activeSceneId
        ? evaluator.evaluate(structuralBlocks, activeSceneId, { includeMuted: true })
        : null,
    [evaluator, structuralBlocks, activeSceneId]
  );

  const value = useMemo<SceneEvaluationContextValue>(
    () => ({
      activeSceneId,
      sourceBlocks: allDataBlocks,
      structuralBlocks,
      evaluation,
      previewEvaluation,
    }),
    [activeSceneId, allDataBlocks, structuralBlocks, evaluation, previewEvaluation]
  );

  return (
    <SceneEvaluationContext.Provider value={value}>{children}</SceneEvaluationContext.Provider>
  );
}

/** Returns the shared page scene evaluation when inside `SceneEvaluationProvider`, or null otherwise. */
export function useOptionalSceneEvaluationContext(): SceneEvaluationContextValue | null {
  return useContext(SceneEvaluationContext);
}
