import { useEffect } from 'react';
import { createStore } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { dbToLinearGain } from '../audio/audioSchema';
import { recordAudioTelemetryEvent } from '../audio/audioTelemetryStore';
import type { AudioEngine } from '../audio/types';
import { useOptionalCompositionSettings } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { effectiveReturnBuses } from './sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from './sceneTypes';

export const audioSyncFaultStore = createStore<string | null>(null);

interface SyncedEngineTopology {
  channels: Set<string>;
  groups: Set<string>;
  sends: Map<string, Set<string>>;
}

const syncedTopologyByEngine = new WeakMap<object, SyncedEngineTopology>();

function pruneSyncedTopology(engine: Partial<AudioEngine>, next: SyncedEngineTopology) {
  const prev = syncedTopologyByEngine.get(engine);
  if (prev) {
    for (const oldChannel of prev.channels) {
      if (!next.channels.has(oldChannel)) {
        engine.removeChannel?.(oldChannel);
      }
    }
    for (const oldGroup of prev.groups) {
      if (!next.groups.has(oldGroup)) {
        engine.removeGroupBus?.(oldGroup);
      }
    }
    if (engine.setChannelParam) {
      for (const [busId, oldTargets] of prev.sends.entries()) {
        if (!next.channels.has(busId) && !next.groups.has(busId)) {
          continue;
        }
        const nextTargets = next.sends.get(busId);
        for (const oldTarget of oldTargets) {
          if (!nextTargets?.has(oldTarget)) {
            engine.setChannelParam(busId, `send:${oldTarget}`, 0);
          }
        }
      }
    }
  }
  syncedTopologyByEngine.set(engine, next);
}

/**
 * Pushes the active scene's Master, Return Buses, nested Collection Group Buses, and Track mix state
 * (`gainDb`, `pan`, `mute`, `solo`, `synthPatch`, `inserts`, `sends`) into the persistent
 * `AudioEngine` so live UI edits apply immediately whether transport is stopped or playing.
 */
export function syncSceneToAudioEngine(
  engine: Partial<AudioEngine>,
  blocks: readonly StoredDataBlock[],
  sceneId: string | null
): void {
  const nextTopology: SyncedEngineTopology = {
    channels: new Set(),
    groups: new Set(),
    sends: new Map(),
  };

  if (!sceneId) {
    pruneSyncedTopology(engine, nextTopology);
    return;
  }
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const scene = sceneDataOf(byId.get(sceneId));
  const rootId = scene?.rootCollectionRef?.id;
  if (!scene || !rootId) {
    pruneSyncedTopology(engine, nextTopology);
    return;
  }

  engine.setMasterGainDb?.(scene.masterGainDb === undefined ? 0 : scene.masterGainDb);
  engine.setMasterMute?.(scene.masterMute ?? false);

  const visited = new Set<string>([rootId]);

  const returnBuses = effectiveReturnBuses(scene);
  for (const rb of returnBuses) {
    nextTopology.groups.add(rb.id);
    engine.configureGroupBus?.(rb.id, {
      parentGroupId: null,
      gain: dbToLinearGain(rb.gainDb === undefined ? 0 : rb.gainDb),
      pan: rb.pan ?? 0,
      muted: rb.mute ?? false,
      solo: rb.solo ?? false,
      isReturn: true,
    });
    engine.setGroupInserts?.(rb.id, rb.inserts ?? []);
  }

  const syncSends = (
    busId: string,
    sends: readonly { targetBusId: string; gainDb: number | null; preFader?: boolean }[] | undefined
  ) => {
    const list = sends ?? [];
    const targets = new Set<string>();
    for (const send of list) {
      targets.add(send.targetBusId);
      if (engine.setChannelParam) {
        engine.setChannelParam(busId, `send-pre:${send.targetBusId}`, Boolean(send.preFader));
        const lin = dbToLinearGain(send.gainDb);
        engine.setChannelParam(busId, `send:${send.targetBusId}`, lin);
      }
    }
    if (targets.size > 0) {
      nextTopology.sends.set(busId, targets);
    }
  };

  const walk = (colId: string, parentColId: string | null) => {
    const col = collectionDataOf(byId.get(colId));
    if (!col) {
      return;
    }
    if (colId !== rootId) {
      nextTopology.groups.add(colId);
      engine.configureGroupBus?.(colId, {
        parentGroupId: parentColId === rootId ? null : parentColId,
        gain: dbToLinearGain(col.gainDb === undefined ? 0 : col.gainDb),
        pan: col.pan ?? 0,
        muted: col.mute,
        solo: col.solo ?? false,
      });
      engine.setGroupInserts?.(colId, col.inserts ?? []);
      syncSends(colId, col.sends);
    }

    for (const member of col.memberRefs) {
      const block = byId.get(member.id);
      if (!block || visited.has(block.id)) {
        continue;
      }
      const track = trackDataOf(block);
      if (track) {
        visited.add(block.id);
        nextTopology.channels.add(block.id);
        engine.configureChannel?.(block.id, {
          groupId: colId === rootId ? null : colId,
          gain: dbToLinearGain(track.gainDb === undefined ? 0 : track.gainDb),
          pan: track.pan ?? 0,
          muted: track.mute,
          solo: track.solo ?? false,
          synthPatch: track.synthPatch,
        });
        engine.setChannelInserts?.(block.id, track.inserts ?? []);
        syncSends(block.id, track.sends);
      } else if (collectionDataOf(block)) {
        visited.add(block.id);
        walk(block.id, colId);
      }
    }
  };

  walk(rootId, null);
  pruneSyncedTopology(engine, nextTopology);
}

const lastSyncedByEngine = new WeakMap<
  object,
  { blocks: readonly StoredDataBlock[]; sceneId: string | null }
>();

export function useSceneAudioSync(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null
): void {
  const engine = useAudioEngine();
  const settingsCtx = useOptionalCompositionSettings();
  const soloInFront = settingsCtx?.settings.soloInFront ?? false;
  const soloInFrontDimDb = settingsCtx?.settings.soloInFrontDimDb ?? -18;
  useEffect(() => {
    engine.setSoloInFront?.(soloInFront, soloInFrontDimDb);
  }, [engine, soloInFront, soloInFrontDimDb]);
  useEffect(() => {
    const prev = lastSyncedByEngine.get(engine);
    if (prev && prev.blocks === blocks && prev.sceneId === sceneId) {
      return;
    }
    lastSyncedByEngine.set(engine, { blocks, sceneId });
    try {
      syncSceneToAudioEngine(engine, blocks, sceneId);
      if (audioSyncFaultStore.get() !== null) {
        audioSyncFaultStore.set(null);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Audio sync error.';
      audioSyncFaultStore.set(msg);
      recordAudioTelemetryEvent('sync-fault', msg);
    }
  }, [engine, blocks, sceneId]);
}
