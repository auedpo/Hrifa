import { rationalToNumber, type TempoChange } from '../musicalTime';
import { collectAutomationRamps, type AutomationLane } from './curveAutomation';
import type { TransportStore } from './transportStore';
import type { ChannelParamPath, MusicalPerformancePlan, TriggerEvent } from './types';

export const DEFAULT_SCHEDULER_TICK_MS = 25;
export const DEFAULT_LOOKAHEAD_SECONDS = 0.15;
const START_LEAD_SECONDS = 0.02;
const SEEK_LEAD_SECONDS = 0.01;
const DEFAULT_BPM = 120;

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

export interface RollingSchedulerDeps {
  store: TransportStore;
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
  onComplete?: () => void;
  tickMs?: number;
  lookaheadSeconds?: number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
}

function sortedTempoMap(tempoMap: readonly TempoChange[]): TempoChange[] {
  if (tempoMap.length === 0) {
    return [{ at: { quarterNotes: { numerator: 0, denominator: 1 } }, bpm: DEFAULT_BPM }];
  }
  return [...tempoMap].sort(
    (left, right) =>
      rationalToNumber(left.at.quarterNotes) - rationalToNumber(right.at.quarterNotes)
  );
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
  private nextWindowStartQ = 0;
  private nextWindowAudioTime = 0;
  private finishAtAudioTime: number | undefined;
  private chunks: ScheduledChunk[] = [];
  private activeNotes = new Map<string, ActiveNote>();
  private generation = 0;

  constructor(private readonly deps: RollingSchedulerDeps) {}

  get running(): boolean {
    return this.timer !== undefined;
  }

  start(): void {
    const plan = this.deps.getPlan();
    if (!plan) {
      return;
    }
    this.stopInternal(false);
    this.generation += 1;
    const audioNow = this.deps.getAudioTime() ?? 0;
    const snapshot = this.deps.store.getSnapshot();
    const startQ = this.clampStartQuarters(snapshot.playheadQuarters, plan);
    this.nextWindowStartQ = startQ;
    this.nextWindowAudioTime = audioNow + START_LEAD_SECONDS;
    this.finishAtAudioTime = undefined;
    this.chunks = [];
    this.activeNotes.clear();
    this.deps.store.setPlayheadQuarters(startQ);
    this.deps.store.setPlaying(true);

    const scheduleFn =
      this.deps.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms));
    const tickMs = this.deps.tickMs ?? DEFAULT_SCHEDULER_TICK_MS;
    this.tick();
    this.timer = scheduleFn(() => this.tick(), tickMs);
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

    // Schedule chunks up to the lookahead horizon.
    let guard = 0;
    while (this.nextWindowAudioTime < horizon && guard < 32) {
      guard += 1;
      const loop = this.deps.store.getSnapshot().loop;
      if (loop.enabled) {
        this.finishAtAudioTime = undefined;
        if (this.nextWindowStartQ >= loop.endQuarters) {
          this.nextWindowStartQ = loop.startQuarters;
        }
        const startSec = quartersToSeconds(this.nextWindowStartQ, tempoMap);
        const dtSec = horizon - this.nextWindowAudioTime;
        const candidateEndQ = secondsToQuarters(startSec + dtSec, tempoMap);
        const chunkEndQ = Math.min(candidateEndQ, loop.endQuarters);
        if (chunkEndQ <= this.nextWindowStartQ) {
          this.nextWindowStartQ = loop.startQuarters;
          continue;
        }
        const chunkSec = quartersToSeconds(chunkEndQ, tempoMap) - startSec;
        const chunkAudioEnd = this.nextWindowAudioTime + chunkSec;
        this.scheduleRange(
          plan,
          this.nextWindowStartQ,
          chunkEndQ,
          this.nextWindowAudioTime,
          startSec
        );
        this.chunks.push({
          audioStart: this.nextWindowAudioTime,
          audioEnd: chunkAudioEnd,
          qStart: this.nextWindowStartQ,
          qEnd: chunkEndQ,
        });
        this.nextWindowAudioTime = chunkAudioEnd;
        this.nextWindowStartQ = chunkEndQ >= loop.endQuarters ? loop.startQuarters : chunkEndQ;
      } else {
        const planDurationQ = rationalToNumber(plan.duration.quarterNotes);
        if (this.nextWindowStartQ >= planDurationQ) {
          this.finishAtAudioTime ??= this.nextWindowAudioTime;
          break;
        }
        const startSec = quartersToSeconds(this.nextWindowStartQ, tempoMap);
        const dtSec = horizon - this.nextWindowAudioTime;
        const candidateEndQ = secondsToQuarters(startSec + dtSec, tempoMap);
        const chunkEndQ = Math.min(candidateEndQ, planDurationQ);
        if (chunkEndQ <= this.nextWindowStartQ) {
          this.finishAtAudioTime ??= this.nextWindowAudioTime;
          break;
        }
        const chunkSec = quartersToSeconds(chunkEndQ, tempoMap) - startSec;
        const chunkAudioEnd = this.nextWindowAudioTime + chunkSec;
        this.scheduleRange(
          plan,
          this.nextWindowStartQ,
          chunkEndQ,
          this.nextWindowAudioTime,
          startSec
        );
        this.chunks.push({
          audioStart: this.nextWindowAudioTime,
          audioEnd: chunkAudioEnd,
          qStart: this.nextWindowStartQ,
          qEnd: chunkEndQ,
        });
        this.nextWindowAudioTime = chunkAudioEnd;
        this.nextWindowStartQ = chunkEndQ;
        if (chunkEndQ >= planDurationQ) {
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
      this.deps.store.setPlayheadQuarters(planDurationQ);
      this.stopInternal(true);
      this.deps.onComplete?.();
    }
  }

  dispose(): void {
    this.stopInternal(true);
  }

  private clampStartQuarters(playheadQ: number, plan: MusicalPerformancePlan): number {
    const loop = this.deps.store.getSnapshot().loop;
    if (loop.enabled && playheadQ >= loop.endQuarters) {
      return loop.startQuarters;
    }
    const durationQ = rationalToNumber(plan.duration.quarterNotes);
    if (!loop.enabled && playheadQ >= durationQ) {
      return 0;
    }
    return Math.max(0, playheadQ);
  }

  private scheduleRange(
    plan: MusicalPerformancePlan,
    windowStartQ: number,
    windowEndQ: number,
    windowAudioStart: number,
    windowStartSec: number
  ): void {
    const tempoMap = plan.timebase.timeline.tempoMap;
    for (const event of plan.events) {
      const eventStartQ = rationalToNumber(event.at.quarterNotes);
      if (eventStartQ < windowStartQ || eventStartQ >= windowEndQ) {
        continue;
      }
      const eventEndQ = eventStartQ + rationalToNumber(event.duration.quarterNotes);
      const eventStartSec = quartersToSeconds(eventStartQ, tempoMap);
      const eventEndSec = quartersToSeconds(eventEndQ, tempoMap);
      const durationSeconds = Math.max(0.005, eventEndSec - eventStartSec);
      const triggerTime = windowAudioStart + (eventStartSec - windowStartSec);
      this.deps.triggerAt(
        event.busId,
        {
          pitch: event.pitch,
          durationSeconds,
          velocity: event.velocity,
          instrumentId: event.instrumentId,
          ...(event.expression ? { expression: event.expression } : {}),
        },
        triggerTime
      );
      this.activeNotes.set(`${this.generation}:${event.id}:${triggerTime.toFixed(6)}`, {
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
    const liveIds = new Set(plan.events.map((event) => event.id));
    const busesToRelease = new Set<string>();
    for (const [key, note] of this.activeNotes.entries()) {
      if (note.endAudioTime <= audioNow) {
        this.activeNotes.delete(key);
        continue;
      }
      if (!liveIds.has(note.eventId)) {
        this.activeNotes.delete(key);
        busesToRelease.add(note.busId);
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
      this.deps.store.setPlayheadQuarters(finished.qEnd);
    }
    const active = this.chunks[0];
    if (!active || audioNow < active.audioStart) {
      return;
    }
    const baseSec = quartersToSeconds(active.qStart, tempoMap);
    const currentQ = secondsToQuarters(baseSec + (audioNow - active.audioStart), tempoMap);
    const clamped = Math.max(active.qStart, Math.min(active.qEnd, currentQ));
    this.deps.store.setPlayheadQuarters(clamped);
  }

  private stopInternal(releaseAudio: boolean): void {
    if (this.timer !== undefined) {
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
    this.deps.store.setPlaying(false);
  }
}
