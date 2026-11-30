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

export interface RhythmAttackEntry {
  id: string;
  rowId: string;
  startQuarters: number;
  durationQuarters: number;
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

/**
 * Projects a `rhythm` data-block (`list | duration` or `rhythmPattern`) onto `RollRows` for
 * direct editing in `RhythmRollEditor` (`editorId: 'rhythm-roll'`).
 */
export function rhythmPacketToRoll(
  source: DataPacket,
  fallbackPulse: MusicalDuration
): RhythmPacketRollView {
  const pulse = rhythmPulseLength(source, fallbackPulse);
  const pulseQuarters = Math.max(1 / 128, rationalToNumber(pulse.quarterNotes));
  const cyclic = source.frame?.topology === 'cyclic';
  const steps = stepsFromRhythmPacket(source);
  const realized = rhythmAttacks(steps, rhythmOrigin(source), { cyclic });

  const itemById = new Map<string, DataItem>();
  for (const item of source.items) {
    itemById.set(item.id, item);
  }

  const rawEntries: Array<{
    id: string;
    startQuarters: number;
    durationQuarters: number;
    provenance: Provenance[];
    voice: Omit<RhythmVoiceInfo, 'defaultMidicents' | 'defaultPitch'>;
  }> = realized.attacks.map((attack, index) => {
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
      provenance: srcItem ? [...srcItem.provenance] : [],
      voice,
    };
  });

  const voiceOrder = new Map<string, RhythmVoiceInfo>();
  const defaultMc = (idx: number) => DEFAULT_VOICE_MIDICENTS[idx] ?? 6000;
  for (const entry of rawEntries) {
    if (!voiceOrder.has(entry.voice.id)) {
      voiceOrder.set(entry.voice.id, {
        ...entry.voice,
        defaultMidicents: 6000,
        defaultPitch: pitchFromMidicents(6000),
      });
    }
  }
  const orderedVoices = [...voiceOrder.values()];
  // Always provide at least 4 voice lanes so users can move or draw without folding rows away
  const usedIds = new Set(orderedVoices.map((v) => v.id));
  const usedLabels = new Set(orderedVoices.map((v) => v.label));
  let slot = 1;
  while (orderedVoices.length < 4) {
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
  // Sort AFTER filling default slots so adding a hit to lane 2/3/4 never jumps rows around,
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

  // A hit shorter than the gap to the next attack means the packet holds an explicit rest after
  // it; flag it so attacksToRhythmPacket re-emits that rest instead of folding it into the gap.
  // The last hit is always flagged: unflagged, it is re-extended to the frame extent (or reset to
  // one pulse without a frame), so an untouched last hit would change on any other edit.
  const entries: RhythmAttackEntry[] = rawEntries.map((entry, i) => {
    const next = rawEntries[i + 1];
    const shortened =
      next === undefined ||
      entry.startQuarters + entry.durationQuarters < next.startQuarters - 1e-6;
    return {
      id: entry.id,
      rowId: entry.voice.id,
      startQuarters: entry.startQuarters,
      durationQuarters: entry.durationQuarters,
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
      velocity: 0.85,
    };
  });

  const extentPulses = source.frame?.extent ?? realized.spanPulses;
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

function cleanPulse(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Number.isInteger(rounded) ? rounded : rounded;
}

/**
 * Rebuilds a valid `list | duration` or `rhythmPattern` packet from edited attack onsets while
 * preserving `kind`, `domain`, `role`, `frame`, and item provenance.
 */
export function attacksToRhythmPacket(
  basePacket: DataPacket,
  attacks: ReadonlyArray<{
    id: string;
    startQuarters: number;
    durationQuarters?: number;
    explicitDuration?: boolean;
    provenance: Provenance[];
  }>,
  pulseQuarters: number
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
    return {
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
  }

  if (deduped.length === 0) {
    return {
      ...basePacket,
      role: basePacket.role ?? 'interOnset',
      items: [],
    };
  }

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
  return {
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

/**
 * Converts a `rhythm` data-block into a full `notes` (`events | note`) desk block preserving all
 * generator/voice provenance and distinct default voice pitches.
 */
export function rhythmBlockToNotesBlock(
  rhythmBlock: PacketBlock,
  fallbackPulse: MusicalDuration,
  meter: string,
  options: { id: string; name: string; createdAt: string }
): PacketBlock {
  const pulse = rhythmPulseLength(rhythmBlock.payload.packet, fallbackPulse);
  const rolled = rhythmPacketToRoll(rhythmBlock.payload.packet, fallbackPulse);
  const pulseQ = pulse.quarterNotes;
  const items: DataItem<NoteEventValue>[] = rolled.entries.map((entry, idx) => {
    const voice = rolled.voiceByRowId.get(entry.rowId)!;
    const atPulses = rationalFromNumber(entry.startQuarters / rolled.pulseQuarters);
    const durPulses = rationalFromNumber(entry.durationQuarters / rolled.pulseQuarters);
    const onset = { quarterNotes: multiplyRational(atPulses, pulseQ) };
    const duration = { quarterNotes: multiplyRational(durPulses, pulseQ) };
    const pitch = voice.defaultPitch;
    const provenance = entry.provenance.length
      ? [...entry.provenance]
      : withRhythmVoiceProvenance([], voice);
    return {
      id: `${options.id}:note:${idx}`,
      value: {
        onset,
        interOnset: duration,
        duration,
        pitches: [pitch],
        velocity: 0.85,
      },
      label: noteLabel([pitch], onset),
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
      }),
    },
  };
}
