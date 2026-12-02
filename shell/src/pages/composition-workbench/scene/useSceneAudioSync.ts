import { useEffect } from 'react';
import { createStore } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { dbToLinearGain } from '../audio/audioSchema';
import { recordAudioTelemetryEvent } from '../audio/audioTelemetryStore';
import type { AudioEngine } from '../audio/types';
import { useOptionalCompositionSettings } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { returnBusOf, returnTracksOf } from './returnTrackOps';
import {
  collectionDataOf,
  objectDataOf,
  sceneDataOf,
  type TrackData,
  trackDataOf,
} from './sceneTypes';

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

let warnedSendLoop = false;

interface SendCollection {
  /** Ids that at least one send points at. */
  targets: Set<string>;
  /** `source>target` keys of sends that close a loop (the ops refuse loops: a safety net). */
  closing: Set<string>;
}

/** Walks the scene's tracks and groups: collects send targets and sends that close a loop. */
function collectSendTargets(
  byId: ReadonlyMap<string, StoredDataBlock>,
  rootId: string
): SendCollection {
  const edges = new Map<string, string[]>();
  const routing = new Set<string>(); // `child>parent`: a member's output into its group, never dropped
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) {
      return;
    }
    seen.add(id);
    const block = byId.get(id);
    const col = collectionDataOf(block);
    const sends = (trackDataOf(block) ?? col)?.sends;
    if (sends && sends.length > 0 && id !== rootId) {
      edges.set(id, [...(edges.get(id) ?? []), ...sends.map((send) => send.targetBusId)]);
    }
    for (const member of col?.memberRefs ?? []) {
      if (id !== rootId) {
        // A child's output goes into its parent group: an edge, so a group sending into its own member loops.
        edges.set(member.id, [...(edges.get(member.id) ?? []), id]);
        routing.add(`${member.id}>${id}`);
      }
      visit(member.id);
    }
  };
  visit(rootId);
  const targets = new Set<string>();
  const closing = new Set<string>();
  const state = new Map<string, 1 | 2>(); // 1 = on the DFS stack, 2 = done
  const path: string[] = [];
  const dfs = (id: string) => {
    state.set(id, 1);
    path.push(id);
    for (const target of edges.get(id) ?? []) {
      if (state.get(target) === 1 || target === id) {
        const key = `${id}>${target}`;
        if (routing.has(key)) {
          // The loop closes through a member's routing: the sends along the cycle are what get dropped.
          const cycle = [...path.slice(Math.max(path.indexOf(target), 0)), target];
          for (let i = 0; i + 1 < cycle.length; i += 1) {
            const edge = `${cycle[i]}>${cycle[i + 1]}`;
            if (!routing.has(edge)) {
              closing.add(edge);
            }
          }
        } else {
          closing.add(key);
        }
        continue;
      }
      targets.add(target);
      if (!state.has(target)) {
        dfs(target);
      }
    }
    path.pop();
    state.set(id, 2);
  };
  for (const id of edges.keys()) {
    if (!state.has(id)) {
      dfs(id);
    }
  }
  if (closing.size > 0 && !warnedSendLoop) {
    warnedSendLoop = true;
    const dropped = Array.from(closing).join(', ');
    recordAudioTelemetryEvent('sync-fault', `Dropped sends that close a loop: ${dropped}`);
  }
  return { targets, closing };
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
  engine.setMasterInserts?.(scene.masterInserts ?? []);

  const visited = new Set<string>([rootId]);

  // Every track or group that a send points at (return track or not) is a send target: it gets an input
  // group named by its id, carrying its own inserts, gain, pan, mute and solo, and its own clips play on
  // a plain channel of the same id that feeds that group at unity (M4e b2).
  const { targets: sendTargets, closing: closingSends } = collectSendTargets(byId, rootId);
  const configureClipChannel = (
    id: string,
    groupId: string,
    solo: boolean,
    synthPatch: TrackData['synthPatch']
  ) => {
    nextTopology.channels.add(id);
    engine.configureChannel?.(id, { groupId, gain: 1, pan: 0, muted: false, solo, synthPatch });
    engine.setChannelInserts?.(id, []);
  };
  const clipTrackIds = new Set<string>();
  for (const block of blocks) {
    const trackRef = objectDataOf(block)?.trackRef;
    if (trackRef) {
      clipTrackIds.add(trackRef.id);
    }
  }
  const prevTopology = syncedTopologyByEngine.get(engine);
  // A group that is no longer a send target or return (the track went back to plain) goes BEFORE the walk,
  // so the track's sends land on its plain channel in this same sync, not on a group that is about to go.
  if (prevTopology) {
    for (const oldGroup of Array.from(prevTopology.groups)) {
      const oldTrack = trackDataOf(byId.get(oldGroup));
      if (oldTrack && oldTrack.isReturn !== true && !sendTargets.has(oldGroup)) {
        engine.removeGroupBus?.(oldGroup);
        prevTopology.groups.delete(oldGroup);
      }
    }
  }
  // A plain channel that becomes the clip channel of a group must stop feeding its old targets, or they
  // are fed twice (once here, once through the group's own sends). Zeroed before the group exists, because
  // once it does, a send write by this id lands on the group.
  const clearOldChannelSends = (id: string) => {
    if (!engine.setChannelParam || !prevTopology || prevTopology.groups.has(id)) {
      return;
    }
    for (const oldTarget of prevTopology.sends.get(id) ?? []) {
      engine.setChannelParam(id, `send:${oldTarget}`, 0);
    }
  };
  const returnBlocks = returnTracksOf(blocks, sceneId);
  for (const block of returnBlocks) {
    const rb = returnBusOf(block);
    const track = trackDataOf(block);
    visited.add(block.id);
    if (clipTrackIds.has(rb.id)) {
      clearOldChannelSends(rb.id);
    }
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
    if (clipTrackIds.has(rb.id)) {
      configureClipChannel(rb.id, rb.id, false, track?.synthPatch);
    }
  }

  const syncSends = (
    busId: string,
    sends: readonly { targetBusId: string; gainDb: number | null; preFader?: boolean }[] | undefined
  ) => {
    const isDropped = (target: string) => closingSends.has(`${busId}>${target}`);
    const list = (sends ?? []).filter((send) => !isDropped(send.targetBusId));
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
      if (track?.isReturn === true) {
        visited.add(block.id); // already configured above as a return group
        continue;
      }
      if (track && sendTargets.has(block.id)) {
        visited.add(block.id);
        clearOldChannelSends(block.id);
        nextTopology.groups.add(block.id);
        engine.configureGroupBus?.(block.id, {
          parentGroupId: colId === rootId ? null : colId,
          gain: dbToLinearGain(track.gainDb === undefined ? 0 : track.gainDb),
          pan: track.pan ?? 0,
          muted: track.mute,
          solo: track.solo ?? false,
          isReturn: false,
        });
        engine.setGroupInserts?.(block.id, track.inserts ?? []);
        syncSends(block.id, track.sends);
        configureClipChannel(block.id, block.id, track.solo ?? false, track.synthPatch);
      } else if (track) {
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

  for (const block of returnBlocks) {
    syncSends(block.id, trackDataOf(block)?.sends);
  }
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
