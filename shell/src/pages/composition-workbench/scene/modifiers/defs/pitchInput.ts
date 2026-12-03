import { pitchEquals, type Pitch } from '../../../../../lib/pitch-output/pitch';
import { pitchClassMidicents } from '../../../dataBlocks/auditionPlans';
import { defaultAuditionSettings, type StoredDataBlock } from '../../../dataBlocks/registry';
import { PITCH_CLASSES_TYPE_ID, edoOf } from '../../../dataBlocks/types/pitchClasses';
import { PITCH_SET_TYPE_ID } from '../../../dataBlocks/types/pitchSet';
import type { NoteEventValue } from '../../../melodicization';
import { packet, type DataItem, type DataPacket } from '../../../model';
import {
  pitchClassGroupToArray,
  pitchGroupToArray,
  type PitchClassItemValue,
  type PitchItemValue,
} from '../../../pitch';
import type { ModifierControl } from '../registry';

export const PITCH_SOURCES = [PITCH_SET_TYPE_ID, PITCH_CLASSES_TYPE_ID] as const;

export const PERIOD_CONTROLS: readonly ModifierControl[] = [
  {
    key: 'repeat',
    label: 'Repeat',
    kind: 'toggle',
    help: 'Repeat the pitch set every period. Off keeps only the listed pitches.',
  },
  {
    key: 'period',
    label: 'Period',
    kind: 'number',
    step: 10,
    min: 1,
    help: 'Cents after which the pitch set repeats. Applies to a Pitch set only: a Pitch classes input always repeats at 1200.',
  },
];

/** What the pitch input holds, however it is stored. */
export interface PitchInput {
  /** One group of midicents per item, in order (Pitch classes placed as the audition places them). */
  groups: number[][];
  /** Pitch classes repeat every period by definition. */
  classes: boolean;
}

/**
 * The pitch input of a modifier. A Pitch set is its exact midicents; Pitch classes are placed as the
 * audition core places them (`pitchClassMidicents`: base octave 4, no offset, steps of the block's
 * own EDO, 12 when it has no `chromatic-N`). Item order and groups are kept (an audition plays a
 * set, Melodicize needs the sequence).
 */
export function pitchInputOf(block: StoredDataBlock): PitchInput {
  if (block.payload.kind !== 'packet') {
    return { groups: [], classes: false };
  }
  const source = block.payload.packet;
  if (block.typeId === PITCH_CLASSES_TYPE_ID) {
    const edo = edoOf(source);
    const groups = source.items.map((item) =>
      pitchClassMidicents(
        source.kind === 'events'
          ? ((item.value as { pitchClasses?: number[] }).pitchClasses ?? [])
          : pitchClassGroupToArray(item.value as PitchClassItemValue),
        defaultAuditionSettings,
        edo
      )
    );
    return { groups, classes: true };
  }
  return {
    groups: source.items.map((item) => pitchGroupToArray(item.value as PitchItemValue)),
    classes: false,
  };
}

export function pitchPacketOf(input: PitchInput, origin: StoredDataBlock): DataPacket {
  const sourceItems = origin.payload.kind === 'packet' ? origin.payload.packet.items : [];
  const items: DataItem[] = input.groups.map((pitches, index) => ({
    id: sourceItems[index]?.id ?? `p${index}`,
    value: pitches.length === 1 ? pitches[0] : pitches,
    provenance: sourceItems[index]?.provenance ?? [],
  }));
  return packet('list', 'pitch', items, [], undefined, { encoding: 'midicent' });
}

const unique = (values: number[]) =>
  values.filter((value, index) => values.indexOf(value) === index);

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function validateSetParams(params: Record<string, unknown>): string | null {
  if (typeof params.repeat !== 'boolean') {
    return 'Repeat must be on or off.';
  }
  if (!isPositiveFinite(params.period)) {
    return 'Period must be a number of cents above zero.';
  }
  return null;
}

/** A Pitch classes block is built from steps of 1200/N cents, so its own period is the octave. */
const CLASS_PERIOD = 1200;

/** The set a Snap or Harmonize works against: members in cents, whether it repeats, its period. */
export function setOf(
  block: StoredDataBlock,
  params: Record<string, unknown>
): { members: number[]; repeat: boolean; period: number } | null {
  const input = pitchInputOf(block);
  const members = unique(input.groups.flat().filter((value) => Number.isFinite(value)));
  if (members.length === 0) {
    return null;
  }
  return {
    members,
    repeat: input.classes || params.repeat === true,
    // Pitch classes are N steps per OCTAVE (their encoding), so they repeat at 1200 whatever Period says;
    // Period applies to a Pitch set (use one for a non-octave scale).
    period: input.classes ? CLASS_PERIOD : (params.period as number),
  };
}

export function mapNotes(
  input: DataPacket,
  instanceId: string,
  transformation: string,
  parameters: Record<string, unknown>,
  change: (pitches: Pitch[]) => Pitch[]
): DataPacket {
  const items = (input as DataPacket<NoteEventValue>).items.map((item) => {
    const next = change(item.value.pitches);
    const deduped = next.filter(
      (pitch, index) => next.findIndex((other) => pitchEquals(other, pitch)) === index
    );
    return {
      ...item,
      value: { ...item.value, pitches: deduped },
      provenance: [
        ...item.provenance,
        { sourceNodeInstance: instanceId, sourceItemIds: [item.id], transformation, parameters },
      ],
    };
  });
  return { ...input, items };
}
