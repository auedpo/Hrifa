import type { DataPacket } from '../../../model';
import {
  compareRational,
  multiplyRational,
  rational,
  rationalFromNumber,
  rationalToNumber,
  type Rational,
} from '../../../musicalTime';
import { isNoteItem } from '../../../notesEdits';
import { readNotesProperties, withNotesProperties } from '../../../notesProperties';
import { parseScaleFactor, scaleNotes, type ScaleMode } from '../../../noteTransforms';
import { hasStoredNotesProperties } from '../../notesWindow';
import type { ModifierDef, ModifierRunResult } from '../registry';
import {
  ALL_NOTES,
  OVERFLOW_PROBLEM,
  appendProvenance,
  isMusicalTimeOverflow,
} from './noteHelpers';

export const SCALE_TIME_ID = 'scale-time';

const SCALE_MODES: readonly ScaleMode[] = ['whole', 'individual'];

function scaleWholeCycleMetadata(packet: DataPacket, factor: Rational): DataPacket {
  const storedProps = hasStoredNotesProperties(packet) ? readNotesProperties(packet) : null;
  let nextPacket = packet;
  if (packet.frame?.musicalExtent) {
    const { grouping: _grouping, ...restFrame } = packet.frame;
    const nextQ = multiplyRational(packet.frame.musicalExtent.quarterNotes, factor);
    nextPacket = {
      ...packet,
      frame: {
        ...restFrame,
        extent: rationalToNumber(nextQ),
        musicalExtent: { ...packet.frame.musicalExtent, quarterNotes: nextQ },
      },
    };
  } else if (
    packet.frame?.extent !== undefined &&
    packet.frame.extent > 0 &&
    (packet.frame.unit === 'quarterNote' || packet.frame.unit === undefined)
  ) {
    const { grouping: _grouping, ...restFrame } = packet.frame;
    const nextQ = multiplyRational(rationalFromNumber(packet.frame.extent), factor);
    nextPacket = {
      ...packet,
      frame: {
        ...restFrame,
        extent: rationalToNumber(nextQ),
        musicalExtent: { quarterNotes: nextQ },
      },
    };
  }
  if (storedProps !== null) {
    nextPacket = withNotesProperties(nextPacket, {
      ...storedProps,
      length: multiplyRational(storedProps.length, factor),
      start: multiplyRational(storedProps.start, factor),
      loopStart: multiplyRational(storedProps.loopStart, factor),
      loopEnd: multiplyRational(storedProps.loopEnd, factor),
    });
  }
  return nextPacket;
}

function validateScaleTimeParams(params: Record<string, unknown>): string | null {
  if (!SCALE_MODES.includes(params.mode as ScaleMode)) {
    return 'Mode must be whole or individual.';
  }
  const raw = params.factor;
  if (typeof raw !== 'string' && (typeof raw !== 'number' || !Number.isFinite(raw))) {
    return 'Enter a scale factor such as 2, 0.5 or 3/2.';
  }
  const parsed = parseScaleFactor(raw);
  return parsed.ok ? null : parsed.error;
}

export const scaleTimeModifier: ModifierDef = {
  id: SCALE_TIME_ID,
  label: 'Scale Time',
  input: 'notes',
  output: 'notes',
  refSlots: [],
  controls: [
    {
      key: 'factor',
      label: 'Factor',
      kind: 'ratio',
      help: 'Time multiplier such as 2, 1/2, or 3/2.',
    },
    {
      key: 'mode',
      label: 'Mode',
      kind: 'choice',
      options: [
        { value: 'whole', label: 'Whole' },
        { value: 'individual', label: 'Individually' },
      ],
      help: 'Scale the whole cycle with rests, or each note length in place.',
    },
  ],
  defaults: () => ({ factor: '1', mode: 'whole' }),
  validateParams: validateScaleTimeParams,
  run: (input, params, _refs, context): ModifierRunResult => {
    if (input.kind !== 'events' || input.domain !== 'note') {
      return { ok: false, problem: 'Expected Notes events.' };
    }
    const invalid = validateScaleTimeParams(params);
    if (invalid) {
      return { ok: false, problem: invalid };
    }
    const parsed = parseScaleFactor(params.factor as string | number);
    if (!parsed.ok) {
      return { ok: false, problem: parsed.error };
    }
    const factor = parsed.value;
    const mode = params.mode as ScaleMode;
    const scalesCycle = mode === 'whole' && compareRational(factor, rational(1)) !== 0;

    if (!input.items.some(isNoteItem)) {
      if (!scalesCycle) {
        return { ok: true, packet: input };
      }
      try {
        return { ok: true, packet: scaleWholeCycleMetadata(input, factor) };
      } catch (error) {
        if (isMusicalTimeOverflow(error)) {
          return { ok: false, problem: OVERFLOW_PROBLEM };
        }
        throw error;
      }
    }

    const result = scaleNotes(input, ALL_NOTES, factor, mode);
    if (!result.ok) {
      return { ok: false, problem: result.error };
    }

    let nextPacket = result.packet;
    if (scalesCycle) {
      try {
        nextPacket = scaleWholeCycleMetadata(nextPacket, factor);
      } catch (error) {
        if (isMusicalTimeOverflow(error)) {
          return { ok: false, problem: OVERFLOW_PROBLEM };
        }
        throw error;
      }
    }

    return {
      ok: true,
      packet: appendProvenance(input, nextPacket, context.instanceId, SCALE_TIME_ID, params),
    };
  },
};
