import type { PacketBlock } from './dataBlock';
import { operatorOperation, type OperatorParams } from './dataBlockOperators';
import { dataBlockTypeOf } from './dataBlocks/registry';
import { operatorById } from './dataBlockTypes';
import type { DataPacket } from './model';
import { readNoteClipboard, writeNoteClipboard } from './noteClipboard';
import { readNoteEditor } from './noteEditorChannel';
import { newNoteItemId } from './notesEdits';

/**
 * Runs one registry action on any `PacketBlock`: reads the desk's packet and the editor channel's
 * selection right now, calls the type's optional `prepareEdit` / `normalizeEdit` hooks, and commits
 * the result as its own version (`transform-<id>`, one undo step). Never throws.
 */
export type OperatorOutcome =
  /** The edit is in the desk; `message` is an extra note (for example what was pasted). */
  | { status: 'committed'; message?: string }
  /** Nothing was written (the action changed nothing, or only copied); `message` says what to tell. */
  | { status: 'unchanged'; message: string }
  /** The action refused (bad input, would leave the keyboard, ...); nothing was changed. */
  | { status: 'refused'; message: string }
  /** The desk would not take the edit, or the action hit an internal error; nothing was changed. */
  | { status: 'failed'; message: string };

export interface OperatorDesk {
  latestDataBlockById(id: string): PacketBlock | undefined;
  commitDataBlockEditById(
    id: string,
    packet: DataPacket,
    operation: string
  ): { ok: true; dataBlock: PacketBlock } | { ok: false; error: string };
}

export function runOperator(options: {
  dataBlockId: string;
  /** The block to fall back on when the desk does not hold the data-block (the caller's own copy). */
  fallback: PacketBlock;
  actionId: string;
  params?: OperatorParams;
  desk: OperatorDesk;
}): OperatorOutcome {
  const { dataBlockId, fallback, actionId, desk } = options;
  const params = options.params ?? {};
  const liveBlock = desk.latestDataBlockById(dataBlockId) ?? fallback;
  const live = liveBlock.payload.packet;
  const action = operatorById(liveBlock, actionId);
  if (!action || !action.applies(live)) {
    return { status: 'refused', message: 'This data-block does not support that action.' };
  }
  const typeDef = dataBlockTypeOf(liveBlock);
  const channel = readNoteEditor(dataBlockId);
  const base =
    typeDef?.payload === 'packet' && typeDef.prepareEdit ? typeDef.prepareEdit(live) : live;
  const makeId = () => newNoteItemId(dataBlockId);
  let result: ReturnType<typeof action.run>;
  try {
    result = action.run(
      base,
      {
        selection: channel?.selection ?? { ids: [], range: null },
        gridUnit: channel?.snapUnit,
        newId: makeId,
        clipboard: readNoteClipboard(),
        rotation: channel?.rotation ?? null,
      },
      params
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`The "${actionId}" action failed unexpectedly.`, error);
    return {
      status: 'failed',
      message: 'That action hit an internal error, so nothing was changed.',
    };
  }
  if (!result.ok) {
    return { status: 'refused', message: result.error };
  }
  if (result.clipboard) {
    writeNoteClipboard(result.clipboard);
  }
  if (result.packet === base) {
    return { status: 'unchanged', message: result.message ?? 'Nothing to change.' };
  }
  let survivorOf: ReadonlyMap<string, string> | undefined;
  if (typeDef?.payload === 'packet' && typeDef.normalizeEdit) {
    const normalized = typeDef.normalizeEdit(result.packet, base, {
      dataBlockId,
      rotation: result.rotation,
      newId: makeId,
    });
    if (normalized.unchangedMessage) {
      return { status: 'unchanged', message: normalized.unchangedMessage };
    }
    survivorOf = normalized.survivorOf;
    if (normalized.packet !== result.packet) {
      result = {
        ...result,
        packet: normalized.packet,
        ...(normalized.endRotation ? { rotation: undefined } : {}),
      };
    }
  }
  let committed: ReturnType<OperatorDesk['commitDataBlockEditById']>;
  try {
    committed = desk.commitDataBlockEditById(
      dataBlockId,
      result.packet,
      operatorOperation(action.id)
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Committing the "${actionId}" action failed unexpectedly.`, error);
    return { status: 'failed', message: 'The edit could not be saved, so nothing was changed.' };
  }
  if (!committed.ok) {
    return { status: 'failed', message: committed.error };
  }
  // The edit has landed from here on.
  try {
    channel?.adopt(
      result,
      committed.dataBlock.payload.packet,
      survivorOf && survivorOf.size > 0 ? survivorOf : undefined
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`The editor could not take the selection after "${actionId}".`, error);
    return {
      status: 'committed',
      message: 'The edit was applied, but the editor could not update its selection.',
    };
  }
  return { status: 'committed', message: result.message };
}
