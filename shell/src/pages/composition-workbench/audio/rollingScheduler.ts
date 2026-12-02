import { createWorkerTicker, type TickerHandle } from '../../../lib/audio';
import { pitchFromMidicents } from '../../../lib/pitch-output/pitch';
import { rationalToNumber, type TempoChange } from '../musicalTime';
import type { SoundSet } from '../sounds';
import { COUNT_IN_BUS, METER_BUS, meterClick } from '../transport';
import { collectAutomationRamps, type AutomationLane } from './curveAutomation';
import { meterBarQuarters, meterGridBeats, type MeterBeat } from './meterClicks';
import type { TransportStore } from './transportStore';
import type {
  ChannelParamPath,
  MusicalPerformanceEvent,
  MusicalPerformancePlan,
  TriggerEvent,
} from './types';

export const DEFAULT_SCHEDULER_TICK_MS = 25;
export const DEFAULT_LOOKAHEAD_SECONDS = 0.15;
const START_LEAD_SECONDS = 0.02;
const SEEK_LEAD_SECONDS = 0.01;
const PAST_EVENT_TOLERANCE_SECONDS = 0.02;
const STALL_FAST_FORWARD_SECONDS = 1.0;
const HORIZON_EPSILON_SECONDS = 1e-6;
const POSITION_EPSILON_QUARTERS = 1e-9;
const DEFAULT_BPM = 120;

interface IndexedEvent {
  startQ: number;
  event: MusicalPerformanceEvent;
}

interface PlanIndex {
  sortedEvents: readonly IndexedEvent[];
  eventIds: ReadonlySet<string>;
}

const DEFAULT_TEMPO_MAP: TempoChange[] = [
  { at: { quarterNotes: { numerator: 0, denominator: 1 } }, bpm: DEFAULT_BPM },
];
const sortedTempoMapCache = new WeakMap<readonly TempoChange[], TempoChange[]>();
const planIndexCache = new WeakMap<MusicalPerformancePlan, PlanIndex>();

function getPlanIndex(plan: MusicalPerformancePlan): PlanIndex {
  let cached = planIndexCache.get(plan);
  if (!cached) {
    const sortedEvents = plan.events
      .map((event) => ({
        startQ: rationalToNumber(event.at.quarterNotes),
        event,
      }))
      .sort((a, b) => a.startQ - b.startQ);
    const eventIds = new Set(plan.events.map((event) => event.id));
    cached = { sortedEvents, eventIds };
    planIndexCache.set(plan, cached);
  }
  return cached;
}

function lowerBoundEvents(sortedEvents: readonly IndexedEvent[], targetQ: number): number {
  let lo = 0;
  let hi = sortedEvents.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedEvents[mid].startQ < targetQ) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

interface ScheduledChunk {
  audioStart: number;
  audioEnd: number;
  qStart: number;
  qEnd: number;
}

interface ActiveNote {
  eventId: string;
  busId: string;
  endAudioTime: number;
}

/** The click settings, read fresh at every scheduled window so a change lands on the next beat. */
export interface SchedulerClicks {
  meter: string;
  metronome: boolean;
  countIn: boolean;
  gain: number;
  sounds: SoundSet;
}

/** Seconds per quarter note at `quarters` (the tempo in force there). */
function secondsPerQuarterAt(quarters: number, tempoMap: readonly TempoChange[]): number {
  const delta = 1e-3;
  const from = Math.max(0, quarters);
  return (quartersToSeconds(from + delta, tempoMap) - quartersToSeconds(from, tempoMap)) / delta;
}

export interface RollingSchedulerDeps {
  store: TransportStore;
  /** Metronome and count-in settings; null or absent: no clicks. Read on every scheduled window. */
  getClicks?: () => SchedulerClicks | null;
  getPlan: () => MusicalPerformancePlan | null;
  getAutomations?: () => readonly AutomationLane[];
  getAudioTime: () => number | undefined;
  triggerAt: (busId: string, event: TriggerEvent, audioTime: number) => void;
  setChannelParam?: (
    busId: string,
    paramPath: ChannelParamPath,
    value: number | boolean,
    rampSeconds?: number,
    atAudioTime?: number
  ) => void;
  releaseAllChannels: () => void;
  releaseChannel?: (busId: string) => void;
  cancelNote?: (busId: string, noteId: string) => void;
  onUnderrun?: (count: number) => void;
  onComplete?: () => void;
  /**
   * True: the plan's length never ends playback; the playhead runs until stopped (Space always plays, even on an
   * empty timeline: human 2026-12-01, "DAW law is that spacebar start arranger playback").
   */
  openEnded?: boolean;
  tickMs?: number;
  lookaheadSeconds?: number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
}

function sortedTempoMap(tempoMap: readonly TempoChange[]): TempoChange[] {
  if (tempoMap.length === 0) {
    return DEFAULT_TEMPO_MAP;
  }
  let cached = sortedTempoMapCache.get(tempoMap);
  if (!cached) {
    cached = [...tempoMap].sort(
      (left, right) =>
        rationalToNumber(left.at.quarterNotes) - rationalToNumber(right.at.quarterNotes)
    );
    sortedTempoMapCache.set(tempoMap, cached);
  }
  return cached;
}

/** Converts a musical position in quarter notes to elapsed seconds under `tempoMap`. */
export function quartersToSeconds(quarters: number, tempoMap: readonly TempoChange[]): number {
  if (quarters <= 0) {
    return 0;
  }
  const map = sortedTempoMap(tempoMap);
  let seconds = 0;
  for (let i = 0; i < map.length; i += 1) {
    const startQ = Math.max(0, rationalToNumber(map[i].at.quarterNotes));
    const nextQ =
      i + 1 < map.length ? rationalToNumber(map[i + 1].at.quarterNotes) : Number.POSITIVE_INFINITY;
    if (quarters <= startQ) {
      break;
    }
    const segmentEndQ = Math.min(quarters, nextQ);
    if (segmentEndQ > startQ) {
      const bpm = map[i].bpm > 0 ? map[i].bpm : DEFAULT_BPM;
      seconds += (segmentEndQ - startQ) * (60 / bpm);
    }
    if (quarters <= nextQ) {
      break;
    }
  }
  return seconds;
}

/** Converts elapsed seconds back to quarter notes under `tempoMap`. */
export function secondsToQuarters(seconds: number, tempoMap: readonly TempoChange[]): number {
  if (seconds <= 0) {
    return 0;
  }
  const map = sortedTempoMap(tempoMap);
  let remaining = seconds;
  let quarters = 0;
  for (let i = 0; i < map.length; i += 1) {
    const startQ = Math.max(0, rationalToNumber(map[i].at.quarterNotes));
    const nextQ =
      i + 1 < map.length ? rationalToNumber(map[i + 1].at.quarterNotes) : Number.POSITIVE_INFINITY;
    const bpm = map[i].bpm > 0 ? map[i].bpm : DEFAULT_BPM;
    const secPerQuarter = 60 / bpm;
    if (!Number.isFinite(nextQ)) {
      return startQ + remaining / secPerQuarter;
    }
    const segQuarters = Math.max(0, nextQ - startQ);
    const segSeconds = segQuarters * secPerQuarter;
    if (remaining <= segSeconds) {
      return startQ + remaining / secPerQuarter;
    }
    remaining -= segSeconds;
    quarters = nextQ;
  }
  return quarters;
}

/**
 * Rolling lookahead scheduler (M2a):
 * Queries the live `getPlan()` every ~25 ms over a ~150 ms audio-clock lookahead window,
 * supporting seamless seeking, loop-region wrapping, and mid-playback edits/mutes.
 */
export class RollingScheduler {
  private timer: unknown = undefined;
  private ticker: TickerHandle | undefined = undefined;
  private nextWindowStartQ = 0;
  private nextWindowAudioTime = 0;
  private finishAtAudioTime: number | undefined;
  private chunks: ScheduledChunk[] = [];
  private activeNotes = new Map<string, ActiveNote>();
  private generation = 0;
  private _underrunCount = 0;

  constructor(private readonly deps: RollingSchedulerDeps) {}

  get running(): boolean {
    return this.timer !== undefined;
  }

  get underrunCount(): number {
    return this._underrunCount;
  }

  start(): void {
    const plan = this.deps.getPlan();
    if (!plan) {
      return;
    }
    this.stopInternal(false);
    this.generation += 1;
    this._underrunCount = 0;
    const audioNow = this.deps.getAudioTime() ?? 0;
    const snapshot = this.deps.store.getSnapshot();
    const startQ = this.clampStartQuarters(snapshot.playheadQuarters, plan);
    this.nextWindowStartQ = startQ;
    this.nextWindowAudioTime = audioNow + START_LEAD_SECONDS;
    this.finishAtAudioTime = undefined;
    this.chunks = [];
    this.activeNotes.clear();
    this.scheduleCountIn(plan, startQ, audioNow);
    this.deps.store.setPlayheadAnchor(null);
    this.deps.store.setPlayheadQuartersSilent(startQ);
    this.deps.store.setPlaying(true);

    const tickMs = this.deps.tickMs ?? DEFAULT_SCHEDULER_TICK_MS;
    this.tick();
    if (this.deps.setInterval) {
      this.timer = this.deps.setInterval(() => this.tick(), tickMs);
    } else {
      this.ticker = createWorkerTicker(tickMs, () => this.tick());
      this.timer = this.ticker;
    }
  }

  stop(): void {
    this.stopInternal(true);
  }

  seek(quarters: number): void {
    const clamped = Math.max(0, Number.isFinite(quarters) ? quarters : 0);
    this.deps.store.setPlayheadQuarters(clamped);
    if (!this.running) {
      return;
    }
    this.deps.releaseAllChannels();
    this.activeNotes.clear();
    this.chunks = [];
    this.finishAtAudioTime = undefined;
    const audioNow = this.deps.getAudioTime() ?? 0;
    this.nextWindowStartQ = clamped;
    this.nextWindowAudioTime = audioNow + SEEK_LEAD_SECONDS;
    this.tick();
  }

  tick(): void {
    if (!this.deps.store.getSnapshot().playing) {
      return;
    }
    const plan = this.deps.getPlan();
    if (!plan) {
      this.stopInternal(true);
      return;
    }
    const audioNow = this.deps.getAudioTime();
    if (audioNow === undefined) {
      return;
    }

    // Release channels whose currently ringing events disappeared from the live plan (deleted or muted).
    this.reconcileActiveNotes(audioNow, plan);

    const snapshot = this.deps.store.getSnapshot();
    const tempoMap = plan.timebase.timeline.tempoMap;
    const lookahead = this.deps.lookaheadSeconds ?? DEFAULT_LOOKAHEAD_SECONDS;
    const horizon = audioNow + lookahead;

    // Recover from a main-thread stall or cold-start AudioContext clock jump (> 1 s) by
    // resyncing the audio clock to `audioNow` WITHOUT teleporting `nextWindowStartQ` past the
    // end of the plan (which previously jumped the playhead to the end and stopped on first play).
    if (audioNow - this.nextWindowAudioTime > STALL_FAST_FORWARD_SECONDS) {
      this.nextWindowAudioTime = audioNow + SEEK_LEAD_SECONDS;
      this.chunks = [];
      this.finishAtAudioTime = undefined;
      this._underrunCount += 1;
      this.deps.onUnderrun?.(this._underrunCount);
    }

    // Schedule chunks up to the lookahead horizon. Use an epsilon on the horizon check so
    // non-power-of-two BPM round-trips (e.g. 92 BPM) never run a sub-ULP phantom iteration.
    let guard = 0;
    while (this.nextWindowAudioTime < horizon - HORIZON_EPSILON_SECONDS && guard < 32) {
      guard += 1;
      const loop = this.deps.store.getSnapshot().loop;
      if (loop.enabled) {
        this.finishAtAudioTime = undefined;
        if (this.nextWindowStartQ >= loop.endQuarters - POSITION_EPSILON_QUARTERS) {
          this.nextWindowStartQ = loop.startQuarters;
        }
        const startSec = quartersToSeconds(this.nextWindowStartQ, tempoMap);
        const dtSec = horizon - this.nextWindowAudioTime;
        const candidateEndQ = secondsToQuarters(startSec + dtSec, tempoMap);
        const chunkEndQ = Math.min(candidateEndQ, loop.endQuarters);
        if (chunkEndQ <= this.nextWindowStartQ) {
          if (this.nextWindowStartQ >= loop.endQuarters - POSITION_EPSILON_QUARTERS) {
            this.nextWindowStartQ = loop.startQuarters;
            continue;
          }
          break;
        }
        const chunkSec = quartersToSeconds(chunkEndQ, tempoMap) - startSec;
        const chunkAudioEnd = this.nextWindowAudioTime + chunkSec;
        this.scheduleRange(
          plan,
          this.nextWindowStartQ,
          chunkEndQ,
          this.nextWindowAudioTime,
          startSec,
          audioNow
        );
        this.chunks.push({
          audioStart: this.nextWindowAudioTime,
          audioEnd: chunkAudioEnd,
          qStart: this.nextWindowStartQ,
          qEnd: chunkEndQ,
        });
        this.nextWindowAudioTime = chunkAudioEnd;
        this.nextWindowStartQ =
          chunkEndQ >= loop.endQuarters - POSITION_EPSILON_QUARTERS
            ? loop.startQuarters
            : chunkEndQ;
      } else {
        const planDurationQ = this.endQuarters(plan);
        if (this.nextWindowStartQ >= planDurationQ - POSITION_EPSILON_QUARTERS) {
          this.finishAtAudioTime ??= this.nextWindowAudioTime;
          break;
        }
        const startSec = quartersToSeconds(this.nextWindowStartQ, tempoMap);
        const dtSec = horizon - this.nextWindowAudioTime;
        const candidateEndQ = secondsToQuarters(startSec + dtSec, tempoMap);
        const chunkEndQ = Math.min(candidateEndQ, planDurationQ);
        if (chunkEndQ <= this.nextWindowStartQ) {
          // Only mark finished if genuinely at the end of the plan — never on a tiny float dtSec.
          if (this.nextWindowStartQ >= planDurationQ - POSITION_EPSILON_QUARTERS) {
            this.finishAtAudioTime ??= this.nextWindowAudioTime;
          }
          break;
        }
        const chunkSec = quartersToSeconds(chunkEndQ, tempoMap) - startSec;
        const chunkAudioEnd = this.nextWindowAudioTime + chunkSec;
        this.scheduleRange(
          plan,
          this.nextWindowStartQ,
          chunkEndQ,
          this.nextWindowAudioTime,
          startSec,
          audioNow
        );
        this.chunks.push({
          audioStart: this.nextWindowAudioTime,
          audioEnd: chunkAudioEnd,
          qStart: this.nextWindowStartQ,
          qEnd: chunkEndQ,
        });
        this.nextWindowAudioTime = chunkAudioEnd;
        this.nextWindowStartQ = chunkEndQ;
        if (chunkEndQ >= planDurationQ - POSITION_EPSILON_QUARTERS) {
          this.finishAtAudioTime = chunkAudioEnd;
          break;
        }
      }
    }

    // Update visible playhead to reflect what is sounding right now at `audioNow`.
    this.updatePlayhead(audioNow, tempoMap);

    if (
      !snapshot.loop.enabled &&
      this.finishAtAudioTime !== undefined &&
      audioNow >= this.finishAtAudioTime
    ) {
      const planDurationQ = rationalToNumber(plan.duration.quarterNotes);
      this.deps.store.setPlayheadAnchor(null);
      this.deps.store.setPlayheadQuartersSilent(planDurationQ);
      this.stopInternal(true);
      this.deps.onComplete?.();
    }
  }

  dispose(): void {
    this.stopInternal(true);
  }

  /** Where playback ends: the plan's length, or never when open-ended. */
  private endQuarters(plan: MusicalPerformancePlan): number {
    return this.deps.openEnded
      ? Number.POSITIVE_INFINITY
      : rationalToNumber(plan.duration.quarterNotes);
  }

  private clampStartQuarters(playheadQ: number, plan: MusicalPerformancePlan): number {
    const loop = this.deps.store.getSnapshot().loop;
    if (loop.enabled && playheadQ >= loop.endQuarters) {
      return loop.startQuarters;
    }
    const durationQ = this.endQuarters(plan);
    if (!loop.enabled && playheadQ >= durationQ) {
      return 0;
    }
    return Math.max(0, playheadQ);
  }

  /** Triggers one click. Click notes stay out of `activeNotes`: reconcile cancels notes not in the plan. */
  private triggerClick(
    busId: string,
    clicks: SchedulerClicks,
    beat: MeterBeat,
    audioTime: number
  ): void {
    const sound = meterClick(clicks.sounds, beat.accented);
    this.deps.triggerAt(
      busId,
      {
        noteId: `click:${this.generation}:${busId}:${beat.quarters}:${audioTime.toFixed(6)}`,
        pitch: pitchFromMidicents(sound.pitchMidicents),
        durationSeconds: sound.durationSeconds,
        velocity: clicks.gain,
        instrumentId: sound.instrumentId,
      },
      audioTime
    );
  }

  /**
   * Play only: with Count in on, one bar of clicks on the grid beats before `startQ`, then the first window
   * follows one bar later. A seek or a loop wrap never comes through here.
   */
  private scheduleCountIn(plan: MusicalPerformancePlan, startQ: number, audioNow: number): void {
    const clicks = this.deps.getClicks?.();
    if (!clicks || !clicks.countIn) {
      return;
    }
    const tempoMap = plan.timebase.timeline.tempoMap;
    const secPerQuarter = secondsPerQuarterAt(startQ, tempoMap);
    const barQ = meterBarQuarters(clicks.meter);
    const firstWindowAudio = audioNow + START_LEAD_SECONDS + barQ * secPerQuarter;
    for (const beat of meterGridBeats(clicks.meter, startQ - barQ, startQ)) {
      this.triggerClick(
        COUNT_IN_BUS,
        clicks,
        beat,
        firstWindowAudio - (startQ - beat.quarters) * secPerQuarter
      );
    }
    this.nextWindowAudioTime = firstWindowAudio;
  }

  private scheduleClicks(
    windowStartQ: number,
    windowEndQ: number,
    windowAudioStart: number,
    windowStartSec: number,
    audioNow: number,
    tempoMap: readonly TempoChange[]
  ): void {
    const clicks = this.deps.getClicks?.();
    if (!clicks || !clicks.metronome) {
      return;
    }
    for (const beat of meterGridBeats(clicks.meter, windowStartQ, windowEndQ)) {
      const time = windowAudioStart + (quartersToSeconds(beat.quarters, tempoMap) - windowStartSec);
      if (time >= audioNow - PAST_EVENT_TOLERANCE_SECONDS) {
        this.triggerClick(METER_BUS, clicks, beat, time);
      }
    }
  }

  private scheduleRange(
    plan: MusicalPerformancePlan,
    windowStartQ: number,
    windowEndQ: number,
    windowAudioStart: number,
    windowStartSec: number,
    audioNow: number
  ): void {
    const tempoMap = plan.timebase.timeline.tempoMap;
    this.scheduleClicks(
      windowStartQ,
      windowEndQ,
      windowAudioStart,
      windowStartSec,
      audioNow,
      tempoMap
    );
    const { sortedEvents } = getPlanIndex(plan);
    const startIdx = lowerBoundEvents(sortedEvents, windowStartQ);
    for (let i = startIdx; i < sortedEvents.length; i += 1) {
      const { startQ: eventStartQ, event } = sortedEvents[i];
      if (eventStartQ >= windowEndQ) {
        break;
      }
      const eventEndQ = eventStartQ + rationalToNumber(event.duration.quarterNotes);
      const eventStartSec = quartersToSeconds(eventStartQ, tempoMap);
      const eventEndSec = quartersToSeconds(eventEndQ, tempoMap);
      const durationSeconds = Math.max(0.005, eventEndSec - eventStartSec);
      const triggerTime = windowAudioStart + (eventStartSec - windowStartSec);
      if (triggerTime < audioNow - PAST_EVENT_TOLERANCE_SECONDS) {
        this._underrunCount += 1;
        this.deps.onUnderrun?.(this._underrunCount);
        continue;
      }
      const noteKey = `${this.generation}:${event.id}:${triggerTime.toFixed(6)}`;
      this.deps.triggerAt(
        event.busId,
        {
          noteId: noteKey,
          pitch: event.pitch,
          durationSeconds,
          velocity: event.velocity,
          instrumentId: event.instrumentId,
          ...(event.expression ? { expression: event.expression } : {}),
        },
        triggerTime
      );
      this.activeNotes.set(noteKey, {
        eventId: event.id,
        busId: event.busId,
        endAudioTime: triggerTime + durationSeconds,
      });
    }
    const lanes = this.deps.getAutomations?.();
    if (lanes && lanes.length > 0 && this.deps.setChannelParam) {
      const ramps = collectAutomationRamps(
        lanes,
        windowStartQ,
        windowEndQ,
        windowAudioStart,
        windowStartSec,
        tempoMap
      );
      for (const ramp of ramps) {
        this.deps.setChannelParam(
          ramp.busId,
          ramp.paramPath,
          ramp.value,
          ramp.rampSeconds,
          ramp.atAudioTime
        );
      }
    }
  }

  private reconcileActiveNotes(audioNow: number, plan: MusicalPerformancePlan): void {
    const liveIds = getPlanIndex(plan).eventIds;
    const busesToRelease = new Set<string>();
    for (const [key, note] of this.activeNotes.entries()) {
      if (note.endAudioTime <= audioNow) {
        this.activeNotes.delete(key);
        continue;
      }
      if (!liveIds.has(note.eventId)) {
        this.activeNotes.delete(key);
        if (this.deps.cancelNote) {
          this.deps.cancelNote(note.busId, key);
        } else {
          busesToRelease.add(note.busId);
        }
      }
    }
    if (busesToRelease.size > 0) {
      if (this.deps.releaseChannel) {
        busesToRelease.forEach((busId) => this.deps.releaseChannel!(busId));
      } else {
        this.deps.releaseAllChannels();
      }
    }
  }

  private updatePlayhead(audioNow: number, tempoMap: readonly TempoChange[]): void {
    while (this.chunks.length > 0 && this.chunks[0].audioEnd <= audioNow) {
      const finished = this.chunks.shift()!;
      this.deps.store.setPlayheadQuartersSilent(finished.qEnd);
    }
    const active = this.chunks[0];
    if (!active || audioNow < active.audioStart) {
      return;
    }
    const baseSec = quartersToSeconds(active.qStart, tempoMap);
    const currentQ = secondsToQuarters(baseSec + (audioNow - active.audioStart), tempoMap);
    const clamped = Math.max(active.qStart, Math.min(active.qEnd, currentQ));
    const chunkDurationQ = Math.max(1e-6, active.qEnd - active.qStart);
    const secPerQuarter = Math.max(1e-4, (active.audioEnd - active.audioStart) / chunkDurationQ);
    this.deps.store.setPlayheadAnchor({
      audioTime: audioNow,
      quarters: clamped,
      secPerQuarter,
      minQ: active.qStart,
      maxQ: active.qEnd,
      playing: true,
    });
    this.deps.store.setPlayheadQuartersSilent(clamped);
  }

  private stopInternal(releaseAudio: boolean): void {
    if (this.ticker) {
      this.ticker.stop();
      this.ticker = undefined;
      this.timer = undefined;
    } else if (this.timer !== undefined) {
      const clearFn =
        this.deps.clearInterval ??
        ((id: unknown) =>
          globalThis.clearInterval(id as ReturnType<typeof globalThis.setInterval>));
      clearFn(this.timer);
      this.timer = undefined;
    }
    if (releaseAudio) {
      this.deps.releaseAllChannels();
    }
    this.activeNotes.clear();
    this.chunks = [];
    this.finishAtAudioTime = undefined;
    this.deps.store.setPlayheadAnchor(null);
    this.deps.store.setPlaying(false);
  }
}
