import type { PointerEvent } from 'react';
import { commitDataBlockEdit, type PacketBlock } from '../dataBlock';
import { LOOP_LENGTH_OPERATION, loopLengthPacket } from '../dataBlocks/loopLength';
import { isPacketBlock, type StoredDataBlock } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import type { Rational } from '../musicalTime';
import { setTimeSpan, type SceneOpResult } from '../scene/sceneOps';
import { objectDataOf, resolvedObjectFields } from '../scene/sceneTypes';

/**
 * The data block whose loop length the bottom half of a clip's right edge sets: the object's primary
 * data (an alias's own, taken from the shared Library Object) when it is a Notes or Rhythm block, else
 * null (then the whole edge only resizes the clip).
 */
export function loopPrimaryOf(
  byId: ReadonlyMap<string, StoredDataBlock>,
  objectId: string
): PacketBlock | null {
  const raw = objectDataOf(byId.get(objectId));
  const primaryId = raw ? resolvedObjectFields(raw, byId).effective.primaryDataRef?.id : undefined;
  const primary = primaryId ? byId.get(primaryId) : undefined;
  return primary &&
    isPacketBlock(primary) &&
    (primary.typeId === NOTES_TYPE_ID || primary.typeId === RHYTHM_TYPE_ID)
    ? primary
    : null;
}

/** True when the pointer went down on the loop half of a clip's right edge. */
export const isLoopZone = (event: PointerEvent<HTMLElement>): boolean =>
  (event.target as HTMLElement).dataset?.zone === 'loop';

/**
 * Dragging the bottom half of the right edge: the clip's duration AND the primary block's loop length
 * become `duration`, in ONE result (one undo step when committed through `editor.commit`). Without a
 * loopable primary block it is the plain resize.
 */
export function resizeWithLoop(
  list: readonly StoredDataBlock[],
  objectId: string,
  duration: Rational
): SceneOpResult {
  const span = setTimeSpan(list, objectId, { duration });
  if (!span.ok) {
    return span;
  }
  const byId = new Map(list.map((block) => [block.id, block]));
  const primary = loopPrimaryOf(byId, objectId);
  if (!primary) {
    return span;
  }
  const edit = loopLengthPacket(primary, duration);
  if (!edit.ok) {
    return { ok: false, error: edit.error };
  }
  const committed = commitDataBlockEdit(primary, edit.packet, LOOP_LENGTH_OPERATION);
  if (!committed.ok) {
    return { ok: false, error: committed.error };
  }
  return {
    ...span,
    blocks: span.blocks.map((block) => (block.id === primary.id ? committed.dataBlock : block)),
  };
}
