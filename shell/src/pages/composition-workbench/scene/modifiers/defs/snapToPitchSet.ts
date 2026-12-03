import { pitchFromMidicents, pitchToMidicents } from '../../../../../lib/pitch-output/pitch';
import { DEFAULT_PERIOD, nearestMember } from '../pitchMath';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { PERIOD_CONTROLS, PITCH_SOURCES, mapNotes, setOf, validateSetParams } from './pitchInput';

export const SNAP_TO_PITCH_SET_ID = 'snap-to-pitch-set';

export const snapModifier: ModifierDef = {
  id: SNAP_TO_PITCH_SET_ID,
  label: 'Snap to Pitch Set',
  input: 'notes',
  output: 'notes',
  refSlots: [{ slot: 'set', label: 'Pitch set', accepts: PITCH_SOURCES }],
  controls: PERIOD_CONTROLS,
  defaults: () => ({ repeat: true, period: DEFAULT_PERIOD }),
  validateParams: validateSetParams,
  run: (input, params, refs, context): ModifierRunResult => {
    const set = setOf(refs.set, params);
    if (!set) {
      return { ok: false, problem: 'Pitch set is empty' };
    }
    return {
      ok: true,
      packet: mapNotes(
        input,
        context.instanceId,
        SNAP_TO_PITCH_SET_ID,
        { repeat: set.repeat, period: set.period, setId: refs.set.id },
        (pitches) =>
          pitches.map((pitch) => {
            const mc = pitchToMidicents(pitch);
            const snapped = nearestMember(mc, set.members, set.repeat, set.period);
            if (snapped === null || Math.abs(snapped - mc) <= 1e-9) {
              return pitch;
            }
            return pitchFromMidicents(snapped);
          })
      ),
    };
  },
};
