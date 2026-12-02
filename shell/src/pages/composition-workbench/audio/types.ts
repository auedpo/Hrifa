import type { InstrumentId } from '../../../lib/audio/instrumentIds';
import type {
  NoteExpressionChannels,
  PerformanceEventBase as LibPerformanceEventBase,
  PerformancePlanBase as LibPerformancePlanBase,
  PlaybackClock,
  PlaybackSession,
  SecondsPerformanceEvent as LibSecondsPerformanceEvent,
  SecondsPerformancePlan as LibSecondsPerformancePlan,
} from '../../../lib/audio/playbackTypes';
import type { Pitch } from '../../../lib/pitch-output/pitch';
import type { Provenance } from '../model';
import type { MusicalDuration, MusicalPosition, MusicalTimeline } from '../musicalTime';
import type { SoundSet } from '../sounds';
import type { TransportSettings } from '../transport';
import type { InsertFxSlot, SynthPatch } from './audioSchema';

export type {
  InstrumentId,
  SoundfontVoiceId,
  StaticInstrumentId,
} from '../../../lib/audio/instrumentIds';
export type {
  NoteExpressionChannels,
  PlaybackClock,
  PlaybackSession,
} from '../../../lib/audio/playbackTypes';

export const PREVIEW_BUS_ID = 'preview';
/** The bus id the master's Insert FX parameters are addressed by (`setChannelParam`). */
export const MASTER_BUS_ID = 'master';

export interface ChannelConfig {
  instrumentId: InstrumentId;
  synthPatch?: SynthPatch;
  groupId: string | null;
  gain: number;
  pan: number;
  muted: boolean;
  solo: boolean;
}

export interface GroupBusConfig {
  parentGroupId: string | null;
  gain: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  isReturn?: boolean;
}

export type ChannelParamPath =
  | 'gain'
  | 'pan'
  | 'mute'
  | 'solo'
  | `send:${string}`
  | `send-pre:${string}`
  | `insert:${string}:${string}`;

export interface LiveNoteOptions {
  instrumentId?: InstrumentId;
  time?: number;
}

export interface TriggerEvent {
  noteId?: string;
  pitch: Pitch;
  durationSeconds: number;
  velocity: number;
  instrumentId?: InstrumentId;
  expression?: NoteExpressionChannels;
}

type PerformanceEventBase = LibPerformanceEventBase<Provenance>;
type PerformancePlanBase = LibPerformancePlanBase;

export type SecondsPerformanceEvent = LibSecondsPerformanceEvent<Provenance>;

export interface MusicalPerformanceEvent extends PerformanceEventBase {
  at: MusicalPosition;
  duration: MusicalDuration;
}

export type SecondsPerformancePlan = LibSecondsPerformancePlan<Provenance>;

export interface MusicalPerformancePlan extends PerformancePlanBase {
  timebase: { kind: 'musical'; timeline: MusicalTimeline };
  duration: MusicalDuration;
  events: MusicalPerformanceEvent[];
}

export type PerformanceEvent = SecondsPerformanceEvent | MusicalPerformanceEvent;
export type PerformancePlan = SecondsPerformancePlan | MusicalPerformancePlan;

export interface PlaybackRequest {
  plan: PerformancePlan;
  busGains?: Record<string, number>;
  followTransport?: boolean;
  loop?: boolean;
  onComplete?(): void;
}

export interface AudioEngine {
  ensureReady(): Promise<void>;
  getAudioTime(): number | undefined;
  configureChannel(busId: string, config: Partial<ChannelConfig>): void;
  removeChannel(busId: string): void;
  configureGroupBus(groupId: string, config: Partial<GroupBusConfig>): void;
  removeGroupBus(groupId: string): void;
  setMasterGainDb(gainDb: number | null, rampSeconds?: number): void;
  setMasterMute(muted: boolean, rampSeconds?: number): void;
  setSoloInFront?(enabled: boolean, dimDb?: number, rampSeconds?: number): void;
  setMasterInserts?(inserts: InsertFxSlot[]): void;
  setChannelInserts(busId: string, inserts: InsertFxSlot[]): void;
  setGroupInserts(groupId: string, inserts: InsertFxSlot[]): void;
  setReverbPreset(preset: 'dry' | 'room' | 'hall', mix?: number): void;
  getChannelMeterDb(busId: string): number;
  getMasterMeterDb(): number;
  getChannelMeterStereoDb?(busId: string): [number, number];
  getMasterMeterStereoDb?(): [number, number];
  noteOn(
    busId: string,
    voiceKey: string,
    pitch: Pitch,
    velocity: number,
    options?: LiveNoteOptions
  ): Promise<void>;
  noteOff(busId: string, voiceKey: string, time?: number): void;
  glideVoice(busId: string, voiceKey: string, pitch: Pitch, glideMs: number): void;
  triggerAt(busId: string, event: TriggerEvent, audioTime: number): void;
  cancelNote?(busId: string, noteId: string): void;
  setChannelParam(
    busId: string,
    paramPath: ChannelParamPath,
    value: number | boolean,
    rampSeconds?: number,
    atAudioTime?: number
  ): void;
  releaseChannel(busId: string): void;
  releaseAllChannels(): void;
  play(request: PlaybackRequest): Promise<PlaybackSession>;
  stopSource(sourceId: string): void;
  stopAll(): void;
  /** True while any preview is sounding. */
  readonly playing: boolean;
  /** Called whenever a preview starts or ends; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /**
   * Where a source's sounding preview is, for drawing a playhead: `startedAtMs` is the
   * performance.now() time the plan's own material begins (after any count-in).
   */
  clock(sourceId: string): PlaybackClock | undefined;
  /** The global transport; metronome changes apply live to sounding previews. */
  setTransport(settings: TransportSettings, metronomeSounds?: SoundSet): void;
  dispose(): void;
}
