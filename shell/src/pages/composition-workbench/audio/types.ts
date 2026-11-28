import type { Pitch } from '../../../lib/pitch-output/pitch';
import type { Provenance } from '../model';
import type { MusicalDuration, MusicalPosition, MusicalTimeline } from '../musicalTime';
import type { SoundSet } from '../sounds';
import type { TransportSettings } from '../transport';
import type { InsertFxSlot, SynthPatch } from './audioSchema';

export const PREVIEW_BUS_ID = 'preview';

export type StaticInstrumentId =
  | 'preview.sine'
  | 'preview.triangle'
  | 'preview.triangle-soft'
  | 'preview.sawtooth'
  | 'preview.square'
  | 'preview.click'
  | 'preview.click-accent'
  | 'sound.click'
  | 'sound.pluck'
  | 'sound.woodblock'
  | 'sound.drum'
  | 'sound.tone'
  | 'gm.piano'
  | 'gm.guitar'
  | 'gm.harp'
  | 'gm.marimba'
  | 'gm.vibraphone'
  | 'gm.organ'
  | 'gm.flute'
  | 'gm.clarinet'
  | 'gm.violin'
  | 'gm.cello';

/** A voice from a SoundFont file the user opened: `sf2:<file>|<bank>:<program>` (see soundfontLibrary.ts). */
export type SoundfontVoiceId = `sf2:${string}`;

export type InstrumentId = StaticInstrumentId | SoundfontVoiceId;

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
}

export type ChannelParamPath =
  | 'gain'
  | 'pan'
  | 'mute'
  | 'solo'
  | `send:${string}`
  | `insert:${string}:${string}`;

export interface NoteExpressionChannels {
  pan?: number;
  detuneCents?: number;
  cutoffHz?: number;
}

export interface LiveNoteOptions {
  instrumentId?: InstrumentId;
  time?: number;
}

export interface TriggerEvent {
  pitch: Pitch;
  durationSeconds: number;
  velocity: number;
  instrumentId?: InstrumentId;
  expression?: NoteExpressionChannels;
}

interface PerformanceEventBase {
  id: string;
  /** Canonical pitch relative to 0 = C4 (W-87, W-88); midicents are derived only at UI/legacy edges. */
  pitch: Pitch;
  velocity: number;
  instrumentId: InstrumentId;
  busId: string;
  provenance: Provenance[];
  expression?: NoteExpressionChannels;
}

export interface SecondsPerformanceEvent extends PerformanceEventBase {
  atSeconds: number;
  durationSeconds: number;
}

export interface MusicalPerformanceEvent extends PerformanceEventBase {
  at: MusicalPosition;
  duration: MusicalDuration;
}

interface PerformancePlanBase {
  id: string;
  sourceId: string;
  warnings: string[];
}

export interface SecondsPerformancePlan extends PerformancePlanBase {
  timebase: { kind: 'seconds' };
  durationSeconds: number;
  events: SecondsPerformanceEvent[];
}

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

export interface AudioEngine {
  ensureReady(): Promise<void>;
  getAudioTime(): number | undefined;
  configureChannel(busId: string, config: Partial<ChannelConfig>): void;
  removeChannel(busId: string): void;
  configureGroupBus(groupId: string, config: Partial<GroupBusConfig>): void;
  removeGroupBus(groupId: string): void;
  setMasterGainDb(gainDb: number | null, rampSeconds?: number): void;
  setMasterMute(muted: boolean, rampSeconds?: number): void;
  setChannelInserts(busId: string, inserts: InsertFxSlot[]): void;
  setGroupInserts(groupId: string, inserts: InsertFxSlot[]): void;
  setReverbPreset(preset: 'dry' | 'room' | 'hall', mix?: number): void;
  getChannelMeterDb(busId: string): number;
  getMasterMeterDb(): number;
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
