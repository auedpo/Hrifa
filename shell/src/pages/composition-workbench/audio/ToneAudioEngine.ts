import type { Gain, PolySynth } from 'tone';
import { pitchToMidicents, type Pitch } from '../../../lib/pitch-output/pitch';
import { volumePercentToGain } from '../audio';
import {
  addDuration,
  compareRational,
  musicalDurationToTicks,
  musicalPositionToSeconds,
  musicalPositionToTicks,
  rational,
  type Rational,
} from '../musicalTime';
import { defaultSoundSettings, type SoundSet } from '../sounds';
import {
  applyTransport,
  COUNT_IN_BUS,
  countInQuarterNotes,
  countInSeconds,
  defaultTransportSettings,
  METER_BUS,
  transportBusGain,
  type TransportSettings,
} from '../transport';
import { clampGain, PersistentAudioGraph } from './audioGraph';
import type { InsertFxSlot, SynthPatch } from './audioSchema';
import { eventFrequencyHz } from './eventFrequency';
import {
  instrumentDefinition,
  type SampledInstrumentDefinition,
  type SynthInstrumentDefinition,
} from './instrumentRegistry';
import { soundfontVoice } from './soundfontLibrary';
import type { SoundfontNote } from './soundfontSynth';
import {
  PREVIEW_BUS_ID,
  type AudioEngine,
  type ChannelConfig,
  type ChannelParamPath,
  type GroupBusConfig,
  type InstrumentId,
  type LiveNoteOptions,
  type MusicalPerformanceEvent,
  type MusicalPerformancePlan,
  type PerformanceEvent,
  type PerformancePlan,
  type PlaybackRequest,
  type PlaybackSession,
  type SecondsPerformanceEvent,
  type SecondsPerformancePlan,
  type TriggerEvent,
} from './types';

type ToneModule = typeof import('tone');
type SamplerModule = typeof import('smplr');
type SoundfontRenderer = typeof import('./soundfontSynth');

/** Longest release a sampled voice is allowed to ring (the sampled players clamp their releases to this). */
const SAMPLED_TAIL_SECONDS = 4.5;
/** When a session is stopped by hand, sampled voices fade over this long instead of being cut. */
const STOP_FADE_SECONDS = 0.08;

/** What the engine needs from any voice, whether synthesized or sampled. */
interface Voice {
  triggerAttackRelease(
    frequency: number,
    durationSeconds: number,
    time: number,
    velocity: number
  ): void;
  releaseAll(): void;
  dispose(): void;
  updatePatch?(patch: SynthPatch): void;
  /**
   * Sampled voices keep ringing after their last note ends. When a session finishes on its own, its buses
   * stay up this long so a note's release plays out instead of being cut at the plan's end.
   */
  tailSeconds?: number;
}

function sameSynthPatch(a: SynthPatch | undefined, b: SynthPatch | undefined): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.kind !== b.kind) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function wrapPolyVoice(poly: PolySynth, onUpdatePatch?: (next: SynthPatch) => void): Voice {
  try {
    (poly as unknown as { maxPolyphony?: number }).maxPolyphony = 12;
  } catch {
    // Ignore read-only maxPolyphony on minimal test fakes.
  }
  return {
    triggerAttackRelease: (frequency, durationSeconds, time, velocity) =>
      poly.triggerAttackRelease(frequency, durationSeconds, time, velocity),
    releaseAll: () => poly.releaseAll(),
    dispose: () => poly.dispose(),
    ...(onUpdatePatch ? { updatePatch: onUpdatePatch } : {}),
  };
}

interface MonoSynthLike {
  triggerAttack(frequency: number, time?: number, velocity?: number): unknown;
  triggerRelease(time?: number): unknown;
  frequency?: { rampTo?: (frequency: number, rampTime?: number) => unknown; value?: number };
  connect(destination: unknown): unknown;
  dispose(): void;
}

interface HeldVoice {
  busId: string;
  release(time?: number): void;
  glide?(hz: number, glideSeconds: number): void;
  disposeNow(): void;
}

/** The part of a `smplr` instrument the engine uses. */
interface SampleVoice {
  readonly ready: Promise<unknown>;
  start(event: {
    note: number;
    detune?: number;
    time?: number;
    duration?: number;
    velocity?: number;
  }): unknown;
  stop(): void;
}

interface SampledEntry {
  out: Gain;
  instrument: SampleVoice;
  /** The node `out` currently feeds. */
  bus?: Gain;
}

interface ActiveSession {
  id: string;
  sourceId: string;
  active: boolean;
  buses: Map<string, Gain>;
  instruments: Map<string, Voice>;
  timebaseKind: 'seconds' | 'musical';
  /** performance.now() when the material (not the count-in) starts sounding. */
  startedAtMs: number;
  /** True while this session holds the global transport in loop mode. */
  looping: boolean;
  /** Length of one pass in seconds when looping. */
  loopSeconds?: number;
  transportScheduleIds: number[];
  timer?: ReturnType<typeof globalThis.setTimeout>;
  onComplete?: () => void;
}

function sessionId(sourceId: string) {
  return `${sourceId}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

/** A SoundFont note is rendered ahead of time rather than triggered on a voice. */
const isSoundfontEvent = (event: PerformanceEvent) =>
  instrumentDefinition(event.instrumentId).kind === 'soundfont';

interface SoundfontPlayback {
  busId: string;
  buffer: AudioBuffer;
  /** Length of the rendered audio, which includes the notes' release tails. */
  seconds: number;
}

function isSecondsPlan(plan: PerformancePlan): plan is SecondsPerformancePlan {
  return plan.timebase.kind === 'seconds';
}

export class ToneAudioEngine implements AudioEngine {
  private tone?: ToneModule;
  private readyPromise?: Promise<ToneModule>;
  private graph = new PersistentAudioGraph();
  private sessions = new Map<string, ActiveSession>();
  private channelVoices = new Map<string, { busId: string; voice: Voice }>();
  private heldNotes = new Map<string, HeldVoice>();
  private pendingReleaseCleanups = new Set<() => void>();
  private listeners = new Set<() => void>();
  private transport: TransportSettings = defaultTransportSettings;
  private metronomeSounds: SoundSet = defaultSoundSettings.metronome;
  private smplr?: SamplerModule;
  private sampled = new Map<InstrumentId, SampledEntry>();

  constructor(
    private readonly loadTone: () => Promise<ToneModule> = () => import('tone'),
    private readonly loadSampler: () => Promise<SamplerModule> = () => import('smplr'),
    private readonly loadSoundfontRenderer: () => Promise<SoundfontRenderer> = () =>
      import('./soundfontSynth')
  ) {}

  get playing() {
    return this.sessions.size > 0;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async ensureReady(): Promise<void> {
    await this.ensureTone();
  }

  getAudioTime(): number | undefined {
    return this.tone?.now();
  }

  configureChannel(busId: string, config: Partial<ChannelConfig>): void {
    const prevPatch = this.graph.getChannelConfig(busId).synthPatch;
    this.graph.configureChannel(busId, config);
    if (config.synthPatch !== undefined && !sameSynthPatch(prevPatch, config.synthPatch)) {
      for (const [key, entry] of this.channelVoices.entries()) {
        if (entry.busId === busId && key.includes('\0patch')) {
          if (prevPatch && prevPatch.kind === config.synthPatch.kind && entry.voice.updatePatch) {
            entry.voice.updatePatch(config.synthPatch);
          } else {
            entry.voice.releaseAll();
            entry.voice.dispose();
            this.channelVoices.delete(key);
          }
        }
      }
    }
  }

  removeChannel(busId: string): void {
    if (busId === PREVIEW_BUS_ID) {
      return;
    }
    this.releaseChannel(busId);
    for (const [key, entry] of this.channelVoices.entries()) {
      if (entry.busId === busId) {
        entry.voice.dispose();
        this.channelVoices.delete(key);
      }
    }
    this.graph.removeChannel(busId);
  }

  configureGroupBus(groupId: string, config: Partial<GroupBusConfig>): void {
    this.graph.configureGroupBus(groupId, config);
  }

  removeGroupBus(groupId: string): void {
    this.graph.removeGroupBus(groupId);
  }

  setMasterGainDb(gainDb: number | null, rampSeconds?: number): void {
    this.graph.setMasterGainDb(gainDb, rampSeconds);
  }

  setMasterMute(muted: boolean, rampSeconds?: number): void {
    this.graph.setMasterMute(muted, rampSeconds);
  }

  setChannelInserts(busId: string, inserts: InsertFxSlot[]): void {
    this.graph.setChannelInserts(busId, inserts);
  }

  setGroupInserts(groupId: string, inserts: InsertFxSlot[]): void {
    this.graph.setGroupInserts(groupId, inserts);
  }

  setReverbPreset(preset: 'dry' | 'room' | 'hall', mix?: number): void {
    this.graph.setReverbPreset(preset, mix);
  }

  getChannelMeterDb(busId: string): number {
    return this.graph.getChannelMeterDb(busId);
  }

  getMasterMeterDb(): number {
    return this.graph.getMasterMeterDb();
  }

  setChannelParam(
    busId: string,
    paramPath: ChannelParamPath,
    value: number | boolean,
    rampSeconds?: number,
    atAudioTime?: number
  ): void {
    this.graph.setParam(busId, paramPath, value, rampSeconds, atAudioTime);
  }

  async noteOn(
    busId: string,
    voiceKey: string,
    pitch: Pitch,
    velocity: number,
    options?: LiveNoteOptions
  ): Promise<void> {
    const tone = await this.ensureTone();
    const instrumentId = options?.instrumentId ?? this.graph.getChannelConfig(busId).instrumentId;
    const definition = instrumentDefinition(instrumentId);
    if (definition.kind === 'soundfont') {
      throw new Error('Real-time SoundFont playback is not supported yet.');
    }

    const heldKey = `${busId}\0${voiceKey}`;
    if (this.heldNotes.has(heldKey)) {
      this.noteOff(busId, voiceKey, options?.time);
    }

    const hz = eventFrequencyHz({ pitch });
    const vel = clampGain(velocity);
    const time = options?.time ?? tone.now();
    const channelInput = this.graph.getChannelInput(busId);

    if (definition.kind === 'sampled') {
      const entry = await this.loadSampledVoice(tone, instrumentId, definition);
      if (entry.bus !== channelInput) {
        entry.out.disconnect();
        entry.out.connect(channelInput);
        entry.bus = channelInput;
      }
      const midi = 69 + 12 * Math.log2(hz / 440);
      const note = Math.round(midi);
      const stop = entry.instrument.start({
        note,
        detune: (midi - note) * 100,
        time,
        velocity: Math.round(vel * 127),
      });
      this.heldNotes.set(heldKey, {
        busId,
        release: () => {
          if (typeof stop === 'function') {
            stop();
          } else if (entry.bus === channelInput) {
            entry.instrument.stop();
          }
        },
        disposeNow: () => {
          if (typeof stop === 'function') {
            stop();
          }
        },
      });
      return;
    }

    const mono = this.createMonophonicSynth(tone, definition);
    if (
      mono &&
      typeof mono.triggerAttack === 'function' &&
      typeof mono.triggerRelease === 'function'
    ) {
      mono.connect(channelInput);
      mono.triggerAttack(hz, time, vel);
      let releaseTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
      let disposed = false;
      const cleanup = () => {
        if (disposed) {
          return;
        }
        disposed = true;
        if (releaseTimer !== undefined) {
          globalThis.clearTimeout(releaseTimer);
          releaseTimer = undefined;
        }
        this.pendingReleaseCleanups.delete(cleanup);
        mono.dispose();
      };
      this.heldNotes.set(heldKey, {
        busId,
        release: (releaseTime) => {
          if (disposed) {
            return;
          }
          mono.triggerRelease(releaseTime ?? this.tone?.now());
          const waitMs = Math.max(20, (definition.envelope.release + 0.05) * 1000);
          releaseTimer = globalThis.setTimeout(cleanup, waitMs);
          this.pendingReleaseCleanups.add(cleanup);
        },
        glide: (targetHz, glideSeconds) => {
          if (disposed || !mono.frequency) {
            return;
          }
          if (typeof mono.frequency.rampTo === 'function') {
            mono.frequency.rampTo(targetHz, glideSeconds);
          } else {
            mono.frequency.value = targetHz;
          }
        },
        disposeNow: cleanup,
      });
      return;
    }

    // Fallback for minimal mock Tone implementations without monophonic Synth methods.
    const voice = this.getOrCreateChannelVoice(tone, busId, instrumentId);
    voice?.triggerAttackRelease(hz, 0.25, time, vel);
    this.heldNotes.set(heldKey, {
      busId,
      release: () => voice?.releaseAll(),
      disposeNow: () => voice?.releaseAll(),
    });
  }

  noteOff(busId: string, voiceKey: string, time?: number): void {
    const heldKey = `${busId}\0${voiceKey}`;
    const held = this.heldNotes.get(heldKey);
    if (!held) {
      return;
    }
    this.heldNotes.delete(heldKey);
    held.release(time);
  }

  glideVoice(busId: string, voiceKey: string, pitch: Pitch, glideMs: number): void {
    const held = this.heldNotes.get(`${busId}\0${voiceKey}`);
    if (!held?.glide) {
      return;
    }
    held.glide(eventFrequencyHz({ pitch }), Math.max(0, glideMs) / 1000);
  }

  triggerAt(busId: string, event: TriggerEvent, audioTime: number): void {
    if (!this.tone) {
      return;
    }
    const config = this.graph.getChannelConfig(busId);
    let voice: Voice | undefined;
    if (config.synthPatch) {
      if (config.synthPatch.kind === 'preset') {
        const presetDef = instrumentDefinition(config.synthPatch.instrumentId);
        if (presetDef.kind === 'soundfont') {
          return;
        }
        voice = this.getOrCreateChannelVoice(this.tone, busId, config.synthPatch.instrumentId);
      } else {
        voice = this.getOrCreatePatchVoice(this.tone, busId, config.synthPatch);
      }
    } else {
      const instrumentId = event.instrumentId ?? config.instrumentId;
      const definition = instrumentDefinition(instrumentId);
      if (definition.kind === 'soundfont') {
        return;
      }
      voice = this.getOrCreateChannelVoice(this.tone, busId, instrumentId);
    }
    if (!voice) {
      return;
    }
    const baseHz = eventFrequencyHz({ pitch: event.pitch });
    const detuneCents = event.expression?.detuneCents;
    const hz =
      detuneCents !== undefined && Number.isFinite(detuneCents)
        ? baseHz * 2 ** (detuneCents / 1200)
        : baseHz;
    voice.triggerAttackRelease(hz, event.durationSeconds, audioTime, clampGain(event.velocity));
  }

  releaseChannel(busId: string): void {
    for (const [key, held] of this.heldNotes.entries()) {
      if (held.busId === busId) {
        this.heldNotes.delete(key);
        held.release(this.tone?.now());
      }
    }
    this.channelVoices.forEach((entry) => {
      if (entry.busId === busId) {
        entry.voice.releaseAll();
      }
    });
  }

  releaseAllChannels(): void {
    for (const [key, held] of this.heldNotes.entries()) {
      this.heldNotes.delete(key);
      held.release(this.tone?.now());
    }
    this.channelVoices.forEach((entry) => {
      entry.voice.releaseAll();
    });
  }

  setTransport(settings: TransportSettings, metronomeSounds?: SoundSet) {
    this.transport = settings;
    this.metronomeSounds = metronomeSounds ?? this.metronomeSounds;
    this.sessions.forEach((session) =>
      [METER_BUS, COUNT_IN_BUS].forEach((busId) => {
        const gain = transportBusGain(busId, settings, volumePercentToGain);
        if (gain !== undefined) {
          this.setBusGain(session.id, busId, gain);
        }
      })
    );
  }

  clock(sourceId: string) {
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.sourceId === sourceId
    );
    return session
      ? {
          startedAtMs: session.startedAtMs,
          ...(session.looping ? { loopSeconds: session.loopSeconds } : {}),
        }
      : undefined;
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  async play(original: PlaybackRequest): Promise<PlaybackSession> {
    if (original.loop && original.plan.timebase.kind !== 'musical') {
      throw new Error('Looping requires a musical performance plan.');
    }
    const request: PlaybackRequest = original.followTransport
      ? {
          ...original,
          plan: applyTransport(original.plan, this.transport, this.metronomeSounds),
          busGains: {
            ...original.busGains,
            [METER_BUS]: transportBusGain(METER_BUS, this.transport, volumePercentToGain)!,
            [COUNT_IN_BUS]: transportBusGain(COUNT_IN_BUS, this.transport, volumePercentToGain)!,
          },
        }
      : original;
    this.stopSource(request.plan.sourceId);
    if (request.plan.timebase.kind === 'musical') {
      [...this.sessions.values()]
        .filter((session) => session.timebaseKind === 'musical')
        .forEach((session) => this.finishSession(session.id, false));
    }
    const tone = await this.ensureTone();
    await this.loadSampledVoices(tone, request.plan);
    const soundfonts = await this.renderSoundfontEvents(tone, request.plan);
    if (original.loop && soundfonts.length) {
      throw new Error('SoundFont voices cannot be used in a looping plan yet.');
    }
    const id = sessionId(request.plan.sourceId);
    const state: ActiveSession = {
      id,
      sourceId: request.plan.sourceId,
      active: true,
      buses: new Map(),
      instruments: new Map(),
      timebaseKind: request.plan.timebase.kind,
      looping: false,
      // Both timebases start 60 ms ahead (see the scheduling below).
      startedAtMs:
        performance.now() +
        60 +
        (original.followTransport ? countInSeconds(this.transport) * 1000 : 0),
      transportScheduleIds: [],
      onComplete: request.onComplete,
    };
    this.sessions.set(id, state);
    this.notify();

    const players = soundfonts.map((playback, index) =>
      this.addSoundfontPlayer(tone, state, playback, index, request.busGains)
    );
    if (isSecondsPlan(request.plan)) {
      const start = tone.now() + 0.06;
      players.forEach((player) => player.start(start));
      request.plan.events
        .filter((event) => !isSoundfontEvent(event))
        .sort((left, right) => left.atSeconds - right.atSeconds)
        .forEach((event) => this.scheduleSecondsEvent(tone, state, event, start, request.busGains));

      state.timer = globalThis.setTimeout(
        () => this.finishSession(id, true),
        (request.plan.durationSeconds + 0.3) * 1000
      );
    } else {
      // One pass is the caller's own plan length; applyTransport lengthens the scheduled plan with
      // count-in and click tails, which must not become part of the loop.
      const loop = original.loop
        ? {
            start: original.followTransport ? countInQuarterNotes(this.transport) : rational(0),
            length: (original.plan as MusicalPerformancePlan).duration.quarterNotes,
          }
        : undefined;
      const playable = {
        ...request.plan,
        events: request.plan.events.filter((event) => !isSoundfontEvent(event)),
      };
      this.scheduleMusicalPlan(tone, state, playable, request.busGains, loop, (baseTicks) =>
        players.forEach((player) => {
          const scheduleId = tone
            .getTransport()
            .schedule((time) => player.start(time), tone.Ticks(baseTicks));
          state.transportScheduleIds.push(scheduleId);
        })
      );
    }

    return {
      id,
      sourceId: state.sourceId,
      get active() {
        return state.active;
      },
      setBusGain: (busId, gain) => this.setBusGain(id, busId, gain),
      stop: () => this.finishSession(id, false),
    };
  }

  stopSource(sourceId: string) {
    [...this.sessions.values()]
      .filter((session) => session.sourceId === sourceId)
      .forEach((session) => this.finishSession(session.id, false));
  }

  stopAll() {
    [...this.sessions.keys()].forEach((id) => this.finishSession(id, false));
  }

  dispose() {
    this.stopAll();
    for (const [key, held] of this.heldNotes.entries()) {
      this.heldNotes.delete(key);
      held.disposeNow();
    }
    [...this.pendingReleaseCleanups].forEach((cleanup) => cleanup());
    this.pendingReleaseCleanups.clear();
    this.channelVoices.forEach((entry) => {
      entry.voice.releaseAll();
      entry.voice.dispose();
    });
    this.channelVoices.clear();
    this.sampled.forEach((entry) => {
      entry.instrument.stop();
      entry.out.dispose();
    });
    this.sampled.clear();
    this.graph.dispose();
    this.tone = undefined;
    this.readyPromise = undefined;
  }

  private async ensureTone(): Promise<ToneModule> {
    if (this.tone) {
      this.graph.attach(this.tone);
      return this.tone;
    }
    this.readyPromise ??= (async () => {
      const tone = await this.loadTone();
      const toneCtx = tone as unknown as {
        Context?: new (opts: { latencyHint: 'balanced' | 'interactive' | 'playback' }) => unknown;
        setContext?: (ctx: unknown) => void;
      };
      if (typeof toneCtx.Context === 'function' && typeof toneCtx.setContext === 'function') {
        try {
          toneCtx.setContext(new toneCtx.Context({ latencyHint: 'balanced' }));
        } catch {
          // Preserve default context if browser/test fake rejects custom context.
        }
      }
      await tone.start();
      this.tone = tone;
      this.graph.attach(tone);
      return tone;
    })().catch((error) => {
      this.readyPromise = undefined;
      throw error;
    });
    return this.readyPromise;
  }

  private async loadSampledVoice(
    tone: ToneModule,
    id: InstrumentId,
    definition: SampledInstrumentDefinition
  ): Promise<SampledEntry> {
    this.smplr ??= await this.loadSampler();
    const smplr = this.smplr;
    const context = tone.getContext().rawContext as unknown as AudioContext;
    let entry = this.sampled.get(id);
    if (!entry) {
      const out = new tone.Gain(1);
      const destination = out.input as unknown as AudioNode;
      const instrument: SampleVoice = smplr.Soundfont(context, {
        instrument: definition.soundfont,
        destination,
      });
      entry = { out, instrument };
      this.sampled.set(id, entry);
    }
    try {
      await entry.instrument.ready;
    } catch (error) {
      // a failed download must not leave a dead instrument cached: the next play tries again
      this.sampled.delete(id);
      entry.out.dispose();
      throw error;
    }
    return entry;
  }

  /** Download (once) every sampled instrument the plan uses, so scheduling never waits on the network. */
  private async loadSampledVoices(tone: ToneModule, plan: PerformancePlan) {
    const wanted = new Set<InstrumentId>(
      plan.events
        .map((event) => event.instrumentId)
        .filter((id) => instrumentDefinition(id).kind === 'sampled')
    );
    if (!wanted.size) {
      return;
    }
    await Promise.all(
      [...wanted].map((id) =>
        this.loadSampledVoice(tone, id, instrumentDefinition(id) as SampledInstrumentDefinition)
      )
    );
  }

  /**
   * Render every SoundFont note of the plan to audio, one buffer per bus. The synthesizer runs ahead of
   * playback, so this finishes before the session is created and scheduling never waits on it.
   */
  private async renderSoundfontEvents(
    tone: ToneModule,
    plan: PerformancePlan
  ): Promise<SoundfontPlayback[]> {
    const events = plan.events.filter(isSoundfontEvent);
    if (!events.length) {
      return [];
    }
    const groups = new Map<
      string,
      {
        busId: string;
        voice: NonNullable<ReturnType<typeof soundfontVoice>>;
        notes: SoundfontNote[];
      }
    >();
    const tempoMap = isSecondsPlan(plan) ? undefined : plan.timebase.timeline.tempoMap;
    events.forEach((event) => {
      const voice = soundfontVoice(event.instrumentId);
      if (!voice) {
        throw new Error('The SoundFont for this sound is not loaded. Open the file again.');
      }
      const key = `${voice.fileId}|${event.busId}`;
      let group = groups.get(key);
      if (!group) {
        group = { busId: event.busId, voice, notes: [] };
        groups.set(key, group);
      }
      let at: number;
      let durationSeconds: number;
      if ('atSeconds' in event) {
        at = event.atSeconds;
        durationSeconds = event.durationSeconds;
      } else {
        at = musicalPositionToSeconds(event.at, tempoMap!);
        durationSeconds =
          musicalPositionToSeconds(addDuration(event.at, event.duration), tempoMap!) - at;
      }
      group.notes.push({
        at,
        durationSeconds,
        midi: pitchToMidicents(event.pitch) / 100,
        velocity: Math.max(0, Math.min(1, event.velocity)),
        patch: voice.patch,
      });
    });
    const renderer = await this.loadSoundfontRenderer();
    const context = tone.getContext();
    const sampleRate = context.sampleRate;
    return Promise.all(
      [...groups.values()].map(async (group) => {
        const rendered = await renderer.renderSoundfont({
          bank: group.voice.bank,
          notes: group.notes,
          sampleRate,
        });
        const buffer = context.rawContext.createBuffer(2, rendered.left.length, sampleRate);
        buffer.getChannelData(0).set(rendered.left);
        buffer.getChannelData(1).set(rendered.right);
        return { busId: group.busId, buffer, seconds: rendered.left.length / sampleRate };
      })
    );
  }

  /** Put a rendered SoundFont buffer on its bus. The session owns the player and its tail. */
  private addSoundfontPlayer(
    tone: ToneModule,
    session: ActiveSession,
    playback: SoundfontPlayback,
    index: number,
    initialGains: Record<string, number> | undefined
  ) {
    const bus = this.getBus(tone, session, playback.busId, initialGains?.[playback.busId] ?? 1);
    const player = new tone.Player(playback.buffer).connect(bus) as import('tone').Player;
    session.instruments.set(`soundfont:${index}`, {
      triggerAttackRelease: () => undefined,
      releaseAll: () => player.stop(),
      dispose: () => player.dispose(),
      // the rendered audio already holds the release tails; let a finished plan play them out
      tailSeconds: playback.seconds,
    });
    return player;
  }

  private scheduleSecondsEvent(
    tone: ToneModule,
    session: ActiveSession,
    event: SecondsPerformanceEvent,
    start: number,
    initialGains: Record<string, number> | undefined
  ) {
    const instrument = this.getInstrument(tone, session, event, initialGains);
    instrument.triggerAttackRelease(
      eventFrequencyHz(event),
      event.durationSeconds,
      start + event.atSeconds,
      clampGain(event.velocity)
    );
  }

  private scheduleMusicalPlan(
    tone: ToneModule,
    session: ActiveSession,
    plan: MusicalPerformancePlan,
    initialGains: Record<string, number> | undefined,
    loop?: { start: Rational; length: Rational },
    onBaseTicks?: (baseTicks: number) => void
  ) {
    if (compareRational(plan.duration.quarterNotes, rational(0)) <= 0) {
      throw new Error('A musical performance plan requires a positive duration.');
    }
    musicalPositionToSeconds(
      { quarterNotes: plan.duration.quarterNotes },
      plan.timebase.timeline.tempoMap
    );
    plan.events.forEach((event) => {
      if (compareRational(event.at.quarterNotes, rational(0)) < 0) {
        throw new Error(`${event.id} begins before the musical timeline origin.`);
      }
      if (compareRational(event.duration.quarterNotes, rational(0)) <= 0) {
        throw new Error(`${event.id} requires a positive musical duration.`);
      }
      if (
        compareRational(
          addDuration(event.at, event.duration).quarterNotes,
          plan.duration.quarterNotes
        ) > 0
      ) {
        throw new Error(`${event.id} extends beyond the performance-plan duration.`);
      }
    });
    const transport = tone.getTransport();
    const ppq = transport.PPQ;
    const baseTicks = transport.ticks + Math.max(1, ppq / 16);
    const tempoChanges = [...plan.timebase.timeline.tempoMap].sort(
      (left, right) => musicalPositionToTicks(left.at, ppq) - musicalPositionToTicks(right.at, ppq)
    );
    transport.bpm.value = tempoChanges[0].bpm;

    let loopStartTicks = 0;
    if (loop) {
      // Loop points are whole ticks so every pass restarts on the same tick; a pass length that is
      // not a whole number of ticks (a 7-tuplet at 960 PPQ) is rounded, drifting under half a tick.
      loopStartTicks = Math.round(
        baseTicks + musicalDurationToTicks({ quarterNotes: loop.start }, ppq)
      );
      const loopEndTicks =
        loopStartTicks + Math.round(musicalDurationToTicks({ quarterNotes: loop.length }, ppq));
      if (loopEndTicks <= loopStartTicks) {
        throw new Error('A looping plan requires a pass of at least one tick.');
      }
      // Tone reads a bare number as seconds, so ticks go in as "<n>i" notation.
      transport.loopStart = `${loopStartTicks}i`;
      transport.loopEnd = `${loopEndTicks}i`;
      transport.loop = true;
      session.looping = true;
      session.loopSeconds = musicalPositionToSeconds(
        { quarterNotes: loop.length },
        plan.timebase.timeline.tempoMap
      );
      if (tempoChanges.length > 1) {
        // Each pass starts at the plan's opening tempo, not wherever the last pass left it.
        const resetId = transport.schedule(
          (time) => transport.bpm.setValueAtTime(tempoChanges[0].bpm, time),
          tone.Ticks(loopStartTicks)
        );
        session.transportScheduleIds.push(resetId);
      }
    }

    tempoChanges.slice(1).forEach((change) => {
      const scheduleId = transport.schedule(
        (time) => transport.bpm.setValueAtTime(change.bpm, time),
        tone.Ticks(baseTicks + musicalPositionToTicks(change.at, ppq))
      );
      session.transportScheduleIds.push(scheduleId);
    });

    onBaseTicks?.(baseTicks);

    [...plan.events]
      .sort(
        (left, right) =>
          musicalPositionToTicks(left.at, ppq) - musicalPositionToTicks(right.at, ppq)
      )
      .forEach((event) =>
        this.scheduleMusicalEvent(tone, session, event, plan, baseTicks, ppq, initialGains)
      );

    if (!loop) {
      const completionId = transport.schedule(
        (time) => {
          void time;
          globalThis.setTimeout(() => this.finishSession(session.id, true), 0);
        },
        tone.Ticks(baseTicks + musicalDurationToTicks(plan.duration, ppq))
      );
      session.transportScheduleIds.push(completionId);
    }
    if (transport.state !== 'started') {
      transport.start(tone.now() + 0.06);
    }
  }

  private scheduleMusicalEvent(
    tone: ToneModule,
    session: ActiveSession,
    event: MusicalPerformanceEvent,
    plan: MusicalPerformancePlan,
    baseTicks: number,
    ppq: number,
    initialGains: Record<string, number> | undefined
  ) {
    const instrument = this.getInstrument(tone, session, event, initialGains);
    const end = addDuration(event.at, event.duration);
    const durationSeconds =
      musicalPositionToSeconds(end, plan.timebase.timeline.tempoMap) -
      musicalPositionToSeconds(event.at, plan.timebase.timeline.tempoMap);
    const scheduleId = tone
      .getTransport()
      .schedule(
        (time) =>
          instrument.triggerAttackRelease(
            eventFrequencyHz(event),
            durationSeconds,
            time,
            clampGain(event.velocity)
          ),
        tone.Ticks(baseTicks + musicalPositionToTicks(event.at, ppq))
      );
    session.transportScheduleIds.push(scheduleId);
  }

  private createMonophonicSynth(
    tone: ToneModule,
    definition: SynthInstrumentDefinition
  ): MonoSynthLike | undefined {
    try {
      const instance =
        definition.kind === 'membrane'
          ? new tone.MembraneSynth({
              pitchDecay: definition.pitchDecay,
              octaves: definition.octaves,
              oscillator: { type: definition.oscillator },
              envelope: definition.envelope,
            })
          : new tone.Synth({
              oscillator: { type: definition.oscillator },
              envelope: definition.envelope,
            });
      return instance as unknown as MonoSynthLike;
    } catch {
      return undefined;
    }
  }

  private createPolyVoice(
    tone: ToneModule,
    definition: SynthInstrumentDefinition,
    destination: Gain
  ): Voice {
    return (
      definition.kind === 'membrane'
        ? new tone.PolySynth(tone.MembraneSynth, {
            pitchDecay: definition.pitchDecay,
            octaves: definition.octaves,
            oscillator: { type: definition.oscillator },
            envelope: definition.envelope,
          })
        : new tone.PolySynth(tone.Synth, {
            oscillator: { type: definition.oscillator },
            envelope: definition.envelope,
          })
    ).connect(destination) as PolySynth;
  }

  private createPatchVoice(tone: ToneModule, patch: SynthPatch, destination: Gain): Voice {
    const t = tone as unknown as Record<string, (new (...args: unknown[]) => unknown) | undefined>;
    try {
      if (patch.kind === 'preset') {
        const def = instrumentDefinition(patch.instrumentId);
        if (def.kind === 'synth' || def.kind === 'membrane') {
          return this.createPolyVoice(tone, def, destination);
        }
      }
      if (patch.kind === 'fm' && t.FMSynth) {
        const poly = new tone.PolySynth(
          t.FMSynth as never,
          {
            harmonicity: patch.harmonicity,
            modulationIndex: patch.modulationIndex,
            oscillator: { type: patch.carrierType },
            modulation: { type: patch.modulatorType },
            envelope: patch.envelope,
          } as never
        ).connect(destination) as PolySynth & { set?: (options: unknown) => void };
        return wrapPolyVoice(poly, (next) => {
          if (next.kind === 'fm') {
            poly.set?.({
              harmonicity: next.harmonicity,
              modulationIndex: next.modulationIndex,
              oscillator: { type: next.carrierType },
              modulation: { type: next.modulatorType },
              envelope: next.envelope,
            });
          }
        });
      }
      if (patch.kind === 'am' && t.AMSynth) {
        const poly = new tone.PolySynth(
          t.AMSynth as never,
          {
            harmonicity: patch.harmonicity,
            oscillator: { type: patch.carrierType },
            modulation: { type: patch.modulatorType },
            envelope: patch.envelope,
          } as never
        ).connect(destination) as PolySynth & { set?: (options: unknown) => void };
        return wrapPolyVoice(poly, (next) => {
          if (next.kind === 'am') {
            poly.set?.({
              harmonicity: next.harmonicity,
              oscillator: { type: next.carrierType },
              modulation: { type: next.modulatorType },
              envelope: next.envelope,
            });
          }
        });
      }
      if (patch.kind === 'pluck' && t.PluckSynth) {
        const pluck = new (t.PluckSynth as new (opts: unknown) => Voice & {
          attackNoise: number;
          dampening: number;
          resonance: number;
          connect(dest: unknown): unknown;
          triggerAttack(freq: number, time?: number): void;
        })({
          attackNoise: patch.attackNoise,
          dampening: patch.dampeningHz,
          resonance: patch.resonance,
        });
        pluck.connect(destination);
        return {
          triggerAttackRelease: (frequency, _duration, time) => {
            if (typeof pluck.triggerAttack === 'function') {
              pluck.triggerAttack(frequency, time);
            }
          },
          releaseAll: () => undefined,
          dispose: () => pluck.dispose(),
          updatePatch: (next) => {
            if (next.kind === 'pluck') {
              pluck.attackNoise = next.attackNoise;
              pluck.dampening = next.dampeningHz;
              pluck.resonance = next.resonance;
            }
          },
        };
      }
      if (patch.kind === 'additive') {
        const poly = new tone.PolySynth(tone.Synth, {
          oscillator: { type: 'custom', partials: patch.partials } as never,
          envelope: patch.envelope,
        }).connect(destination) as PolySynth & { set?: (options: unknown) => void };
        return wrapPolyVoice(poly, (next) => {
          if (next.kind === 'additive') {
            poly.set?.({
              oscillator: { type: 'custom', partials: next.partials },
              envelope: next.envelope,
            });
          }
        });
      }
      if (patch.kind === 'subtractive') {
        const filterCtor = t.Filter as
          | (new (opts: unknown) => {
              frequency?: { rampTo?: (v: number, t: number) => void; value?: number };
              Q?: { rampTo?: (v: number, t: number) => void; value?: number };
              type?: string;
              connect(dest: unknown): unknown;
              dispose(): void;
            })
          | undefined;
        const filterNode = filterCtor
          ? new filterCtor({
              frequency: patch.filterCutoffHz,
              Q: patch.filterQ,
              type: patch.filterType,
            })
          : undefined;
        const poly = new tone.PolySynth(tone.Synth, {
          oscillator: { type: patch.oscillator },
          envelope: patch.envelope,
        }) as unknown as PolySynth & { set?: (options: unknown) => void };
        if (filterNode) {
          poly.connect(filterNode as never);
          filterNode.connect(destination);
        } else {
          poly.connect(destination);
        }
        return {
          triggerAttackRelease: (freq, dur, time, vel) =>
            poly.triggerAttackRelease(freq, dur, time, vel),
          releaseAll: () => poly.releaseAll(),
          dispose: () => {
            poly.dispose();
            filterNode?.dispose();
          },
          updatePatch: (next) => {
            if (next.kind !== 'subtractive') {
              return;
            }
            poly.set?.({
              detune: next.detuneCents,
              oscillator: { type: next.oscillator },
              envelope: next.envelope,
            });
            if (filterNode) {
              filterNode.type = next.filterType;
              if (typeof filterNode.frequency?.rampTo === 'function') {
                filterNode.frequency.rampTo(next.filterCutoffHz, 0.008);
              } else if (filterNode.frequency) {
                filterNode.frequency.value = next.filterCutoffHz;
              }
              if (typeof filterNode.Q?.rampTo === 'function') {
                filterNode.Q.rampTo(next.filterQ, 0.008);
              } else if (filterNode.Q) {
                filterNode.Q.value = next.filterQ;
              }
            }
          },
        };
      }
    } catch {
      // Fallback to default PolySynth when minimal test fakes omit specialized Tone synths.
    }
    return new tone.PolySynth(tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.008, decay: 0.01, sustain: 0.9, release: 0.01 },
    }).connect(destination) as PolySynth;
  }

  private getOrCreatePatchVoice(tone: ToneModule, busId: string, patch: SynthPatch): Voice {
    const key = `${busId}\0patch`;
    const existing = this.channelVoices.get(key);
    if (existing) {
      return existing.voice;
    }
    const channelInput = this.graph.getChannelInput(busId);
    const voice = this.createPatchVoice(tone, patch, channelInput);
    this.channelVoices.set(key, { busId, voice });
    return voice;
  }

  private getOrCreateChannelVoice(
    tone: ToneModule,
    busId: string,
    instrumentId: InstrumentId
  ): Voice | undefined {
    const key = `${busId}\0${instrumentId}`;
    const existing = this.channelVoices.get(key);
    if (existing) {
      return existing.voice;
    }
    const channelInput = this.graph.getChannelInput(busId);
    const definition = instrumentDefinition(instrumentId);
    if (definition.kind === 'soundfont') {
      return undefined;
    }
    if (definition.kind === 'sampled') {
      const entry = this.sampled.get(instrumentId);
      if (!entry) {
        return undefined;
      }
      if (entry.bus !== channelInput) {
        entry.out.disconnect();
        entry.out.connect(channelInput);
        entry.bus = channelInput;
      }
      const voice: Voice = {
        triggerAttackRelease: (frequency, durationSeconds, time, velocity) => {
          if (entry.bus !== channelInput) {
            entry.out.disconnect();
            entry.out.connect(channelInput);
            entry.bus = channelInput;
          }
          const midi = 69 + 12 * Math.log2(frequency / 440);
          const note = Math.round(midi);
          entry.instrument.start({
            note,
            detune: (midi - note) * 100,
            time,
            duration: durationSeconds,
            velocity: Math.round(velocity * 127),
          });
        },
        releaseAll: () => {
          if (entry.bus === channelInput) {
            entry.instrument.stop();
          }
        },
        dispose: () => {
          if (entry.bus === channelInput) {
            entry.out.disconnect();
            entry.bus = undefined;
          }
        },
        tailSeconds: SAMPLED_TAIL_SECONDS,
      };
      this.channelVoices.set(key, { busId, voice });
      return voice;
    }
    const voice = this.createPolyVoice(tone, definition, channelInput);
    this.channelVoices.set(key, { busId, voice });
    return voice;
  }

  private getInstrument(
    tone: ToneModule,
    session: ActiveSession,
    event: PerformanceEvent,
    initialGains: Record<string, number> | undefined
  ) {
    const bus = this.getBus(tone, session, event.busId, initialGains?.[event.busId] ?? 1);
    const instrumentKey = `${event.busId}:${event.instrumentId}`;
    let instrument = session.instruments.get(instrumentKey);
    if (!instrument) {
      const definition = instrumentDefinition(event.instrumentId);
      if (definition.kind === 'sampled') {
        const entry = this.sampled.get(event.instrumentId);
        if (!entry) {
          throw new Error(`Sampled instrument ${event.instrumentId} was not loaded.`);
        }
        // Re-route the shared output to this session's bus. A tail still ringing from an earlier session keeps
        // sounding, now through this bus.
        entry.out.disconnect();
        entry.out.connect(bus);
        entry.bus = bus;
        const voice: Voice = {
          triggerAttackRelease: (frequency, durationSeconds, time, velocity) => {
            const midi = 69 + 12 * Math.log2(frequency / 440);
            const note = Math.round(midi);
            entry.instrument.start({
              note,
              detune: (midi - note) * 100,
              time,
              duration: durationSeconds,
              velocity: Math.round(velocity * 127),
            });
          },
          // only stop and unplug while this session still owns the output; a later session may have taken it
          releaseAll: () => {
            if (entry.bus === bus) {
              entry.instrument.stop();
            }
          },
          dispose: () => {
            if (entry.bus === bus) {
              entry.out.disconnect();
              entry.bus = undefined;
            }
          },
          tailSeconds: SAMPLED_TAIL_SECONDS,
        };
        session.instruments.set(instrumentKey, voice);
        return voice;
      }
      if (definition.kind === 'soundfont') {
        throw new Error('SoundFont notes are rendered ahead of time, not triggered on a voice.');
      }
      instrument = this.createPolyVoice(tone, definition, bus);
      session.instruments.set(instrumentKey, instrument);
    }
    return instrument;
  }

  private getBus(tone: ToneModule, session: ActiveSession, busId: string, initialGain: number) {
    let bus = session.buses.get(busId);
    if (!bus) {
      const channelInput = this.graph.getChannelInput(busId);
      bus = new tone.Gain(clampGain(initialGain)).connect(channelInput);
      session.buses.set(busId, bus);
    }
    return bus;
  }

  private setBusGain(sessionId: string, busId: string, gain: number) {
    const bus = this.sessions.get(sessionId)?.buses.get(busId);
    if (!bus) {
      return;
    }
    bus.gain.rampTo(clampGain(gain), 0.008);
  }

  private finishSession(id: string, completed: boolean) {
    const session = this.sessions.get(id);
    if (!session) {
      return;
    }
    session.active = false;
    if (session.timer !== undefined) {
      globalThis.clearTimeout(session.timer);
    }
    const transport = this.tone?.getTransport();
    session.transportScheduleIds.forEach((scheduleId) => transport?.clear(scheduleId));
    if (session.looping && transport) {
      transport.loop = false;
    }
    // Synth voices are released and disposed at once. Sampled voices ring on: after a natural finish their
    // release tails get time to play out, and after a manual stop they fade quickly, instead of being cut.
    const ringing: Voice[] = [];
    session.instruments.forEach((instrument) => {
      if (instrument.tailSeconds === undefined) {
        instrument.releaseAll();
        instrument.dispose();
      } else {
        ringing.push(instrument);
      }
    });
    const buses = [...session.buses.values()];
    if (ringing.length === 0) {
      buses.forEach((bus) => bus.dispose());
    } else {
      if (!completed) {
        buses.forEach((bus) => bus.gain.rampTo(0, STOP_FADE_SECONDS));
      }
      const wait = completed
        ? Math.max(...ringing.map((voice) => voice.tailSeconds ?? 0))
        : STOP_FADE_SECONDS + 0.04;
      globalThis.setTimeout(() => {
        ringing.forEach((voice) => {
          voice.releaseAll();
          voice.dispose();
        });
        buses.forEach((bus) => bus.dispose());
      }, wait * 1000);
    }
    this.sessions.delete(id);
    if (completed) {
      session.onComplete?.();
    }
    this.notify();
  }
}
