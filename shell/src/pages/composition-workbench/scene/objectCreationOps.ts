import { auditionBlock } from '../dataBlocks/audition';
import { defaultAuditionContext } from '../dataBlocks/auditionPlans';
import {
  dataBlockTypeOf,
  defaultAuditionSettings,
  type AuditionContext,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID, rhythmPulseLength } from '../dataBlocks/types/rhythm';
import { multiplyRational, rational, rationalFromNumber, type Rational } from '../musicalTime';
import {
  DEFAULT_TIME_SIGNATURE,
  hasNotesProperties,
  readNotesProperties,
} from '../notesProperties';
import { notesSourceWindow } from './notesWindow';
import { addEmpty, setPrimaryData, setTimeSpan, type OpEnv, type SceneOpResult } from './sceneOps';
import { objectDataOf } from './sceneTypes';

/**
 * Baseline cycle duration of a data-block for fitting an Object's `timeSpan.duration` (M2).
 * - Notes with stored properties: active window (`loopStart..loopEnd` if looping, else `start..length`).
 * - Notes without stored properties: `readNotesProperties(packet).length`.
 * - Rhythm: `frame.musicalExtent` or `frame.extent * pulseLength`.
 * - Any other packet type: falls back to `auditionBlock`'s `cycleLength`.
 */
export function defaultDurationOfBlock(
  block: StoredDataBlock | undefined,
  context: AuditionContext = defaultAuditionContext
): Rational | null {
  if (!block || block.payload.kind !== 'packet') {
    return null;
  }
  const packet = block.payload.packet;
  if (block.typeId === NOTES_TYPE_ID) {
    const win = notesSourceWindow(packet);
    if (win) {
      return win.length;
    }
    if (hasNotesProperties(packet)) {
      const len = readNotesProperties(packet).length;
      return len.numerator > 0 ? len : null;
    }
  }
  if (block.typeId === RHYTHM_TYPE_ID) {
    const musical = packet.frame?.musicalExtent?.quarterNotes;
    if (musical && musical.numerator > 0) {
      return musical;
    }
    const extent = packet.frame?.extent;
    if (extent !== undefined && Number.isFinite(extent) && extent > 0) {
      const pulse = rhythmPulseLength(packet, context.pulseUnit);
      const len = multiplyRational(pulse.quarterNotes, rationalFromNumber(extent));
      return len.numerator > 0 ? len : null;
    }
  }
  const built = auditionBlock(block, defaultAuditionSettings, undefined, context);
  if (built.ok && built.cycleLength.quarterNotes.numerator > 0) {
    return built.cycleLength.quarterNotes;
  }
  return null;
}

/** Resizes an Object's `timeSpan.duration` to match its linked primary data-block's baseline length. */
export function fitObjectToData(
  blocks: readonly StoredDataBlock[],
  objectId: string,
  context: AuditionContext = defaultAuditionContext
): SceneOpResult {
  const object = objectDataOf(blocks.find((b) => b.id === objectId));
  if (!object) {
    return { ok: false, error: 'Object not found.' };
  }
  if (!object.primaryDataRef) {
    return { ok: false, error: 'This object has no linked data-block.' };
  }
  const primary = blocks.find((b) => b.id === object.primaryDataRef?.id);
  const duration = defaultDurationOfBlock(primary, context);
  if (!duration) {
    return { ok: false, error: 'This data-block has no length to fit.' };
  }
  return setTimeSpan(blocks, objectId, { duration });
}

/**
 * Links `dataId` to `objectId` and (by default) resizes the Object's duration to match the
 * data-block's baseline length. Pass `{ fitDuration: false }` (e.g. Alt-click) to keep the
 * Object's existing duration.
 */
export function setPrimaryDataWithFit(
  blocks: readonly StoredDataBlock[],
  objectId: string,
  dataId: string | null,
  options?: { fitDuration?: boolean; context?: AuditionContext }
): SceneOpResult {
  const linked = setPrimaryData(blocks, objectId, dataId);
  if (!linked.ok || dataId === null || options?.fitDuration === false) {
    return linked;
  }
  const target = linked.blocks.find((b) => b.id === dataId);
  const duration = defaultDurationOfBlock(target, options?.context);
  if (!duration) {
    return linked;
  }
  const fitted = setTimeSpan(linked.blocks, objectId, { duration });
  return fitted.ok ? fitted : linked;
}

export type QuickDataBlockTypeId = typeof NOTES_TYPE_ID | typeof RHYTHM_TYPE_ID;

function uniqueBlockName(blocks: readonly StoredDataBlock[], base: string): string {
  const taken = new Set(blocks.map((b) => b.name));
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base} ${n}`)) {
    n += 1;
  }
  return `${base} ${n}`;
}

/**
 * Creates a blank `notes` or `rhythm` data-block and links it to an existing Object in one atomic
 * `SceneOpResult` (one undo step), fitting the Object's duration unless `fitDuration: false`.
 */
export function createAndLinkDataBlock(
  blocks: readonly StoredDataBlock[],
  env: OpEnv,
  objectId: string,
  typeId: QuickDataBlockTypeId,
  options?: {
    duration?: Rational;
    timeSignature?: string;
    subdivision?: number | null;
    fitDuration?: boolean;
    context?: AuditionContext;
  }
): SceneOpResult {
  const def = dataBlockTypeOf({ typeId });
  if (!def || !def.createBlank) {
    return { ok: false, error: `Cannot create a blank ${typeId} data-block.` };
  }
  const objectBlock = blocks.find((b) => b.id === objectId);
  if (!objectDataOf(objectBlock)) {
    return { ok: false, error: 'Object not found.' };
  }
  const dataId = env.newId();
  const baseName = typeId === NOTES_TYPE_ID ? 'Notes' : 'Rhythm';
  const createdBlock = def.createBlank({
    id: dataId,
    name: uniqueBlockName(blocks, baseName),
    createdAt: env.now,
    length: options?.duration ?? rational(4),
    timeSignature: options?.timeSignature ?? DEFAULT_TIME_SIGNATURE,
    subdivision: options?.subdivision,
  });
  const withData: StoredDataBlock[] = [...blocks, createdBlock];
  const linked = setPrimaryDataWithFit(withData, objectId, dataId, {
    fitDuration: options?.fitDuration,
    context: options?.context,
  });
  if (!linked.ok) {
    return linked;
  }
  return { ok: true, blocks: linked.blocks, created: [dataId] };
}

/**
 * Creates a new Object on the resolved Track and a fresh linked `notes` or `rhythm` data-block in
 * one atomic `SceneOpResult` (one undo step). `created` is `[objectId, dataBlockId]`.
 */
export function addPopulatedObject(
  blocks: readonly StoredDataBlock[],
  env: OpEnv,
  sceneId: string,
  targetId: string | null,
  typeId: QuickDataBlockTypeId,
  options?: {
    start?: Rational;
    duration?: Rational;
    timeSignature?: string;
    subdivision?: number | null;
    context?: AuditionContext;
  }
): SceneOpResult {
  const empty = addEmpty(blocks, env, sceneId, targetId);
  if (!empty.ok || !empty.created[0]) {
    return empty;
  }
  const objectId = empty.created[0];
  let currentBlocks = empty.blocks;
  if (options?.start || options?.duration) {
    const timed = setTimeSpan(currentBlocks, objectId, {
      ...(options.start ? { start: options.start } : {}),
      ...(options.duration ? { duration: options.duration } : {}),
    });
    if (!timed.ok) {
      return timed;
    }
    currentBlocks = timed.blocks;
  }
  const linked = createAndLinkDataBlock(currentBlocks, env, objectId, typeId, {
    duration: options?.duration,
    timeSignature: options?.timeSignature,
    subdivision: options?.subdivision,
    fitDuration: options?.duration === undefined,
    context: options?.context,
  });
  if (!linked.ok || !linked.created[0]) {
    return linked;
  }
  return { ok: true, blocks: linked.blocks, created: [objectId, linked.created[0]] };
}

/**
 * Drops an existing Desk packet data-block onto an Arranger Track at `start`, creating a new Object
 * linked to `dataBlockId` in one atomic undo step (auto-sized unless `fitDuration: false`).
 */
export function dropDataBlockOnTrack(
  blocks: readonly StoredDataBlock[],
  env: OpEnv,
  sceneId: string,
  trackId: string,
  dataBlockId: string,
  start: Rational,
  options?: { fitDuration?: boolean; context?: AuditionContext }
): SceneOpResult {
  const dataBlock = blocks.find((b) => b.id === dataBlockId);
  if (!dataBlock || dataBlock.payload.kind !== 'packet') {
    return { ok: false, error: 'Data-block not found.' };
  }
  const empty = addEmpty(blocks, env, sceneId, trackId);
  if (!empty.ok || !empty.created[0]) {
    return empty;
  }
  const objectId = empty.created[0];
  const positioned = setTimeSpan(empty.blocks, objectId, { start });
  if (!positioned.ok) {
    return positioned;
  }
  const linked = setPrimaryDataWithFit(positioned.blocks, objectId, dataBlockId, {
    fitDuration: options?.fitDuration,
    context: options?.context,
  });
  if (!linked.ok) {
    return linked;
  }
  return { ok: true, blocks: linked.blocks, created: [objectId] };
}
