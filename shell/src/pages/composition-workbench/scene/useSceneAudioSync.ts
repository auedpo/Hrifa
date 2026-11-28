import { useEffect } from 'react';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { dbToLinearGain } from '../audio/audioSchema';
import type { AudioEngine } from '../audio/types';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { effectiveReturnBuses } from './sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from './sceneTypes';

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
  if (!sceneId) {
    return;
  }
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const scene = sceneDataOf(byId.get(sceneId));
  const rootId = scene?.rootCollectionRef?.id;
  if (!scene || !rootId) {
    return;
  }

  engine.setMasterGainDb?.(scene.masterGainDb === undefined ? 0 : scene.masterGainDb);
  engine.setMasterMute?.(scene.masterMute ?? false);

  const visited = new Set<string>([rootId]);
  let hasReverbSend = false;

  const syncSends = (
    busId: string,
    sends: readonly { targetBusId: string; gainDb: number | null }[] | undefined
  ) => {
    if (!engine.setChannelParam) {
      return;
    }
    const list = sends ?? [];
    for (const send of list) {
      const lin = dbToLinearGain(send.gainDb);
      if (send.targetBusId === 'reverb' && lin > 0) {
        hasReverbSend = true;
      }
      engine.setChannelParam(busId, `send:${send.targetBusId}`, lin);
    }
  };

  const walk = (colId: string, parentColId: string | null) => {
    const col = collectionDataOf(byId.get(colId));
    if (!col) {
      return;
    }
    if (colId !== rootId) {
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

  const returnBuses = effectiveReturnBuses(scene);
  for (const rb of returnBuses) {
    engine.configureGroupBus?.(rb.id, {
      parentGroupId: null,
      gain: dbToLinearGain(rb.gainDb === undefined ? 0 : rb.gainDb),
      pan: rb.pan ?? 0,
      muted: rb.mute ?? false,
      solo: rb.solo ?? false,
    });
    engine.setGroupInserts?.(rb.id, rb.inserts ?? []);
    if (rb.id === 'reverb') {
      const wet = rb.mute
        ? 0
        : Math.min(1, dbToLinearGain(rb.gainDb === undefined ? 0 : rb.gainDb));
      if (rb.mute) {
        engine.setReverbPreset?.('dry', 0);
      } else if (hasReverbSend || rb.reverbPreset) {
        engine.setReverbPreset?.(rb.reverbPreset ?? 'hall', wet);
      }
    }
  }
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
  useEffect(() => {
    const prev = lastSyncedByEngine.get(engine);
    if (prev && prev.blocks === blocks && prev.sceneId === sceneId) {
      return;
    }
    lastSyncedByEngine.set(engine, { blocks, sceneId });
    syncSceneToAudioEngine(engine, blocks, sceneId);
  }, [engine, blocks, sceneId]);
}
