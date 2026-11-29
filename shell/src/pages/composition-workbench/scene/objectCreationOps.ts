import { auditionBlock } from '../dataBlocks/audition';
import { defaultAuditionContext } from '../dataBlocks/auditionPlans';
import {
  defaultAuditionSettings,
  type AuditionContext,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID, rhythmPulseLength } from '../dataBlocks/types/rhythm';
import { multiplyRational, rationalFromNumber, type Rational } from '../musicalTime';
import { hasNotesProperties, readNotesProperties } from '../notesProperties';
import { notesSourceWindow } from './notesWindow';
import { setPrimaryData, setTimeSpan, type SceneOpResult } from './sceneOps';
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
