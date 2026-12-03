import { isNoteItem } from '../../../notesEdits';
import { invertNotes, type InvertAxisMode } from '../../../noteTransforms';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { ALL_NOTES, MAX_MIDICENTS, MIN_MIDICENTS, appendProvenance } from './noteHelpers';

export const INVERT_ID = 'invert';

const INVERT_MODES: readonly InvertAxisMode[] = ['on-key', 'between', 'negative'];

function validateInvertParams(params: Record<string, unknown>): string | null {
  if (!INVERT_MODES.includes(params.mode as InvertAxisMode)) {
    return 'Mode must be on-key, between or negative.';
  }
  if (typeof params.useAxis !== 'boolean') {
    return 'Use axis must be on or off.';
  }
  const axis = params.axisMidicents;
  if (
    typeof axis !== 'number' ||
    !Number.isFinite(axis) ||
    axis < MIN_MIDICENTS ||
    axis > MAX_MIDICENTS
  ) {
    return 'Axis must be a pitch from 0 to 12700 cents.';
  }
  return null;
}

export const invertModifier: ModifierDef = {
  id: INVERT_ID,
  label: 'Invert',
  input: 'notes',
  output: 'notes',
  refSlots: [],
  controls: [
    {
      key: 'mode',
      label: 'Mode',
      kind: 'choice',
      options: [
        { value: 'on-key', label: 'On Key' },
        { value: 'between', label: 'Between' },
        { value: 'negative', label: 'Negative' },
      ],
      help: 'Mirror on the pitch, halfway to the step above, or around tonic and fifth.',
    },
    {
      key: 'useAxis',
      label: 'Fixed Axis',
      kind: 'toggle',
      help: 'Mirror around a fixed pitch instead of the notes themselves.',
    },
    {
      key: 'axisMidicents',
      label: 'Axis',
      kind: 'number',
      step: 100,
      min: 0,
      max: 12700,
      suffix: ' mc',
      showWhen: { key: 'useAxis', equals: true },
      help: 'Axis pitch in midicents (6000 is C4), from 0 to 12700.',
    },
  ],
  defaults: () => ({ mode: 'on-key', useAxis: false, axisMidicents: 6000 }),
  validateParams: validateInvertParams,
  run: (input, params, _refs, context): ModifierRunResult => {
    if (input.kind !== 'events' || input.domain !== 'note') {
      return { ok: false, problem: 'Expected Notes events.' };
    }
    const invalid = validateInvertParams(params);
    if (invalid) {
      return { ok: false, problem: invalid };
    }
    if (!input.items.some(isNoteItem)) {
      return { ok: true, packet: input };
    }
    const mode = params.mode as InvertAxisMode;
    const axis = params.useAxis ? (params.axisMidicents as number) : undefined;
    const result = invertNotes(input, ALL_NOTES, axis, undefined, { mode });
    if (!result.ok) {
      return { ok: false, problem: result.error };
    }
    return {
      ok: true,
      packet: appendProvenance(input, result.packet, context.instanceId, INVERT_ID, params),
    };
  },
};
