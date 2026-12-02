import type { InsertFxSlot, SendConfig } from '../audio/audioSchema';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { DEFAULT_TRACK_PALETTE } from './arrangerLanes';
import { computeSceneMixRouting } from './mixRouting';
import { returnBusesOf } from './returnTrackOps';
import {
  collectionDataOf,
  sceneDataOf,
  trackDataOf,
  type ReturnBusData,
  type TrackColor,
} from './sceneTypes';

export interface SendBusDefinition {
  id: string;
  label: string;
  colorHue: TrackColor;
}

export const DEFAULT_SEND_BUSES: readonly SendBusDefinition[] = [
  { id: 'reverb', label: 'Rev', colorHue: 'violet' },
  { id: 'delay', label: 'Dly', colorHue: 'cyan' },
];

export interface ClosingGroupRef {
  id: string;
  name: string;
  color: TrackColor | null;
}

export interface MixerStripItem {
  id: string;
  num: number;
  kind: 'group' | 'track';
  parentId: string | null;
  name: string;
  depth: number;
  color: TrackColor | null;
  gainDb: number | null;
  pan: number;
  mute: boolean;
  inheritedMute: boolean;
  muted: boolean;
  solo: boolean;
  inheritedSolo: boolean;
  passThroughSolo: boolean;
  audible: boolean;
  inserts: InsertFxSlot[];
  sends: SendConfig[];
  folded: boolean;
  descendantCount: number;
  groupOpen: boolean;
  closingGroups: ClosingGroupRef[];
}

export interface SceneMixerSnapshot {
  strips: MixerStripItem[];
  returnBuses: ReturnBusData[];
  masterGainDb: number | null;
  masterMute: boolean;
  sendBuses: SendBusDefinition[];
}

interface RawStripEntry {
  id: string;
  num: number;
  kind: 'group' | 'track';
  parentId: string | null;
  name: string;
  depth: number;
  color: TrackColor | null;
  gainDb: number | null;
  pan: number;
  mute: boolean;
  solo: boolean;
  inserts: InsertFxSlot[];
  sends: SendConfig[];
  folded: boolean;
  childIds: string[];
  ancestors: { id: string; name: string; color: TrackColor | null }[];
}

/**
 * Builds the DockStage Mixer snapshot (flat left-to-right channel strips, REAPER-style open `||`
 * and snipped closing-tab markers, right-aligned Return Tracks, and Master bus state), separate from
 * legacy `MixerNode.tsx`.
 */
export function buildSceneMixerSnapshot(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null,
  foldedIds: ReadonlySet<string> = new Set()
): SceneMixerSnapshot {
  if (!sceneId) {
    return {
      strips: [],
      returnBuses: [],
      masterGainDb: 0,
      masterMute: false,
      sendBuses: [...DEFAULT_SEND_BUSES],
    };
  }
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const scene = sceneDataOf(byId.get(sceneId));
  const rootId = scene?.rootCollectionRef?.id;
  const returnBuses = returnBusesOf(blocks, sceneId);
  const baseSendBuses: SendBusDefinition[] = returnBuses.map((rb, idx) => ({
    id: rb.id,
    label: rb.name.length > 7 ? rb.name.slice(0, 6) : rb.name,
    colorHue: rb.color ?? DEFAULT_TRACK_PALETTE[(idx + 3) % DEFAULT_TRACK_PALETTE.length],
  }));

  if (!scene || !rootId || !collectionDataOf(byId.get(rootId))) {
    return {
      strips: [],
      returnBuses,
      masterGainDb: scene?.masterGainDb ?? 0,
      masterMute: scene?.masterMute ?? false,
      sendBuses: baseSendBuses,
    };
  }

  const routing = computeSceneMixRouting(blocks, sceneId);
  const rawEntries: RawStripEntry[] = [];
  const seen = new Set<string>([rootId]);
  const extraSendIds = new Set<string>();
  let numCounter = 1;
  let colorCounter = 0;

  const walk = (
    colId: string,
    parentColId: string | null,
    depth: number,
    ancestors: { id: string; name: string; color: TrackColor | null }[],
    hiddenByFold: boolean
  ): number => {
    const colBlock = byId.get(colId);
    const col = collectionDataOf(colBlock);
    if (!colBlock || !col) {
      return 0;
    }

    const collectSends = (sends: SendConfig[] | undefined) => {
      for (const s of sends ?? []) {
        extraSendIds.add(s.targetBusId);
      }
      return sends ?? [];
    };

    let groupColor: TrackColor | null = null;

    if (colId !== rootId) {
      const colNum = numCounter++;
      groupColor = DEFAULT_TRACK_PALETTE[colorCounter % DEFAULT_TRACK_PALETTE.length];
      colorCounter += 1;
      const folded = foldedIds.has(colId);
      if (!hiddenByFold) {
        rawEntries.push({
          id: colBlock.id,
          num: colNum,
          kind: 'group',
          parentId: parentColId === rootId ? null : parentColId,
          name: colBlock.name,
          depth,
          color: groupColor,
          gainDb: col.gainDb === undefined ? 0 : col.gainDb,
          pan: col.pan ?? 0,
          mute: col.mute,
          solo: col.solo ?? false,
          inserts: col.inserts ?? [],
          sends: collectSends(col.sends),
          folded,
          childIds: col.memberRefs.map((r) => r.id),
          ancestors: [...ancestors, { id: colBlock.id, name: colBlock.name, color: groupColor }],
        });
      }
    }

    const nextAncestors =
      colId === rootId || !colBlock
        ? ancestors
        : [...ancestors, { id: colBlock.id, name: colBlock.name, color: groupColor }];
    const nextDepth = colId === rootId ? 0 : depth + 1;
    const foldDown = hiddenByFold || foldedIds.has(colId);
    let descendants = 0;

    for (const member of col.memberRefs) {
      const block = byId.get(member.id);
      if (!block || seen.has(block.id)) {
        continue;
      }
      const track = trackDataOf(block);
      if (track?.isReturn === true) {
        seen.add(block.id); // drawn on the right as a return strip, not among the channel strips
        continue;
      }
      if (track) {
        seen.add(block.id);
        const trackNum = numCounter++;
        const color =
          track.color !== undefined
            ? track.color
            : DEFAULT_TRACK_PALETTE[colorCounter % DEFAULT_TRACK_PALETTE.length];
        colorCounter += 1;
        descendants += 1;
        if (!foldDown) {
          rawEntries.push({
            id: block.id,
            num: trackNum,
            kind: 'track',
            parentId: colId === rootId ? null : colId,
            name: block.name,
            depth: nextDepth,
            color,
            gainDb: track.gainDb === undefined ? 0 : track.gainDb,
            pan: track.pan ?? 0,
            mute: track.mute,
            solo: track.solo ?? false,
            inserts: track.inserts ?? [],
            sends: collectSends(track.sends),
            folded: false,
            childIds: [],
            ancestors: nextAncestors,
          });
        }
      } else if (collectionDataOf(block)) {
        seen.add(block.id);
        descendants += 1 + walk(block.id, colId, nextDepth, nextAncestors, foldDown);
      }
    }

    return descendants;
  };

  const descendantCountMap = new Map<string, number>();
  const countSubtree = (colId: string, visited = new Set<string>()): number => {
    if (visited.has(colId)) {
      return 0;
    }
    visited.add(colId);
    const col = collectionDataOf(byId.get(colId));
    if (!col) {
      return 0;
    }
    let count = 0;
    for (const member of col.memberRefs) {
      const block = byId.get(member.id);
      if (!block) {
        continue;
      }
      if (trackDataOf(block)) {
        count += 1;
      } else if (collectionDataOf(block)) {
        count += 1 + countSubtree(block.id, visited);
      }
    }
    descendantCountMap.set(colId, count);
    return count;
  };
  countSubtree(rootId);

  walk(rootId, null, 0, [], false);

  const strips: MixerStripItem[] = rawEntries.map((entry, idx) => {
    const busMix = routing.buses.get(entry.id);
    const nextEntry = rawEntries[idx + 1];
    const nextAncestorIds = new Set(nextEntry?.ancestors.map((a) => a.id) ?? []);
    const closingGroups: ClosingGroupRef[] = entry.ancestors
      .filter((a) => !nextAncestorIds.has(a.id) && (entry.kind !== 'group' || a.id !== entry.id))
      .reverse();
    const descendantCount = descendantCountMap.get(entry.id) ?? 0;
    const groupOpen = entry.kind === 'group' && !entry.folded && descendantCount > 0;
    const mute = entry.mute;
    const inheritedMute = busMix?.inheritedMute ?? false;
    const solo = entry.solo;
    const inheritedSolo = busMix?.inheritedSolo ?? false;
    const passThroughSolo = busMix?.passThroughSolo ?? false;

    return {
      id: entry.id,
      num: entry.num,
      kind: entry.kind,
      parentId: entry.parentId,
      name: entry.name,
      depth: entry.depth,
      color: entry.color,
      gainDb: entry.gainDb,
      pan: entry.pan,
      mute,
      inheritedMute,
      muted: busMix?.effectiveMuted ?? (mute || inheritedMute),
      solo,
      inheritedSolo,
      passThroughSolo,
      audible: busMix?.audible ?? !(mute || inheritedMute),
      inserts: entry.inserts,
      sends: entry.sends,
      folded: entry.folded,
      descendantCount,
      groupOpen,
      closingGroups,
    };
  });

  const sendBuses: SendBusDefinition[] = [...baseSendBuses];
  for (const id of extraSendIds) {
    if (!sendBuses.some((s) => s.id === id)) {
      sendBuses.push({
        id,
        label: id.slice(0, 6),
        colorHue: 'blue',
      });
    }
  }

  return {
    strips,
    returnBuses,
    masterGainDb: scene.masterGainDb === undefined ? 0 : scene.masterGainDb,
    masterMute: scene.masterMute ?? false,
    sendBuses,
  };
}
