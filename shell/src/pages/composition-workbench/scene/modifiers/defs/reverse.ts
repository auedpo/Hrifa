import { isNoteItem } from '../../../notesEdits';
import { reverseInTime, reverseOrder } from '../../../noteTransforms';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { ALL_NOTES, appendProvenance, makeDeterministicIdGenerator } from './noteHelpers';

export const REVERSE_ID = 'reverse';

type ReverseMode = 'time' | 'order';
const REVERSE_MODES: readonly ReverseMode[] = ['time', 'order'];

function validateReverseParams(params: Record<string, unknown>): string | null {
  if (!REVERSE_MODES.includes(params.mode as ReverseMode)) {
    return 'Mode must be time or order.';
  }
  return null;
}

export const reverseModifier: ModifierDef = {
  id: REVERSE_ID,
  label: 'Reverse',
  input: 'notes',
  output: 'notes',
  refSlots: [],
  controls: [
    {
      key: 'mode',
      label: 'Mode',
      kind: 'choice',
      options: [
        { value: 'time', label: 'In Time' },
        { value: 'order', label: 'Order' },
      ],
      help: 'Mirror note positions in time, or reverse pitch order across the rhythm.',
    },
  ],
  defaults: () => ({ mode: 'time' }),
  validateParams: validateReverseParams,
  run: (input, params, _refs, context): ModifierRunResult => {
    if (input.kind !== 'events' || input.domain !== 'note') {
      return { ok: false, problem: 'Expected Notes events.' };
    }
    const invalid = validateReverseParams(params);
    if (invalid) {
      return { ok: false, problem: invalid };
    }
    if (!input.items.some(isNoteItem)) {
      return { ok: true, packet: input };
    }
    const mode = params.mode as ReverseMode;
    const nextId = makeDeterministicIdGenerator(context.instanceId);
    const result =
      mode === 'time' ? reverseInTime(input, ALL_NOTES) : reverseOrder(input, ALL_NOTES, nextId);
    if (!result.ok) {
      return { ok: false, problem: result.error };
    }
    return {
      ok: true,
      packet: appendProvenance(input, result.packet, context.instanceId, REVERSE_ID, params),
    };
  },
};
