import type { DataItem, DataPacket } from '../../../model';
import { compareRational } from '../../../musicalTime';
import { isNoteItem, type NoteItem } from '../../../notesEdits';

export const ALL_NOTES = { ids: [] as string[], range: null };
export const MIN_MIDICENTS = 0;
export const MAX_MIDICENTS = 12700;
export const OVERFLOW_PROBLEM =
  'The times are too fine to calculate exactly, so nothing was changed.';

export function isMusicalTimeOverflow(error: unknown): boolean {
  return (
    error instanceof Error &&
    /^Musical time requires (safe integer rational components|a finite number)\./.test(
      error.message
    )
  );
}

export function makeDeterministicIdGenerator(instanceId: string): () => string {
  let seq = 0;
  return () => `${instanceId}:slot:${++seq}`;
}

function findSourceItemId(
  item: NoteItem,
  inputIds: ReadonlySet<string>,
  inputNoteItems: readonly NoteItem[]
): string {
  if (inputIds.has(item.id)) {
    return item.id;
  }
  const wrapIdx = item.id.lastIndexOf('~r');
  if (wrapIdx > 0 && /^~r\d+$/.test(item.id.slice(wrapIdx))) {
    const baseId = item.id.slice(0, wrapIdx);
    if (inputIds.has(baseId)) {
      return baseId;
    }
  }
  for (const source of inputNoteItems) {
    if (item.id.startsWith(`${source.id}:`) || item.id.startsWith(`${source.id}-`)) {
      return source.id;
    }
  }
  const itemOnset = item.value.onset.quarterNotes;
  const sameOnset = inputNoteItems.find(
    (source) => compareRational(source.value.onset.quarterNotes, itemOnset) === 0
  );
  return sameOnset ? sameOnset.id : item.id;
}

export function appendProvenance(
  before: DataPacket,
  after: DataPacket,
  instanceId: string,
  transformation: string,
  parameters: Record<string, unknown>
): DataPacket {
  const inputNoteItems = before.items.filter(isNoteItem);
  const inputIds = new Set(inputNoteItems.map((item) => item.id));
  const items: DataItem[] = after.items.map((item) => {
    if (!isNoteItem(item)) {
      return item;
    }
    const sourceId = findSourceItemId(item, inputIds, inputNoteItems);
    return {
      ...item,
      provenance: [
        ...item.provenance,
        {
          sourceNodeInstance: instanceId,
          sourceItemIds: [sourceId],
          transformation,
          parameters: { ...parameters },
        },
      ],
    };
  });
  return { ...after, items };
}
