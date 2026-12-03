import { pitchFromMidicents, pitchToMidicents } from '../../../../../lib/pitch-output/pitch';
import { DEFAULT_PERIOD, harmonizePitch } from '../pitchMath';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { PERIOD_CONTROLS, PITCH_SOURCES, mapNotes, setOf, validateSetParams } from './pitchInput';

export const HARMONIZE_ID = 'harmonize';

export const harmonizeModifier: ModifierDef = {
  id: HARMONIZE_ID,
  label: 'Harmonize',
  input: 'notes',
  output: 'notes',
  refSlots: [{ slot: 'set', label: 'Pitch set', accepts: PITCH_SOURCES }],
  controls: [
    {
      key: 'voices',
      label: 'Voices',
      kind: 'number',
      step: 1,
      min: 2,
      max: 8,
      help: 'Pitches per note, from 2 to 8.',
    },
    {
      key: 'step',
      label: 'Step',
      kind: 'number',
      step: 1,
      min: 1,
      max: 4,
      help: 'Stride upward through the pitch set, from 1 (consecutive members) to 4.',
    },
    ...PERIOD_CONTROLS,
  ],
  defaults: () => ({ voices: 3, step: 1, repeat: true, period: DEFAULT_PERIOD }),
  validateParams: (params) => {
    const { voices, step } = params;
    if (!Number.isInteger(voices) || (voices as number) < 2 || (voices as number) > 8) {
      return 'Voices must be a whole number from 2 to 8.';
    }
    if (!Number.isInteger(step) || (step as number) < 1 || (step as number) > 4) {
      return 'Step must be a whole number from 1 to 4.';
    }
    return validateSetParams(params);
  },
  run: (input, params, refs, context): ModifierRunResult => {
    const set = setOf(refs.set, params);
    if (!set) {
      return { ok: false, problem: 'Pitch set is empty' };
    }
    const options = {
      voices: params.voices as number,
      step: params.step as number,
      repeat: set.repeat,
      period: set.period,
    };
    return {
      ok: true,
      packet: mapNotes(
        input,
        context.instanceId,
        HARMONIZE_ID,
        { ...options, setId: refs.set.id },
        (pitches) =>
          pitches.flatMap((pitch) => {
            const mc = pitchToMidicents(pitch);
            const voiced = harmonizePitch(mc, set.members, options);
            return voiced.map((voicedMc, index) =>
              index === 0 && Math.abs(voicedMc - mc) <= 1e-9 ? pitch : pitchFromMidicents(voicedMc)
            );
          })
      ),
    };
  },
};
