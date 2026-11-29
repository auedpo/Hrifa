import type { PacketBlock } from '../dataBlock';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import type { NoteEventValue } from '../melodicization';
import type { DataItem, DataPacket } from '../model';
import {
  addRational,
  compareRational,
  rationalToNumber,
  subtractRational,
  type Rational,
} from '../musicalTime';
import { isNoteItem } from '../notesEdits';
import { hasNotesProperties, readNotesProperties } from '../notesProperties';

export interface NotesSourceWindow {
  start: Rational;
  end: Rational;
  length: Rational;
}

/**
 * True only when the packet is a quarter-note Notes packet that actually carries stored
 * `metadata.notes` properties. Un-propertied / legacy packets and modifier outputs return false
 * so unaligned phrases (e.g. a 5-quarter-note phrase) keep their exact content cycle length.
 */
export function hasStoredNotesProperties(packet: DataPacket): boolean {
  if (!hasNotesProperties(packet)) {
    return false;
  }
  const meta = packet.metadata?.notes;
  return typeof meta === 'object' && meta !== null;
}

/**
 * The active cycle window of a Notes packet with stored properties:
 * - `loopOn === true`: `[loopStart, loopEnd)`
 * - `loopOn === false`: `[start, length)`
 * Returns null when the packet has no stored properties or a non-positive window.
 */
export function notesSourceWindow(packet: DataPacket): NotesSourceWindow | null {
  if (!hasStoredNotesProperties(packet)) {
    return null;
  }
  const props = readNotesProperties(packet);
  const start = props.loopOn ? props.loopStart : props.start;
  const end = props.loopOn ? props.loopEnd : props.length;
  const length = subtractRational(end, start);
  if (length.numerator <= 0) {
    return null;
  }
  return { start, end, length };
}

export interface WindowedSourceResult {
  block: StoredDataBlock;
  /** Non-null when an explicit window contained zero notes: represents a silent cycle of this length. */
  windowedEmpty: Rational | null;
}

/**
 * Applies a Notes data-block's stored length/loop window BEFORE the modifier stack, non-destructively.
 * Events starting outside `[win.start, win.end)` are excluded; events crossing `win.end` are clipped
 * to `win.end`; surviving events are shifted by `-win.start` so the cycle is `[0, win.length)`.
 */
export function applyNotesSourceWindow(block: StoredDataBlock): WindowedSourceResult {
  if (block.typeId !== NOTES_TYPE_ID || block.payload.kind !== 'packet') {
    return { block, windowedEmpty: null };
  }
  const packet = block.payload.packet;
  const win = notesSourceWindow(packet);
  if (!win) {
    return { block, windowedEmpty: null };
  }

  const nextItems: DataItem<NoteEventValue>[] = [];
  for (const item of packet.items) {
    if (!isNoteItem(item)) {
      continue;
    }
    const onset = item.value.onset.quarterNotes;
    if (compareRational(onset, win.start) < 0 || compareRational(onset, win.end) >= 0) {
      continue;
    }
    const rawDuration = item.value.duration.quarterNotes;
    const rawEnd = addRational(onset, rawDuration);
    const clippedDuration =
      compareRational(rawEnd, win.end) > 0 ? subtractRational(win.end, onset) : rawDuration;
    if (clippedDuration.numerator <= 0) {
      continue;
    }
    const shiftedOnset = subtractRational(onset, win.start);
    nextItems.push({
      ...item,
      value: {
        ...item.value,
        onset: { quarterNotes: shiftedOnset },
        duration: { quarterNotes: clippedDuration },
      },
    });
  }

  const nextMetadata = packet.metadata ? { ...packet.metadata } : undefined;
  if (nextMetadata) {
    delete nextMetadata.notes;
  }

  const nextPacket: DataPacket<NoteEventValue> = {
    ...(packet as DataPacket<NoteEventValue>),
    items: nextItems,
    frame: {
      topology: 'linear',
      unit: 'quarterNote',
      extent: rationalToNumber(win.length),
      musicalExtent: { quarterNotes: win.length },
    },
    ...(nextMetadata ? { metadata: nextMetadata } : {}),
  };

  const windowedBlock: PacketBlock = {
    ...block,
    payload: { kind: 'packet', packet: nextPacket },
  };

  return {
    block: windowedBlock,
    windowedEmpty: nextItems.length === 0 ? win.length : null,
  };
}
