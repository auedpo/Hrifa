import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStoreSelector } from '../../../lib/core/react';
import { createStore, type ReadonlyStore } from '../../../lib/core/store';
import { auditionSettingsStore } from '../auditionPreferences';
import { useCompositionSettingsStore } from '../compositionSettings';
import type { AuditionSettings, RecordBlock, StoredDataBlock } from '../dataBlocks/registry';
import { useDeskStore } from '../desk';
import { useGatedStore } from '../PanelParkGate';
import { transportRhythmContext } from '../rhythmRealization';
import { transportTimeline, type TransportSettings } from '../transport';
import { BARE_RHYTHM_SCENE_SOUND, createSceneEvaluator } from './evaluateScene';
import { sceneSessionStore } from './sceneSession';
import {
  COLLECTION_TYPE_ID,
  SCENE_TYPE_ID,
  TRACK_TYPE_ID,
  type CollectionData,
  type SceneData,
  type TrackData,
} from './sceneTypes';
import { sceneViewBlocks } from './sceneViews';

export type SceneEvaluationResult = ReturnType<ReturnType<typeof createSceneEvaluator>['evaluate']>;

export interface SceneEvaluationContextValue {
  activeSceneId: string | null;
  structuralBlocks: readonly StoredDataBlock[];
  evaluation: SceneEvaluationResult | null;
  previewEvaluation: SceneEvaluationResult | null;
}

/**
 * The page evaluation lives in a store (like the desk and the session), so a panel reads it through the
 * same park-gated selector path: a parked panel does not redraw on a musical edit. The evaluation itself
 * is computed and published ungated by the provider, because playback and outputs need it.
 */
type SceneEvaluationStore = ReadonlyStore<SceneEvaluationContextValue | null>;
const SceneEvaluationContext = createContext<SceneEvaluationStore | null>(null);
const emptyEvaluationStore: SceneEvaluationStore = createStore<SceneEvaluationContextValue | null>(
  null
);
const identity = (value: SceneEvaluationContextValue | null) => value;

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

/** The transport fields the evaluator reads (`transportTimeline`, `transportRhythmContext`). */
function sameEvaluatorTransport(a: TransportSettings, b: TransportSettings): boolean {
  return a === b || (a.tempo === b.tempo && a.meter === b.meter && a.pulse === b.pulse);
}

/**
 * The scene evaluation as a DERIVED store. `get()` reads its inputs from their stores (the desk list,
 * the active scene id, the transport settings, the audition settings), compares them with the last ones
 * and recomputes, cached, when one changed, so it can never be older than any of them in any commit,
 * effects included. The KEY is the `structure` view of the desk (`sceneViewBlocks`): the scene, collection,
 * track and object records with their audio mix fields cut, and only the data-blocks those objects use,
 * directly or through other blocks' references, each with its identity kept while unchanged. An edit to a
 * block nothing plays (a new block, a rename, a note edit) or a mix-only edit leaves the key, so nothing is
 * re-evaluated and the value keeps its identity; an edit to a block the scene plays re-evaluates. The
 * evaluator is rebuilt only when the tempo, meter, pulse or audition settings change, not on any other
 * settings write. Subscribers hear every notice
 * of the four stores and re-read; an unchanged value redraws nobody.
 */
export function createSceneEvaluationStore(inputs: {
  desk: ReadonlyStore<{ allDataBlocks: StoredDataBlock[] }>;
  session: ReadonlyStore<{ activeSceneId: string | null }>;
  settings: ReadonlyStore<{ transport: TransportSettings }>;
  audition: ReadonlyStore<AuditionSettings>;
}): ReadonlyStore<SceneEvaluationContextValue | null> {
  let evaluator: ReturnType<typeof createSceneEvaluator> | null = null;
  let evaluatorTransport: TransportSettings | null = null;
  let evaluatorAudition: AuditionSettings | null = null;
  let lastBlocks: readonly StoredDataBlock[] | null = null;
  let lastSceneId: string | null = null;
  let lastEvaluator: ReturnType<typeof createSceneEvaluator> | null = null;
  let last: SceneEvaluationContextValue | null = null;
  let primed = false;

  const get = (): SceneEvaluationContextValue | null => {
    const transport = inputs.settings.get().transport;
    const audition = inputs.audition.get();
    if (
      !evaluator ||
      evaluatorTransport === null ||
      evaluatorAudition === null ||
      !sameEvaluatorTransport(evaluatorTransport, transport) ||
      !shallowRecordEqual(
        evaluatorAudition as unknown as Record<string, unknown>,
        audition as unknown as Record<string, unknown>
      )
    ) {
      evaluatorTransport = transport;
      evaluatorAudition = audition;
      evaluator = createSceneEvaluator({
        settings: { ...audition, loop: false },
        context: {
          pulseUnit: transportRhythmContext(transport).pulseUnit,
          rhythmSound: BARE_RHYTHM_SCENE_SOUND,
        },
        timeline: transportTimeline(transport),
      });
    }
    const blocks = sceneViewBlocks('structure', inputs.desk.get().allDataBlocks);
    const sceneId = inputs.session.get().activeSceneId;
    if (primed && blocks === lastBlocks && sceneId === lastSceneId && evaluator === lastEvaluator) {
      return last;
    }
    primed = true;
    lastBlocks = blocks;
    lastSceneId = sceneId;
    lastEvaluator = evaluator;
    last = {
      activeSceneId: sceneId,
      structuralBlocks: blocks,
      evaluation: sceneId ? evaluator.evaluate(blocks, sceneId) : null,
      previewEvaluation: sceneId
        ? evaluator.evaluate(blocks, sceneId, { includeMuted: true })
        : null,
    };
    return last;
  };

  const subscribeReact = (listener: () => void) => {
    const stops = [inputs.desk, inputs.session, inputs.settings, inputs.audition].map((store) =>
      store.subscribeReact(listener)
    );
    return () => stops.forEach((stop) => stop());
  };
  return {
    get,
    subscribe: (listener) => ({ terminate: subscribeReact(listener) }),
    subscribeReact,
  };
}

/** Creates the derived evaluation store once and publishes it to every panel. Nothing is published in an effect or written in a render. */
export function SceneEvaluationProvider({ children }: { children: ReactNode }) {
  const desk = useDeskStore();
  const settings = useCompositionSettingsStore();
  const [store] = useState(() =>
    createSceneEvaluationStore({
      desk,
      session: sceneSessionStore,
      settings,
      audition: auditionSettingsStore,
    })
  );
  return (
    <SceneEvaluationContext.Provider value={store}>{children}</SceneEvaluationContext.Provider>
  );
}

/**
 * One slice of the shared page scene evaluation (null outside `SceneEvaluationProvider`), through the park gate: the
 * reader redraws only when the slice changes (`Object.is` unless `isEqual` is given). A tempo change builds a new
 * evaluation, so a panel that draws only part of it (quarter-note lengths, warnings) selects that part here.
 */
export function useOptionalSceneEvaluationSelector<S>(
  select: (value: SceneEvaluationContextValue | null) => S,
  isEqual?: (prev: S, next: S) => boolean
): S {
  const store = useGatedStore(useContext(SceneEvaluationContext) ?? emptyEvaluationStore);
  return useStoreSelector(store, select, isEqual);
}

const selectStructuralBlocks = (value: SceneEvaluationContextValue | null) =>
  value?.structuralBlocks ?? null;

/** The shared structural blocks (null outside the provider); the same array across a tempo change. */
export function useSharedStructuralBlocks(): readonly StoredDataBlock[] | null {
  return useOptionalSceneEvaluationSelector(selectStructuralBlocks);
}

/** Returns the shared page scene evaluation when inside `SceneEvaluationProvider`, or null otherwise. Redraws on every new evaluation: prefer a slice. */
export function useOptionalSceneEvaluationContext(): SceneEvaluationContextValue | null {
  return useOptionalSceneEvaluationSelector(identity);
}
