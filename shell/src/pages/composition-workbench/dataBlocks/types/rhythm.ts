import { pitchFromMidicents } from '../../../../lib/pitch-output/pitch';
import type { InstrumentId, MusicalPerformanceEvent } from '../../audio/types';
import { rhythmOperators } from '../../dataBlockTransformPacks';
import type { DataPacket } from '../../model';
import {
  addRational,
  compareRational,
  multiplyRational,
  musicalDuration,
  rational,
  rationalFromNumber,
  subtractRational,
  type MusicalDuration,
  type Rational,
} from '../../musicalTime';
import { rhythmOrigin } from '../../rhythmFrame';
import { readRhythmLanesMetadata } from '../../rhythmPacketEdits';
import { DEFAULT_GATE_PERCENT, realizeRhythm, type RhythmStep } from '../../rhythmRealization';
import { auditionLabel, musicalPlanOf } from '../auditionPlans';
import {
  registerDataBlockType,
  type AuditionContext,
  type AuditionPlan,
  type AuditionSettings,
  type StoredDataBlock,
} from '../registry';
import { rhythmPlayWindow, windowEvents } from '../rhythmWindow';
import { emptyPacket, packetBlock, refuseWhenEmpty } from './blank';

export const RHYTHM_TYPE_ID = 'rhythm';

/**
 * How long one pulse of the rhythm is: the frame's own size when it has one (unit quarterNote, or
 * `musicalExtent / extent`), else the transport's pulse from the context.
 */
export function rhythmPulseLength(source: DataPacket, fallback: MusicalDuration): MusicalDuration {
  const frame = source.frame;
  if (frame?.unit === 'quarterNote') {
    return musicalDuration(1);
  }
  if (frame?.musicalExtent && frame.extent && frame.extent > 0) {
    const whole = frame.musicalExtent.quarterNotes;
    const pulses = rationalFromNumber(frame.extent);
    if (whole.numerator > 0) {
      return {
        quarterNotes: rational(
          whole.numerator * pulses.denominator,
          whole.denominator * pulses.numerator
        ),
      };
    }
  }
  return fallback;
}

/** The block's length in quarters from its frame, or null when the frame has none. */
export function rhythmFrameLength(source: DataPacket, pulseUnit: MusicalDuration): Rational | null {
  const musical = source.frame?.musicalExtent?.quarterNotes;
  if (musical && musical.numerator > 0) {
    return musical;
  }
  const extent = source.frame?.extent;
  if (extent !== undefined && Number.isFinite(extent) && extent > 0) {
    const len = multiplyRational(
      rhythmPulseLength(source, pulseUnit).quarterNotes,
      rationalFromNumber(extent)
    );
    return len.numerator > 0 ? len : null;
  }
  return null;
}

/**
 * What plays of a block: its stored window when it has one (the Notes rule, see `rhythmWindow.ts`),
 * else everything inside its length.
 */
function playable(
  source: DataPacket,
  events: MusicalPerformanceEvent[],
  cycle: Rational
): { events: MusicalPerformanceEvent[]; cycle: Rational } {
  const win = rhythmPlayWindow(source, cycle);
  return win
    ? { events: windowEvents(trimToCycle(events, cycle), win), cycle: win.length }
    : { events: trimToCycle(events, cycle), cycle };
}

/**
 * What plays inside the block's length: a hit at or after the end is kept in the data-block but not
 * played, and a hit crossing the end is cut there (a shortened length trims, nothing is deleted).
 */
function trimToCycle(
  events: MusicalPerformanceEvent[],
  cycle: Rational
): MusicalPerformanceEvent[] {
  const out: MusicalPerformanceEvent[] = [];
  for (const event of events) {
    const at = event.at.quarterNotes;
    if (compareRational(at, cycle) >= 0) {
      continue;
    }
    const end = addRational(at, event.duration.quarterNotes);
    out.push(
      compareRational(end, cycle) > 0
        ? { ...event, duration: { quarterNotes: subtractRational(cycle, at) } }
        : event
    );
  }
  return out;
}

/** The steps of a rhythm packet: inter-onset durations, or the bits of a rhythm pattern. */
function stepsOf(source: DataPacket): RhythmStep[] {
  if (source.domain === 'rhythmPattern') {
    const bits = (source.items[0]?.value as { bits?: number[] } | undefined)?.bits ?? [];
    // Each pulse is an onset (1) or a rest (0); a rest is a negative step.
    return bits.map((bit) => ({ duration: bit ? 1 : -1 }));
  }
  return source.items.map((item) => ({
    duration: Number(item.value),
    tie: item.tie,
    itemId: item.id,
  }));
}

function buildRhythm(
  block: StoredDataBlock,
  _settings: AuditionSettings,
  context: AuditionContext
): AuditionPlan {
  if (block.payload.kind !== 'packet') {
    throw new Error('A Rhythm holds a packet.');
  }
  const source = block.payload.packet;
  const pulse = rhythmPulseLength(source, context.pulseUnit);
  const cyclic = source.frame?.topology === 'cyclic';
  const lanesMeta = readRhythmLanesMetadata(source);

  if (lanesMeta !== null) {
    const extent = source.frame?.extent;
    const maxEndPulses = lanesMeta.hits.reduce(
      (max, hit) => Math.max(max, hit.startPulses + hit.durationPulses),
      0
    );
    const cycleQuarters =
      source.frame?.musicalExtent?.quarterNotes ??
      (extent && extent > 0
        ? multiplyRational(pulse.quarterNotes, rationalFromNumber(extent))
        : multiplyRational(pulse.quarterNotes, rationalFromNumber(maxEndPulses)));
    if (compareRational(cycleQuarters, rational(0)) <= 0) {
      throw new Error('This rhythm has no length to play.');
    }
    const gateRatio = rational(Math.round(DEFAULT_GATE_PERCENT * 100), 10_000);
    const events = lanesMeta.hits
      .map((hit): MusicalPerformanceEvent => {
        let at = multiplyRational(pulse.quarterNotes, rationalFromNumber(hit.startPulses));
        while (cyclic && compareRational(at, cycleQuarters) >= 0) {
          at = subtractRational(at, cycleQuarters);
        }
        const rawDur = multiplyRational(pulse.quarterNotes, rationalFromNumber(hit.durationPulses));
        return {
          id: `${block.id}:${hit.laneId}:hit:${hit.id}`,
          at: { quarterNotes: at },
          duration: { quarterNotes: multiplyRational(rawDur, gateRatio) },
          pitch: pitchFromMidicents(context.rhythmSound.pitchMidicents),
          velocity: hit.velocity,
          instrumentId: context.rhythmSound.instrumentId as InstrumentId,
          busId: 'preview',
          provenance: [
            ...hit.provenance,
            {
              sourceNodeInstance: block.id,
              sourceItemIds: [hit.id],
              transformation: 'realize-rhythm',
              parameters: { layer: hit.laneId, gatePercent: DEFAULT_GATE_PERCENT },
            },
          ],
        };
      })
      .sort((x, y) => compareRational(x.at.quarterNotes, y.at.quarterNotes));
    const shown = playable(source, events, cycleQuarters);
    const cycleLength = { quarterNotes: shown.cycle };
    return {
      plan: musicalPlanOf(block, shown.events, cycleLength, []),
      cycleLength,
      label: auditionLabel(block),
    };
  }

  // The existing realization (rests, ties, gate, exact fractions), never a second copy.
  const realized = realizeRhythm({
    sourceId: block.id,
    layerId: 'audition',
    steps: stepsOf(source),
    origin: rhythmOrigin(source),
    cyclic,
    pulseUnit: pulse,
    sound: context.rhythmSound,
  });
  const extent = source.frame?.extent;
  const cycleQuarters =
    source.frame?.musicalExtent?.quarterNotes ??
    (extent && extent > 0
      ? multiplyRational(pulse.quarterNotes, rationalFromNumber(extent))
      : cyclic
        ? realized.span.quarterNotes
        : realized.end.quarterNotes);
  if (compareRational(cycleQuarters, rational(0)) <= 0) {
    throw new Error('This rhythm has no length to play.');
  }
  const events = realized.events
    .map((event): MusicalPerformanceEvent => {
      let at = event.at.quarterNotes;
      // A cyclic rhythm that starts late wraps its tail to the start of the cycle.
      while (cyclic && compareRational(at, cycleQuarters) >= 0) {
        at = subtractRational(at, cycleQuarters);
      }
      return { ...event, at: { quarterNotes: at }, busId: 'preview' };
    })
    .sort((x, y) => compareRational(x.at.quarterNotes, y.at.quarterNotes));
  const shown = playable(source, events, cycleQuarters);
  const cycleLength = { quarterNotes: shown.cycle };
  return {
    plan: musicalPlanOf(block, shown.events, cycleLength, realized.warnings),
    cycleLength,
    label: auditionLabel(block),
  };
}

/**
 * Rhythm: inter-onset durations (`list | duration`, rests negative, ties on items) or the
 * `rhythmPattern` domain. A frame (cyclic or linear, extent, grouping) is allowed, a meter is not
 * required. Heard through the existing rhythm realization (A5) in the context's pulse and rhythm voice, ONE cycle: the loop is the control's job,
 * from `cycleLength` and `settings.loop`.
 */
export function registerRhythmType() {
  return registerDataBlockType({
    id: RHYTHM_TYPE_ID,
    label: 'Rhythm',
    container: 'sequence',
    family: 'time',
    channels: ['onset'],
    payload: 'packet',
    accepts: (packet) =>
      (packet.kind === 'list' && packet.domain === 'duration') || packet.domain === 'rhythmPattern',
    createBlank: (request) =>
      packetBlock(RHYTHM_TYPE_ID, request, emptyPacket('list', 'duration', { role: 'interOnset' })),
    preview: 'rhythm-bars',
    editorId: 'rhythm-roll',
    propertiesId: 'rhythm-properties',
    operators: rhythmOperators,
    auditionControls: ['loop'],
    audition: { refuse: refuseWhenEmpty, build: buildRhythm },
  });
}
