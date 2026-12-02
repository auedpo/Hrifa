import {
  createDiscreteRollRows,
  type PianoRollNote,
  type RollRowDescriptor,
  type RollRows,
} from '../../components/PianoRoll';
import { pitchFromMidicents } from '../../lib/pitch-output/pitch';
import type { PacketBlock } from './dataBlock';
import { DATA_BLOCK_SCHEMA_VERSION } from './dataBlocks/registry';
import { blankFrame } from './dataBlocks/types/blank';
import { NOTES_TYPE_ID } from './dataBlocks/types/notes';
import { rhythmPulseLength } from './dataBlocks/types/rhythm';
import type { NoteEventValue } from './melodicization';
import type { DataItem, DataPacket, Provenance } from './model';
import {
  multiplyRational,
  rationalFromNumber,
  rationalToNumber,
  type MusicalDuration,
} from './musicalTime';
import { noteLabel } from './notesEdits';
import { DEFAULT_TIME_SIGNATURE, withNotesProperties } from './notesProperties';
import { rhythmOrigin } from './rhythmFrame';
import { rhythmAttacks, type RhythmStep } from './rhythmRealization';
import {
  DEFAULT_VOICE_MIDICENTS,
  RHYTHM_GUTTER_WIDTH,
  voiceFromItemProvenance,
  withRhythmVoiceProvenance,
  type RhythmVoiceInfo,
} from './rhythmRollModel';

export const RHYTHM_EDIT_OPERATION = 'edit-rhythm';
export const CONVERT_TO_NOTES_TRANSFORMATION = 'convert-to-notes';
export const DEFAULT_RHYTHM_VELOCITY = 0.85;
export const BARE_RHYTHM_PITCH_MC = 6000;

export interface RhythmLaneDef {
  id: string;
  label: string;
  order: number;
}

export interface RhythmLaneHit {
  id: string;
  laneId: string;
  startPulses: number;
  durationPulses: number;
  velocity: number;
  provenance: Provenance[];
}

export interface RhythmLanesMetadata {
  version: 1;
  itemsSignature: string;
  lanes: RhythmLaneDef[];
  hits: RhythmLaneHit[];
}

export interface RhythmAttackEntry {
  id: string;
  rowId: string;
  startQuarters: number;
  durationQuarters: number;
  velocity: number;
  /** True when the user explicitly drew or resized this hit's duration (emits a rest if shorter than the gap). */
  explicitDuration?: boolean;
  provenance: Provenance[];
}

export interface RhythmPacketRollView {
  rows: RollRows;
  notes: PianoRollNote[];
  entries: RhythmAttackEntry[];
  voices: RhythmVoiceInfo[];
  voiceByRowId: ReadonlyMap<string, RhythmVoiceInfo>;
  pulseQuarters: number;
  durationQuarters: number;
}

function cleanPulse(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Number.isInteger(rounded) ? rounded : rounded;
}

export function clampRhythmVelocity(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_RHYTHM_VELOCITY;
  }
  return Math.min(1, Math.max(0.01, Math.round(value * 1e4) / 1e4));
}

/** Signature of `packet.items` values used to detect stale `metadata.rhythmLanes` after 1D transforms. */
export function rhythmItemsSignature(source: DataPacket): string {
  if (source.domain === 'rhythmPattern') {
    const bits = (source.items[0]?.value as { bits?: number[] } | undefined)?.bits ?? [];
    return `pattern:${bits.map((b) => (b ? '1' : '0')).join('')}`;
  }
  return source.items
    .map((item) => `${cleanPulse(Number(item.value))}${item.tie ? '~' : ''}`)
    .join(',');
}

/** Reads `packet.metadata.rhythmLanes` when valid and matching `packet.items`, else `null`. */
export function readRhythmLanesMetadata(source: DataPacket): RhythmLanesMetadata | null {
  const raw = source.metadata?.rhythmLanes as Partial<RhythmLanesMetadata> | undefined;
  if (
    !raw ||
    raw.version !== 1 ||
    !Array.isArray(raw.lanes) ||
    !Array.isArray(raw.hits) ||
    typeof raw.itemsSignature !== 'string' ||
    raw.itemsSignature !== rhythmItemsSignature(source)
  ) {
    return null;
  }
  const lanes: RhythmLaneDef[] = [];
  for (const lane of raw.lanes) {
    if (
      lane &&
      typeof lane.id === 'string' &&
      lane.id.length > 0 &&
      typeof lane.label === 'string' &&
      typeof lane.order === 'number' &&
      Number.isFinite(lane.order)
    ) {
      lanes.push({ id: lane.id, label: lane.label, order: lane.order });
    }
  }
  const hits: RhythmLaneHit[] = [];
  for (const hit of raw.hits) {
    if (
      hit &&
      typeof hit.id === 'string' &&
      typeof hit.laneId === 'string' &&
      hit.laneId.length > 0 &&
      typeof hit.startPulses === 'number' &&
      Number.isFinite(hit.startPulses) &&
      typeof hit.durationPulses === 'number' &&
      Number.isFinite(hit.durationPulses)
    ) {
      hits.push({
        id: hit.id,
        laneId: hit.laneId,
        startPulses: Math.max(0, cleanPulse(hit.startPulses)),
        durationPulses: Math.max(1 / 64, cleanPulse(hit.durationPulses)),
        velocity: clampRhythmVelocity(hit.velocity),
        provenance: Array.isArray(hit.provenance) ? [...hit.provenance] : [],
      });
    }
  }
  return {
    version: 1,
    itemsSignature: raw.itemsSignature,
    lanes,
    hits,
  };
}

/**
 * Maps each composited pulse onset (in pulses from 0) to the maximum velocity across coinciding
 * lanes (S2/S4), or `null` when the packet has no valid `metadata.rhythmLanes`.
 */
export function compositedOnsetVelocities(source: DataPacket): Map<number, number> | null {
  const meta = readRhythmLanesMetadata(source);
  if (!meta) {
    return null;
  }
  const map = new Map<number, number>();
  for (const hit of meta.hits) {
    const key = cleanPulse(hit.startPulses);
    const vel = clampRhythmVelocity(hit.velocity);
    const prev = map.get(key);
    if (prev === undefined || vel > prev) {
      map.set(key, vel);
    }
  }
  return map;
}

function stepsFromRhythmPacket(source: DataPacket): RhythmStep[] {
  if (source.domain === 'rhythmPattern') {
    const bits = (source.items[0]?.value as { bits?: number[] } | undefined)?.bits ?? [];
    return bits.map((bit, index) => ({
      duration: bit ? 1 : -1,
      itemId: `${source.items[0]?.id ?? 'pattern'}:${index}`,
    }));
  }
  return source.items.map((item) => ({
    duration: Number(item.value),
    tie: item.tie,
    itemId: item.id,
  }));
}

function laneMarkerFor(index: number) {
  const markers = ['root', 'prime-3', 'prime-5', 'prime-7', 'prime-high'] as const;
  return markers[Math.abs(index) % markers.length];
}

/**
 * Projects a `rhythm` data-block (`list | duration` or `rhythmPattern`) onto `RollRows` for
 * direct editing in `RhythmRollEditor` (`editorId: 'rhythm-roll'`).
 */
export function rhythmPacketToRoll(
  source: DataPacket,
  fallbackPulse: MusicalDuration,
  options?: { minLanes?: number }
): RhythmPacketRollView {
  const pulse = rhythmPulseLength(source, fallbackPulse);
  const pulseQuarters = Math.max(1 / 128, rationalToNumber(pulse.quarterNotes));
  const minLanes = Math.max(1, Math.trunc(options?.minLanes ?? 4));
  const stored = readRhythmLanesMetadata(source);

  let rawEntries: Array<{
    id: string;
    startQuarters: number;
    durationQuarters: number;
    velocity: number;
    explicitDuration?: boolean;
    provenance: Provenance[];
    voice: Omit<RhythmVoiceInfo, 'defaultMidicents' | 'defaultPitch'>;
  }>;
  let spanPulses = 0;

  const voiceOrder = new Map<string, RhythmVoiceInfo>();
  const defaultMc = (idx: number) => DEFAULT_VOICE_MIDICENTS[idx] ?? 6000;

  if (stored !== null) {
    stored.lanes.forEach((lane, idx) => {
      voiceOrder.set(lane.id, {
        id: lane.id,
        label: lane.label,
        order: lane.order,
        marker: laneMarkerFor(idx),
        defaultMidicents: 6000,
        defaultPitch: pitchFromMidicents(6000),
      });
    });
    rawEntries = stored.hits.map((hit) => {
      const provVoice = voiceFromItemProvenance({ provenance: hit.provenance });
      const known = voiceOrder.get(hit.laneId);
      const voice = known
        ? { id: known.id, label: known.label, order: known.order, marker: known.marker }
        : (provVoice ?? {
            id: hit.laneId,
            label: hit.laneId.startsWith('voice:') ? hit.laneId.slice(6) : hit.laneId,
            order: 1000 + voiceOrder.size + 1,
            marker: laneMarkerFor(voiceOrder.size),
          });
      if (!voiceOrder.has(voice.id)) {
        voiceOrder.set(voice.id, {
          ...voice,
          defaultMidicents: 6000,
          defaultPitch: pitchFromMidicents(6000),
        });
      }
      const endP = hit.startPulses + hit.durationPulses;
      if (endP > spanPulses) {
        spanPulses = endP;
      }
      return {
        id: hit.id,
        startQuarters: hit.startPulses * pulseQuarters,
        durationQuarters: Math.max(pulseQuarters * 0.25, hit.durationPulses * pulseQuarters),
        velocity: clampRhythmVelocity(hit.velocity),
        explicitDuration: true,
        provenance: [...hit.provenance],
        voice,
      };
    });
  } else {
    const cyclic = source.frame?.topology === 'cyclic';
    const steps = stepsFromRhythmPacket(source);
    const realized = rhythmAttacks(steps, rhythmOrigin(source), { cyclic });
    spanPulses = realized.spanPulses;

    const itemById = new Map<string, DataItem>();
    for (const item of source.items) {
      itemById.set(item.id, item);
    }

    rawEntries = realized.attacks.map((attack, index) => {
      const srcItem = attack.itemId ? itemById.get(attack.itemId) : undefined;
      const prov = srcItem ? voiceFromItemProvenance({ provenance: srcItem.provenance }) : null;
      const voice = prov ?? {
        id: 'voice:1',
        label: '1',
        order: 1001,
        marker: 'root',
      };
      const startQuarters = Math.max(0, attack.atPulses * pulseQuarters);
      const durationQuarters = Math.max(pulseQuarters * 0.25, attack.slotPulses * pulseQuarters);
      return {
        id: attack.itemId ?? `attack:${index}`,
        startQuarters,
        durationQuarters,
        velocity: DEFAULT_RHYTHM_VELOCITY,
        provenance: srcItem ? [...srcItem.provenance] : [],
        voice,
      };
    });

    for (const entry of rawEntries) {
      if (!voiceOrder.has(entry.voice.id)) {
        voiceOrder.set(entry.voice.id, {
          ...entry.voice,
          defaultMidicents: 6000,
          defaultPitch: pitchFromMidicents(6000),
        });
      }
    }
  }

  const orderedVoices = [...voiceOrder.values()];
  const usedIds = new Set(orderedVoices.map((v) => v.id));
  const usedLabels = new Set(orderedVoices.map((v) => v.label));
  let slot = 1;
  while (orderedVoices.length < minLanes) {
    let label = String(slot);
    while (usedLabels.has(label)) {
      slot += 1;
      label = String(slot);
    }
    const id = `voice:${slot}`;
    if (!usedIds.has(id)) {
      usedIds.add(id);
      usedLabels.add(label);
      orderedVoices.push({
        id,
        label,
        order: 1000 + slot,
        marker: 'root',
        defaultMidicents: 6000,
        defaultPitch: pitchFromMidicents(6000),
      });
    }
    slot += 1;
  }
  // Sort AFTER filling default slots so adding a hit to another lane never jumps rows around,
  // and assign default pitches by final sorted row index so pitches stay stable on first hit.
  orderedVoices.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  orderedVoices.forEach((voice, idx) => {
    const mc = defaultMc(idx);
    voice.defaultMidicents = mc;
    voice.defaultPitch = pitchFromMidicents(mc);
  });

  const voiceByRowId = new Map<string, RhythmVoiceInfo>();
  const descriptors: Array<Omit<RollRowDescriptor, 'index'>> = orderedVoices.map((voice) => {
    voiceByRowId.set(voice.id, voice);
    const hitCount = rawEntries.filter((e) => e.voice.id === voice.id).length;
    return {
      id: voice.id,
      label: voice.label,
      sublabel: hitCount > 0 ? `${hitCount} hits` : 'empty',
      tone: 'voice',
      marker: voice.marker,
      pitchMidicents: voice.defaultMidicents,
      pitch: voice.defaultPitch,
    };
  });

  const rows = createDiscreteRollRows({
    kind: 'rhythm',
    rows: descriptors,
    gutterWidth: RHYTHM_GUTTER_WIDTH,
  });

  // Legacy packets without metadata.rhythmLanes: a hit shorter than the gap to the next attack
  // means the packet holds an explicit rest after it; flag it so attacksToRhythmPacket re-emits
  // that rest instead of folding it into the gap.
  const entries: RhythmAttackEntry[] = rawEntries.map((entry, i) => {
    const next = rawEntries[i + 1];
    const shortened =
      entry.explicitDuration ||
      next === undefined ||
      entry.startQuarters + entry.durationQuarters < next.startQuarters - 1e-6;
    return {
      id: entry.id,
      rowId: entry.voice.id,
      startQuarters: entry.startQuarters,
      durationQuarters: entry.durationQuarters,
      velocity: entry.velocity,
      provenance: entry.provenance,
      ...(shortened ? { explicitDuration: true } : {}),
    };
  });

  const notes: PianoRollNote[] = entries.map((entry, idx) => {
    const voice = voiceByRowId.get(entry.rowId)!;
    return {
      id: entry.id,
      start: entry.startQuarters,
      duration: entry.durationQuarters,
      pitchMidicents: voice.defaultMidicents,
      pitch: voice.defaultPitch,
      rowId: entry.rowId,
      label: `${voice.label} · ${idx + 1}`,
      velocity: entry.velocity,
    };
  });

  const extentPulses = source.frame?.extent ?? spanPulses;
  const maxEntryEnd = entries.reduce(
    (m, e) => Math.max(m, e.startQuarters + e.durationQuarters),
    0
  );
  const durationQuarters = Math.max(4, extentPulses * pulseQuarters, maxEntryEnd + 1);

  return {
    rows,
    notes,
    entries,
    voices: orderedVoices,
    voiceByRowId,
    pulseQuarters,
    durationQuarters,
  };
}

function buildLaneMetadata(
  basePacket: DataPacket,
  attacks: ReadonlyArray<{
    id: string;
    rowId?: string;
    startQuarters: number;
    durationQuarters?: number;
    velocity?: number;
    provenance: Provenance[];
  }>,
  pulseQuarters: number,
  resultPacket: DataPacket,
  explicitLanes?: readonly RhythmLaneDef[]
): RhythmLanesMetadata {
  const existingLanes = explicitLanes ?? readRhythmLanesMetadata(basePacket)?.lanes ?? [];
  const laneMap = new Map<string, RhythmLaneDef>();
  for (const lane of existingLanes) {
    laneMap.set(lane.id, { id: lane.id, label: lane.label, order: lane.order });
  }

  const hits: RhythmLaneHit[] = attacks.map((entry) => {
    const provVoice = voiceFromItemProvenance({ provenance: entry.provenance });
    const laneId = entry.rowId ?? provVoice?.id ?? 'voice:1';
    if (!laneMap.has(laneId)) {
      const slotMatch = /^voice:(\d+)$/.exec(laneId);
      const slotNum = slotMatch ? Number(slotMatch[1]) : laneMap.size + 1;
      laneMap.set(
        laneId,
        provVoice
          ? { id: laneId, label: provVoice.label, order: provVoice.order }
          : { id: laneId, label: String(slotNum), order: 1000 + slotNum }
      );
    }
    return {
      id: entry.id,
      laneId,
      startPulses: cleanPulse(Math.max(0, entry.startQuarters / pulseQuarters)),
      durationPulses: cleanPulse(
        Math.max(1 / 64, (entry.durationQuarters ?? pulseQuarters) / pulseQuarters)
      ),
      velocity: clampRhythmVelocity(entry.velocity),
      provenance: [...entry.provenance],
    };
  });

  if (laneMap.size === 0) {
    laneMap.set('voice:1', { id: 'voice:1', label: '1', order: 1001 });
  }

  const lanes = [...laneMap.values()].sort(
    (a, b) => a.order - b.order || a.label.localeCompare(b.label)
  );
  return {
    version: 1,
    itemsSignature: rhythmItemsSignature(resultPacket),
    lanes,
    hits,
  };
}

/**
 * Rebuilds a valid `list | duration` or `rhythmPattern` packet from edited attack onsets while
 * preserving `kind`, `domain`, `role`, `frame`, item provenance, and authoritative multi-lane hits
 * in `metadata.rhythmLanes`.
 */
export function attacksToRhythmPacket(
  basePacket: DataPacket,
  attacks: ReadonlyArray<{
    id: string;
    rowId?: string;
    startQuarters: number;
    durationQuarters?: number;
    velocity?: number;
    explicitDuration?: boolean;
    provenance: Provenance[];
  }>,
  pulseQuarters: number,
  options?: { lanes?: readonly RhythmLaneDef[] }
): DataPacket {
  const sorted = [...attacks]
    .map((entry) => ({
      ...entry,
      pulseAt: cleanPulse(Math.max(0, entry.startQuarters / pulseQuarters)),
    }))
    .sort((a, b) => a.pulseAt - b.pulseAt);

  const deduped: typeof sorted = [];
  for (const entry of sorted) {
    if (
      deduped.length === 0 ||
      Math.abs(entry.pulseAt - deduped[deduped.length - 1].pulseAt) > 1e-4
    ) {
      deduped.push(entry);
    }
  }

  let resultPacket: DataPacket;

  if (basePacket.domain === 'rhythmPattern') {
    const existing = basePacket.items[0];
    const oldVal = existing?.value as
      | { length?: number; requestedOffset?: number; effectiveOffset?: number }
      | undefined;
    const hitSteps = deduped.map((entry) => Math.max(0, Math.round(entry.pulseAt)));
    const len = Math.max(
      oldVal?.length ?? basePacket.frame?.extent ?? 4,
      (hitSteps.at(-1) ?? 0) + 1
    );
    const bits = Array<number>(len).fill(0);
    for (const s of hitSteps) {
      if (s < len) {
        bits[s] = 1;
      }
    }
    const impulses = bits.reduce((acc, b) => acc + (b ? 1 : 0), 0);
    resultPacket = {
      ...basePacket,
      items: [
        {
          id: existing?.id ?? 'pattern:0',
          value: {
            length: len,
            impulses,
            requestedOffset: oldVal?.requestedOffset ?? 0,
            effectiveOffset: oldVal?.effectiveOffset ?? 0,
            bits,
          },
          provenance: existing ? [...existing.provenance] : [],
        },
      ],
    };
  } else if (deduped.length === 0) {
    resultPacket = {
      ...basePacket,
      role: basePacket.role ?? 'interOnset',
      items: [],
    };
  } else {
    const nextItems: DataItem<number>[] = [];
    let restIdx = 0;
    if (deduped[0].pulseAt > 1e-4) {
      nextItems.push({
        id: `rhythm:rest:${(restIdx += 1)}`,
        value: -deduped[0].pulseAt,
        provenance: [],
      });
    }
    const prevExtent = basePacket.frame?.extent ?? 0;
    for (let i = 0; i < deduped.length; i += 1) {
      const current = deduped[i];
      const requestedPulses =
        current.explicitDuration && current.durationQuarters !== undefined
          ? Math.max(1 / 64, cleanPulse(current.durationQuarters / pulseQuarters))
          : null;
      if (i < deduped.length - 1) {
        const gap = Math.max(1 / 64, cleanPulse(deduped[i + 1].pulseAt - current.pulseAt));
        if (requestedPulses !== null && requestedPulses < gap - 1e-4) {
          nextItems.push({
            id: current.id,
            value: requestedPulses,
            provenance: [...current.provenance],
          });
          nextItems.push({
            id: `rhythm:rest:${(restIdx += 1)}`,
            value: -cleanPulse(gap - requestedPulses),
            provenance: [],
          });
        } else {
          nextItems.push({
            id: current.id,
            value: gap,
            provenance: [...current.provenance],
          });
        }
      } else {
        // Room left in the frame after the last attack (null without a frame, or past its end).
        const remaining =
          prevExtent > current.pulseAt + 1e-4 ? cleanPulse(prevExtent - current.pulseAt) : null;
        const dur =
          requestedPulses !== null
            ? remaining !== null
              ? Math.min(requestedPulses, remaining)
              : requestedPulses
            : Math.max(1, remaining ?? 1);
        nextItems.push({
          id: current.id,
          value: dur,
          provenance: [...current.provenance],
        });
        // Keep the cycle length: a last hit shorter than the frame is followed by a trailing rest.
        if (remaining !== null && dur < remaining - 1e-4) {
          nextItems.push({
            id: `rhythm:rest:${(restIdx += 1)}`,
            value: -cleanPulse(remaining - dur),
            provenance: [],
          });
        }
      }
    }
    const totalSpan = cleanPulse(nextItems.reduce((acc, item) => acc + Math.abs(item.value), 0));
    resultPacket = {
      ...basePacket,
      role: basePacket.role ?? 'interOnset',
      ...(basePacket.frame
        ? {
            frame: {
              ...basePacket.frame,
              extent: Math.max(prevExtent, totalSpan),
            },
          }
        : {}),
      items: nextItems,
    };
  }

  const rhythmLanes = buildLaneMetadata(
    basePacket,
    attacks,
    pulseQuarters,
    resultPacket,
    options?.lanes
  );
  return {
    ...resultPacket,
    metadata: {
      ...basePacket.metadata,
      rhythmLanes,
    },
  };
}

/**
 * Converts a `rhythm` data-block into a full `notes` (`events | note`) desk block at single
 * reference pitch `C4` (`6000` midicents), inheriting per-hit velocities and preserving lane
 * provenance (S5).
 */
export function rhythmBlockToNotesBlock(
  rhythmBlock: PacketBlock,
  fallbackPulse: MusicalDuration,
  meter: string,
  /** `subdivision`: the project's parts per beat (W-149), copied like the meter; null = sixteenths. */
  options: { id: string; name: string; createdAt: string; subdivision?: number | null }
): PacketBlock {
  const pulse = rhythmPulseLength(rhythmBlock.payload.packet, fallbackPulse);
  const rolled = rhythmPacketToRoll(rhythmBlock.payload.packet, fallbackPulse);
  const pulseQ = pulse.quarterNotes;
  const referencePitch = pitchFromMidicents(BARE_RHYTHM_PITCH_MC);
  const items: DataItem<NoteEventValue>[] = rolled.entries.map((entry, idx) => {
    const voice = rolled.voiceByRowId.get(entry.rowId)!;
    const atPulses = rationalFromNumber(entry.startQuarters / rolled.pulseQuarters);
    const durPulses = rationalFromNumber(entry.durationQuarters / rolled.pulseQuarters);
    const onset = { quarterNotes: multiplyRational(atPulses, pulseQ) };
    const duration = { quarterNotes: multiplyRational(durPulses, pulseQ) };
    const baseProvenance = entry.provenance.length
      ? [...entry.provenance]
      : withRhythmVoiceProvenance([], voice);
    const provenance: Provenance[] = [
      ...baseProvenance,
      {
        sourceNodeInstance: 'rhythm-editor',
        sourceItemIds: [entry.id],
        transformation: CONVERT_TO_NOTES_TRANSFORMATION,
        parameters: {},
      },
    ];
    return {
      id: `${options.id}:note:${idx}`,
      value: {
        onset,
        interOnset: duration,
        duration,
        pitches: [referencePitch],
        velocity: clampRhythmVelocity(entry.velocity),
      },
      label: noteLabel([referencePitch], onset),
      provenance,
    };
  });

  const cycleLength = rationalFromNumber(rolled.durationQuarters);
  const basePacket: DataPacket<NoteEventValue> = {
    kind: 'events',
    domain: 'note',
    items,
    warnings: [],
    frame: blankFrame(cycleLength),
  };
  return {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id: options.id,
    typeId: NOTES_TYPE_ID,
    name: options.name,
    createdAt: options.createdAt,
    payload: {
      kind: 'packet',
      packet: withNotesProperties(basePacket, {
        length: cycleLength,
        start: rationalFromNumber(0),
        loopOn: true,
        loopStart: rationalFromNumber(0),
        loopEnd: cycleLength,
        timeSignature: meter || DEFAULT_TIME_SIGNATURE,
        subdivision: options.subdivision ?? null,
      }),
    },
  };
}
