import type { PacketBlock } from '../dataBlock';
import type { DataPacket } from '../model';
import { addRational, compareRational, rational, type Rational } from '../musicalTime';
import { editNotesProperties, readNotesProperties, type NotesProperties } from '../notesProperties';
import { auditionBlock } from './audition';
import { defaultAuditionContext } from './auditionPlans';
import { defaultAuditionSettings, type AuditionContext, type StoredDataBlock } from './registry';
import { withRhythmLength } from './rhythmProperties';
import { readRhythmWindow, RHYTHM_WINDOW_KEY, withRhythmWindow } from './rhythmWindow';
import { NOTES_TYPE_ID } from './types/notes';
import { RHYTHM_TYPE_ID, rhythmFrameLength } from './types/rhythm';

/** The history operation name; the same one the Notes inspector writes its fields under. */
export const LOOP_LENGTH_OPERATION = 'edit-properties';

export type LoopLengthResult = { ok: true; packet: DataPacket } | { ok: false; error: string };

/** The coalesce key of the loop length, shared with the Notes inspector's Loop length field. */
export const loopLengthCoalesceKey = (blockId: string): string => `${blockId}:loopLength`;

/**
 * The Notes properties a loop length of `quarters` changes: the loop end, and the block length when
 * the loop runs past it (M6 rule). A shorter loop leaves the length alone. The one place this growth
 * rule lives; the Arranger edge and the Notes inspector both use it.
 */
export function notesLoopLengthChange(
  current: Pick<NotesProperties, 'loopStart' | 'length'>,
  quarters: Rational
): Pick<NotesProperties, 'loopEnd' | 'length'> {
  const loopEnd = addRational(current.loopStart, quarters);
  return {
    loopEnd,
    length: compareRational(loopEnd, current.length) > 0 ? loopEnd : current.length,
  };
}

/**
 * The packet with its loop length set to `quarters` (exact, in quarter notes), or the reason it
 * cannot be. Pure.
 * - Notes: the loop is on and runs from its start for `quarters` (`metadata.notes`). A loop longer than
 *   the block grows the block's length to match (M6 rule); a shorter loop only trims what plays, no
 *   note is ever deleted.
 * - Rhythm: the block's own length (frame extent in pulses and `musicalExtent`), the pulse kept.
 */
export function loopLengthPacket(
  block: StoredDataBlock,
  quarters: Rational,
  context: AuditionContext = defaultAuditionContext
): LoopLengthResult {
  if (block.payload.kind !== 'packet') {
    return { ok: false, error: 'This data-block has no loop length.' };
  }
  if (compareRational(quarters, rational(0)) <= 0) {
    return { ok: false, error: 'The loop length must be longer than zero.' };
  }
  const packet = block.payload.packet;
  if (block.typeId === NOTES_TYPE_ID) {
    return editNotesProperties(packet, {
      loopOn: true,
      ...notesLoopLengthChange(readNotesProperties(packet), quarters),
    });
  }
  if (block.typeId === RHYTHM_TYPE_ID) {
    return rhythmLoopLengthPacket(block as PacketBlock, packet, quarters, context);
  }
  return { ok: false, error: 'This kind of data-block has no loop length.' };
}

/**
 * Rhythm: the same window fields and growth rule as Notes (`rhythmWindow.ts`): the loop is on and runs
 * from its start for `quarters`; the block's length (the frame's, the pulse kept) grows when the loop
 * end is past it. A block with no frame length gets its content's length written first, like Notes
 * freezing an old block.
 */
function rhythmLoopLengthPacket(
  block: PacketBlock,
  packet: DataPacket,
  quarters: Rational,
  context: AuditionContext
): LoopLengthResult {
  let fullLength = rhythmFrameLength(packet, context.pulseUnit);
  if (!fullLength) {
    const { [RHYTHM_WINDOW_KEY]: _window, ...metadata } = packet.metadata ?? {};
    const whole = auditionBlock(
      { ...block, payload: { kind: 'packet', packet: { ...packet, metadata } } },
      defaultAuditionSettings,
      undefined,
      context
    );
    fullLength = whole.ok ? whole.cycleLength.quarterNotes : null;
  }
  const zero = rational(0);
  const known = fullLength ?? quarters;
  const fields = readRhythmWindow(packet, known) ?? {
    start: zero,
    loopOn: true,
    loopStart: zero,
    loopEnd: known,
  };
  const loopEnd = addRational(fields.loopStart, quarters);
  const length = compareRational(loopEnd, known) > 0 ? loopEnd : known;
  const framed = withRhythmLength(packet, length, context.pulseUnit);
  return { ok: true, packet: withRhythmWindow(framed, { ...fields, loopOn: true, loopEnd }) };
}

/** The part of the desk context the op needs (`useDeskActions()` has both). */
export interface LoopLengthDesk {
  latestDataBlockById: (id: string) => StoredDataBlock | undefined;
  commitDataBlockEditById: (
    id: string,
    packet: DataPacket,
    operation: string,
    options?: { coalesceKey?: string }
  ) => { ok: true } | { ok: false; error: string };
}

/**
 * Sets a data-block's loop length: ONE history step per call (repeated calls on the same block
 * coalesce, like the inspector's Loop length field). Returns the refusal as text, null on success.
 */
export function setLoopLength(
  desk: LoopLengthDesk,
  blockId: string,
  quarters: Rational,
  context?: AuditionContext
): string | null {
  const block = desk.latestDataBlockById(blockId);
  if (!block) {
    return 'That data-block is not on the desk.';
  }
  const edit = loopLengthPacket(block, quarters, context);
  if (!edit.ok) {
    return edit.error;
  }
  if (block.payload.kind === 'packet' && edit.packet === block.payload.packet) {
    return null;
  }
  const result = desk.commitDataBlockEditById(blockId, edit.packet, LOOP_LENGTH_OPERATION, {
    coalesceKey: loopLengthCoalesceKey(blockId),
  });
  return result.ok ? null : result.error;
}
