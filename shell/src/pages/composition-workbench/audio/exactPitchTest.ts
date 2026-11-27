import {
  centsPitch,
  monzoPitch,
  pitchAddOctaves,
  type Pitch,
} from '../../../lib/pitch-output/pitch';
import type { SecondsPerformancePlan } from './types';

export type ExactPitchTestKind = 'comma-81-80' | 'slow-10001' | 'control-rounded';

const SOURCE_ID = 'dev:exact-pitch-test';

function notesFor(kind: ExactPitchTestKind): { notes: [Pitch, Pitch]; seconds: number } {
  switch (kind) {
    case 'comma-81-80':
      return {
        seconds: 8,
        notes: [monzoPitch({}), monzoPitch({ 2: -4, 3: 4, 5: -1 })],
      };
    case 'slow-10001':
      return {
        seconds: 24,
        notes: [
          monzoPitch({ 2: 2 }),
          pitchAddOctaves(monzoPitch({ 2: -4, 5: -4, 73: 1, 137: 1 }), 2),
        ],
      };
    case 'control-rounded':
      return { seconds: 8, notes: [centsPitch(0), centsPitch(0)] };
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
    events: notes.map((pitch, index) => ({
      id: `${id}:${index === 0 ? 'a' : 'b'}`,
      atSeconds: 0,
      durationSeconds: seconds,
      pitch,
      velocity: 0.5,
      instrumentId: 'preview.sine',
      busId: 'preview',
      provenance: [],
    })),
  };
}
