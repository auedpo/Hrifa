import { isNoteItem } from '../../../notesEdits';
import { rotateDurations, rotateInTime, rotateValues } from '../../../noteTransforms';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { ALL_NOTES, appendProvenance, makeDeterministicIdGenerator } from './noteHelpers';

export const ROTATE_ID = 'rotate';

type RotateMode = 'values' | 'durations' | 'time';
const ROTATE_MODES: readonly RotateMode[] = ['values', 'durations', 'time'];

function validateRotateParams(params: Record<string, unknown>): string | null {
  if (!ROTATE_MODES.includes(params.mode as RotateMode)) {
    return 'Mode must be values, durations or time.';
  }
  const { amount, stepQuarters } = params;
  if (!Number.isSafeInteger(amount) || (amount as number) < -4096 || (amount as number) > 4096) {
    return 'Amount must be a whole number from -4096 to 4096.';
  }
  if (
    typeof stepQuarters !== 'number' ||
    !Number.isFinite(stepQuarters) ||
    stepQuarters < 1 / 128 ||
    stepQuarters > 64
  ) {
    return 'Step must be between 1/128 and 64 quarter notes.';
  }
  return null;
}

export const rotateModifier: ModifierDef = {
  id: ROTATE_ID,
  label: 'Rotate',
  input: 'notes',
  output: 'notes',
  refSlots: [],
  controls: [
    {
      key: 'mode',
      label: 'Mode',
      kind: 'choice',
      options: [
        { value: 'time', label: 'Time' },
        { value: 'values', label: 'Values' },
        { value: 'durations', label: 'Durations' },
      ],
      help: 'Rotate positions in time, note pitches, or note lengths.',
    },
    {
      key: 'amount',
      label: 'Amount',
      kind: 'number',
      step: 1,
      min: -4096,
      max: 4096,
      help: 'Steps or chord slots to rotate, positive forward and negative backward.',
    },
    {
      key: 'stepQuarters',
      label: 'Step (Q)',
      kind: 'number',
      step: 0.25,
      min: 1 / 128,
      max: 64,
      showWhen: { key: 'mode', equals: 'time' },
      help: 'Step size in quarter notes for time rotation (0.25 is a sixteenth note).',
    },
  ],
  defaults: () => ({ mode: 'time', amount: 0, stepQuarters: 0.25 }),
  validateParams: validateRotateParams,
  run: (input, params, _refs, context): ModifierRunResult => {
    if (input.kind !== 'events' || input.domain !== 'note') {
      return { ok: false, problem: 'Expected Notes events.' };
    }
    const invalid = validateRotateParams(params);
    if (invalid) {
      return { ok: false, problem: invalid };
    }
    if (!input.items.some(isNoteItem)) {
      return { ok: true, packet: input };
    }
    const mode = params.mode as RotateMode;
    const amount = params.amount as number;
    const stepQuarters = params.stepQuarters as number;
    const nextId = makeDeterministicIdGenerator(context.instanceId);

    const result =
      mode === 'values'
        ? rotateValues(input, ALL_NOTES, amount, nextId)
        : mode === 'durations'
          ? rotateDurations(input, ALL_NOTES, amount)
          : rotateInTime(input, ALL_NOTES, amount, stepQuarters);

    if (!result.ok) {
      return { ok: false, problem: result.error };
    }
    return {
      ok: true,
      packet: appendProvenance(input, result.packet, context.instanceId, ROTATE_ID, params),
    };
  },
};
