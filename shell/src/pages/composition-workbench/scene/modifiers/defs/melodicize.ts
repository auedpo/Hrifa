import { rhythmPulseLength } from '../../../dataBlocks/types/rhythm';
import { melodicize, type NoteEventValue, type PitchAllocation } from '../../../melodicization';
import { rationalToNumber } from '../../../musicalTime';
import { compositedOnsetVelocities } from '../../../rhythmPacketEdits';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { PITCH_SOURCES, pitchInputOf, pitchPacketOf } from './pitchInput';

export const MELODICIZE_ID = 'melodicize';

const ALLOCATIONS: readonly PitchAllocation[] = ['cycle', 'cycle-rhythm', 'zip', 'cartesian'];

export const melodicizeModifier: ModifierDef = {
  id: MELODICIZE_ID,
  label: 'Melodicize',
  input: 'rhythm',
  output: 'notes',
  refSlots: [{ slot: 'pitches', label: 'Pitch set', accepts: PITCH_SOURCES }],
  controls: [
    {
      key: 'allocation',
      label: 'Allocation',
      kind: 'choice',
      options: [
        { value: 'cycle', label: 'Cycle' },
        { value: 'cycle-rhythm', label: 'Cycle Rhythm' },
        { value: 'zip', label: 'Zip' },
        { value: 'cartesian', label: 'Cartesian' },
      ],
      help: 'How the pitches are given to the rhythm attacks.',
    },
    {
      key: 'articulationPercent',
      label: 'Length %',
      kind: 'number',
      step: 5,
      min: 1,
      max: 200,
      help: 'Note length as a percent of the time to the next attack, from 1 to 200.',
    },
  ],
  // The Melodicization node's defaults: Cycle, articulation 100%.
  defaults: () => ({ allocation: 'cycle', articulationPercent: 100 }),
  validateParams: (params) => {
    if (!ALLOCATIONS.includes(params.allocation as PitchAllocation)) {
      return 'Allocation must be Cycle, Cycle rhythm, Zip or Cartesian.';
    }
    const percent = params.articulationPercent;
    return Number.isSafeInteger(percent) && (percent as number) > 0 && (percent as number) <= 200
      ? null
      : 'Articulation must be a whole number above 0 and up to 200 percent.';
  },
  run: (input, params, refs, context): ModifierRunResult => {
    if (input.kind !== 'list' || input.domain !== 'duration') {
      return { ok: false, problem: 'The rhythm must be a list of durations' };
    }
    const pitchBlock = refs.pitches;
    const pitches = pitchPacketOf(pitchInputOf(pitchBlock), pitchBlock);
    if (pitches.items.length === 0) {
      return { ok: false, problem: 'Pitch set is empty' };
    }
    const pulseUnit = rhythmPulseLength(input, context.pulseUnit);
    const result = melodicize({
      instanceId: context.instanceId,
      // A rhythm block's durations are inter-onset by definition, even when a producer left the role off.
      rhythm: { ...input, role: input.role ?? 'interOnset' },
      pitches,
      allocation: params.allocation as PitchAllocation,
      // The rhythm's own pulse when its frame has one (as the Rhythm plays alone), else the transport's:
      // adding Melodicize never changes when the notes fall.
      pulseUnit,
      articulationPercent: params.articulationPercent as number,
    });
    if (result.errors.length > 0) {
      return { ok: false, problem: result.errors.join(' ') };
    }
    const onsetVelocities = compositedOnsetVelocities(input);
    if (!onsetVelocities || onsetVelocities.size === 0) {
      return { ok: true, packet: result.packet };
    }
    const pulseQ = Math.max(1 / 128, rationalToNumber(pulseUnit.quarterNotes));
    const cyclePulses =
      input.frame?.extent && input.frame.extent > 0 ? input.frame.extent : undefined;
    const items = result.packet.items.map((item) => {
      const value = item.value as NoteEventValue | undefined;
      if (!value || !value.onset) {
        return item;
      }
      const rawPulses = rationalToNumber(value.onset.quarterNotes) / pulseQ;
      const exactKey = Math.round(rawPulses * 1e6) / 1e6;
      const modKey =
        cyclePulses !== undefined
          ? Math.round((((rawPulses % cyclePulses) + cyclePulses) % cyclePulses) * 1e6) / 1e6
          : exactKey;
      const velocity = onsetVelocities.get(exactKey) ?? onsetVelocities.get(modKey);
      return velocity === undefined ? item : { ...item, value: { ...value, velocity } };
    });
    return { ok: true, packet: { ...result.packet, items } };
  },
};
