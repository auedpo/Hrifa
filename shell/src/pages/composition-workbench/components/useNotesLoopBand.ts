import type { DataPacket } from '../model';
import { editNotesProperties, readNotesProperties } from '../notesProperties';
import { useLoopBandEdit, type LoopFields, type LoopWrite } from './useLoopBandEdit';

function readLoop(packet: DataPacket): LoopFields {
  const { length, loopStart, loopEnd } = readNotesProperties(packet);
  return { length, loopStart, loopEnd };
}

function writeLoop(
  packet: DataPacket,
  _fields: LoopFields,
  loop: { start: LoopFields['loopStart']; end: LoopFields['loopEnd'] }
): LoopWrite {
  return editNotesProperties(packet, { loopStart: loop.start, loopEnd: loop.end });
}

/** The Notes roll's `onLoopChange`: a drag of the loop brace edits the loop like the Properties panel. */
export function useNotesLoopBand(blockId: string) {
  return useLoopBandEdit(blockId, readLoop, writeLoop);
}
