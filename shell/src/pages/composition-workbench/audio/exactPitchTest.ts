import type { Monzo } from '../../../lib/harmonic-field/types';
import type { SecondsPerformancePlan } from './types';

export type ExactPitchTestKind = 'comma-81-80' | 'slow-10001' | 'control-rounded';

const SOURCE_ID = 'dev:exact-pitch-test';

interface TestNote {
  pitchMidicents: number;
  monzo?: Monzo;
}

function notesFor(kind: ExactPitchTestKind): { notes: [TestNote, TestNote]; seconds: number } {
  switch (kind) {
    case 'comma-81-80':
      return {
        seconds: 8,
        notes: [
          { pitchMidicents: 6000, monzo: {} },
          {
            pitchMidicents: 6000 + 1200 * Math.log2(81 / 80),
            monzo: { 2: -4, 3: 4, 5: -1 },
          },
        ],
      };
    case 'slow-10001':
      return {
        seconds: 24,
        notes: [
          { pitchMidicents: 8400, monzo: { 2: 2 } },
          {
            pitchMidicents: 8400 + 1200 * Math.log2(10001 / 10000),
            monzo: { 2: -2, 73: 1, 137: 1, 5: -4 },
          },
        ],
      };
    case 'control-rounded':
      return { seconds: 8, notes: [{ pitchMidicents: 6000 }, { pitchMidicents: 6000 }] };
  }
}

/** Temporary listening test: two simultaneous sine notes from exact ratios (or rounded, as the control). */
export function exactPitchTestPlan(kind: ExactPitchTestKind): SecondsPerformancePlan {
  const id = `${SOURCE_ID}:${kind}`;
  const { notes, seconds } = notesFor(kind);
  return {
    id,
    sourceId: SOURCE_ID,
    timebase: { kind: 'seconds' },
    durationSeconds: seconds,
    warnings: [],
    events: notes.map((note, index) => ({
      id: `${id}:${index === 0 ? 'a' : 'b'}`,
      atSeconds: 0,
      durationSeconds: seconds,
      pitchMidicents: note.pitchMidicents,
      ...(note.monzo !== undefined ? { monzo: note.monzo } : {}),
      velocity: 0.5,
      instrumentId: 'preview.sine',
      busId: 'preview',
      provenance: [],
    })),
  };
}
