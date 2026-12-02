import { createNotePacketPerformancePlan } from '../../audio/performancePlans';
import { jsonEqual } from '../../dataBlock';
import type { NoteEventValue } from '../../melodicization';
import type { DataPacket } from '../../model';
import { defaultMusicalTimeline, rational } from '../../musicalTime';
import { resolveSamePitchOverlaps, type NoteItem } from '../../notesEdits';
import {
  DEFAULT_TIME_SIGNATURE,
  freezeNotesProperties,
  withNotesProperties,
} from '../../notesProperties';
import { notesOperators } from '../../noteTransforms';
import type { RotationSessionCore } from '../../rotationSession';
import { auditionLabel } from '../auditionPlans';
import { registerDataBlockType } from '../registry';
import { blankFrame, emptyPacket, packetBlock, refuseWhenEmpty } from './blank';

export const NOTES_TYPE_ID = 'notes';

/**
 * Overlap reference for same-pitch resolution: restores pre-rotation session originals and strips
 * wrap piece lineage so pre-existing overlaps stay intact across rotation steps.
 */
function overlapReference(
  base: DataPacket,
  rotation: RotationSessionCore | undefined
): { reference: DataPacket; lineage: ReadonlyMap<string, string> | undefined } {
  if (!rotation) {
    return { reference: base, lineage: undefined };
  }
  const lineage = new Map<string, string>();
  for (const [original, pieces] of Object.entries(rotation.pieceIds)) {
    for (const piece of pieces) {
      lineage.set(piece, original);
    }
  }
  const originals = new Map(rotation.originals.map((item) => [item.id, item as NoteItem]));
  const items = base.items
    .filter((item) => !lineage.has(item.id))
    .map((item) => originals.get(item.id) ?? item);
  return { reference: { ...base, items }, lineage };
}

/** Notes: `events | note`, edited in the piano roll and heard through the note performance plan. */
export function registerNotesType() {
  return registerDataBlockType({
    id: NOTES_TYPE_ID,
    label: 'Notes',
    container: 'events',
    family: 'placed',
    channels: ['onset', 'duration', 'pitch', 'amplitude'],
    payload: 'packet',
    accepts: (packet) => packet.kind === 'events' && packet.domain === 'note',
    prepareEdit: freezeNotesProperties,
    normalizeEdit: (next, base, context) => {
      const { reference, lineage } = overlapReference(base, context.rotation);
      const resolved = resolveSamePitchOverlaps(next, reference, context.newId, lineage);
      if (resolved.packet !== next) {
        if (jsonEqual(resolved.packet.items, base.items)) {
          return {
            packet: resolved.packet,
            survivorOf: resolved.survivorOf,
            unchangedMessage: 'Those notes are already in the data-block.',
          };
        }
        return {
          packet: resolved.packet,
          survivorOf: resolved.survivorOf,
          endRotation: true,
        };
      }
      return { packet: resolved.packet, survivorOf: resolved.survivorOf };
    },
    createBlank: (request) =>
      packetBlock(
        NOTES_TYPE_ID,
        request,
        // Every block carries all its properties: play from the start, loop the whole length.
        withNotesProperties(
          { ...emptyPacket('events', 'note'), frame: blankFrame(request.length) },
          {
            length: request.length,
            start: rational(0),
            loopOn: true,
            loopStart: rational(0),
            loopEnd: request.length,
            timeSignature: request.timeSignature ?? DEFAULT_TIME_SIGNATURE,
            subdivision: request.subdivision ?? null,
          }
        )
      ),
    // Bound to the piano-roll editor by `registerDataBlockEditor` (components/NotesEditor.tsx).
    editorId: 'note-roll',
    propertiesId: 'notes-properties',
    preview: 'note-strip',
    operators: notesOperators,
    // As written, through the existing note plan (A1). One cycle: the packet's extent or the end of
    // the last note (the plan's own duration).
    audition: {
      refuse: refuseWhenEmpty,
      build: (block) => {
        if (block.payload.kind !== 'packet') {
          throw new Error('Notes hold a packet.');
        }
        const plan = createNotePacketPerformancePlan({
          sourceId: block.id,
          packet: block.payload.packet as DataPacket<NoteEventValue>,
          timeline: defaultMusicalTimeline,
        });
        return { plan, cycleLength: plan.duration, label: auditionLabel(block) };
      },
    },
  });
}
