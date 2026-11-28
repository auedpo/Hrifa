import type { Pitch } from '../pitch-output/pitch';
import type { InstrumentId } from './instrumentIds';

export interface NoteExpressionChannels {
  pan?: number;
  detuneCents?: number;
  cutoffHz?: number;
}

export interface PerformanceEventBase<TProvenance = unknown> {
  id: string;
  /** Canonical pitch relative to 0 = C4 (W-87, W-88); midicents are derived only at UI/legacy edges. */
  pitch: Pitch;
  velocity: number;
  instrumentId: InstrumentId;
  busId: string;
  provenance: TProvenance[];
  expression?: NoteExpressionChannels;
}

export interface PerformancePlanBase {
  id: string;
  sourceId: string;
  warnings: string[];
}

export interface SecondsPerformanceEvent<
  TProvenance = never,
> extends PerformanceEventBase<TProvenance> {
  atSeconds: number;
  durationSeconds: number;
}

export interface SecondsPerformancePlan<TProvenance = never> extends PerformancePlanBase {
  timebase: { kind: 'seconds' };
  durationSeconds: number;
  events: SecondsPerformanceEvent<TProvenance>[];
}

export interface SecondsPlaybackRequest<TProvenance = never> {
  plan: SecondsPerformancePlan<TProvenance>;
  busGains?: Record<string, number>;
  loop?: boolean;
  onComplete?(): void;
}

export interface PlaybackSession {
  readonly id: string;
  readonly sourceId: string;
  readonly active: boolean;
  setBusGain(busId: string, gain: number): void;
  stop(): void;
}

export interface PlaybackClock {
  startedAtMs: number;
  /** Length of one pass in seconds when the session loops; a playhead wraps at this. */
  loopSeconds?: number;
}

/** Narrow page-agnostic playback contract for pages that play seconds-based plans. */
export interface SecondsPlaybackEngine {
  play(request: SecondsPlaybackRequest): Promise<PlaybackSession>;
  stopSource(sourceId: string): void;
  stopAll(): void;
  clock(sourceId: string): PlaybackClock | undefined;
  dispose(): void;
}
