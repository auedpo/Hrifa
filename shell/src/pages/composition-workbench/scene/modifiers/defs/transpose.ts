import { ratioNote } from '../../../../../lib/harmonic-field';
import {
  pitchAddCents,
  pitchAddEdoSteps,
  pitchAddMonzo,
  pitchAddOctaves,
  pitchEquals,
  pitchToMidicents,
  type Pitch,
} from '../../../../../lib/pitch-output/pitch';
import type { DataItem } from '../../../model';
import { isNoteItem, noteLabel } from '../../../notesEdits';
import type { ModifierDef, ModifierRunResult } from '../registry';
import { MAX_MIDICENTS, MIN_MIDICENTS } from './noteHelpers';

export const TRANSPOSE_ID = 'transpose';

type TransposeUnit = 'edo' | 'cents' | 'ratio';
const TRANSPOSE_UNITS: readonly TransposeUnit[] = ['edo', 'cents', 'ratio'];
const RATIO_PATTERN = /^\s*(\d+)\s*[/:]\s*(\d+)\s*$/;

function parseRatioPair(value: unknown): { num: number; den: number } | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = RATIO_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const num = Number(match[1]);
  const den = Number(match[2]);
  if (
    !Number.isSafeInteger(num) ||
    !Number.isSafeInteger(den) ||
    num < 1 ||
    num > 1_000_000 ||
    den < 1 ||
    den > 1_000_000
  ) {
    return null;
  }
  return { num, den };
}

function validateTransposeParams(params: Record<string, unknown>): string | null {
  if (!TRANSPOSE_UNITS.includes(params.unit as TransposeUnit)) {
    return 'Unit must be EDO steps, cents or ratio.';
  }
  const { edo, steps, cents, ratio } = params;
  if (!Number.isSafeInteger(edo) || (edo as number) < 1 || (edo as number) > 1200) {
    return 'EDO must be a whole number from 1 to 1200.';
  }
  if (typeof steps !== 'number' || !Number.isFinite(steps) || steps < -1200 || steps > 1200) {
    return 'Steps must be a number from -1200 to 1200.';
  }
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents < -12000 || cents > 12000) {
    return 'Cents must be a number from -12000 to 12000.';
  }
  if (!parseRatioPair(ratio)) {
    return 'Ratio must be a fraction such as 3/2 or 5:4 with whole numbers from 1 to 1000000.';
  }
  return null;
}

export const transposeModifier: ModifierDef = {
  id: TRANSPOSE_ID,
  label: 'Transpose',
  input: 'notes',
  output: 'notes',
  refSlots: [],
  controls: [
    {
      key: 'unit',
      label: 'Unit',
      kind: 'choice',
      options: [
        { value: 'edo', label: 'EDO Steps' },
        { value: 'cents', label: 'Cents' },
        { value: 'ratio', label: 'Ratio' },
      ],
      help: 'How the transposition interval is measured.',
    },
    {
      key: 'steps',
      label: 'Steps',
      kind: 'number',
      step: 1,
      min: -1200,
      max: 1200,
      showWhen: { key: 'unit', equals: 'edo' },
      help: 'Steps to shift in the chosen EDO, from -1200 to 1200.',
    },
    {
      key: 'edo',
      label: 'EDO',
      kind: 'number',
      step: 1,
      min: 1,
      max: 1200,
      showWhen: { key: 'unit', equals: 'edo' },
      help: 'Equal divisions of the octave for step transposition, from 1 to 1200.',
    },
    {
      key: 'cents',
      label: 'Cents',
      kind: 'number',
      step: 10,
      min: -12000,
      max: 12000,
      suffix: ' c',
      showWhen: { key: 'unit', equals: 'cents' },
      help: 'Interval in cents, from -12000 to 12000.',
    },
    {
      key: 'ratio',
      label: 'Ratio',
      kind: 'ratio',
      showWhen: { key: 'unit', equals: 'ratio' },
      help: 'Positive frequency ratio such as 3/2 or 5:4.',
    },
  ],
  defaults: () => ({ unit: 'edo', steps: 0, edo: 12, cents: 0, ratio: '1/1' }),
  validateParams: validateTransposeParams,
  run: (input, params, _refs, context): ModifierRunResult => {
    if (input.kind !== 'events' || input.domain !== 'note') {
      return { ok: false, problem: 'Expected Notes events.' };
    }
    const invalid = validateTransposeParams(params);
    if (invalid) {
      return { ok: false, problem: invalid };
    }
    if (!input.items.some(isNoteItem)) {
      return { ok: true, packet: input };
    }

    const unit = params.unit as TransposeUnit;
    let isIdentity = false;
    let shiftPitch: (pitch: Pitch) => Pitch;

    if (unit === 'edo') {
      const edo = params.edo as number;
      const steps = params.steps as number;
      isIdentity = steps === 0;
      shiftPitch = (pitch) => (steps === 0 ? pitch : pitchAddEdoSteps(pitch, edo, steps));
    } else if (unit === 'cents') {
      const cents = params.cents as number;
      isIdentity = cents === 0;
      shiftPitch = (pitch) => (cents === 0 ? pitch : pitchAddCents(pitch, cents));
    } else {
      const pair = parseRatioPair(params.ratio);
      if (!pair) {
        return { ok: false, problem: 'Invalid ratio.' };
      }
      const monzo = ratioNote(pair.num, pair.den).m ?? {};
      const pureOctave = Object.keys(monzo).every((key) => key === '2');
      const octaves = monzo['2'] ?? 0;
      isIdentity = pureOctave && octaves === 0;
      shiftPitch = pureOctave
        ? (pitch) => (octaves === 0 ? pitch : pitchAddOctaves(pitch, octaves))
        : (pitch) => pitchAddMonzo(pitch, monzo);
    }

    const nextItems: DataItem[] = [];
    for (const item of input.items) {
      if (!isNoteItem(item)) {
        nextItems.push(item);
        continue;
      }
      const shifted = item.value.pitches.map(shiftPitch);
      if (!isIdentity) {
        for (const pitch of shifted) {
          const mc = pitchToMidicents(pitch);
          if (mc < MIN_MIDICENTS || mc > MAX_MIDICENTS) {
            return {
              ok: false,
              problem: 'Transposing would move a note off the keyboard (0 to 12700 cents).',
            };
          }
        }
      }
      const deduped = shifted.filter(
        (pitch, index) => shifted.findIndex((other) => pitchEquals(other, pitch)) === index
      );
      nextItems.push({
        ...item,
        ...(isIdentity ? {} : { label: noteLabel(deduped, item.value.onset) }),
        value: isIdentity ? item.value : { ...item.value, pitches: deduped },
        provenance: [
          ...item.provenance,
          {
            sourceNodeInstance: context.instanceId,
            sourceItemIds: [item.id],
            transformation: TRANSPOSE_ID,
            parameters: { ...params },
          },
        ],
      });
    }

    return { ok: true, packet: { ...input, items: nextItems } };
  },
};
