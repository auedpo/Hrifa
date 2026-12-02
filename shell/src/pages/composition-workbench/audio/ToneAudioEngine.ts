import {
  bindToneToSharedContext,
  isSoundfontVoice,
  safeRampParam,
  sharedAudioContextHost,
  warmWorkerTicker,
  type WorkletHostDeps,
} from '../../../lib/audio';
import type { Pitch } from '../../../lib/pitch-output/pitch';
import type { SoundSet } from '../sounds';
import type { TransportSettings } from '../transport';
import { clampGain, PersistentAudioGraph } from './audioGraph';
import type { InsertFxSlot, SynthPatch } from './audioSchema';
import {
  createMonophonicSynth,
  createPatchSynthVoice,
  createPolySynthVoice,
  sameSynthPatch,
  type Voice,
} from './channelVoiceFactory';
import { eventFrequencyHz } from './eventFrequency';
import { instrumentDefinition } from './instrumentRegistry';
import {
  SamplerHost,
  type SamplerModule,
  type SoundfontRenderer,
  type ToneModule,
} from './samplerHost';
import { MonoVoicePool, ScheduledVoiceQueue } from './scheduledVoiceQueue';
import { SessionPlayer } from './sessionPlayer';
import { SoundfontWorkletHost } from './soundfontWorkletHost';
import {
  PREVIEW_BUS_ID,
  type AudioEngine,
  type ChannelConfig,
  type ChannelParamPath,
  type GroupBusConfig,
  type InstrumentId,
  type LiveNoteOptions,
  type PlaybackRequest,
  type PlaybackSession,
  type TriggerEvent,
} from './types';
import { withWarmTimeout } from './warmTimeout';

interface HeldVoice {
  busId: string;
  release(time?: number): void;
  glide?(hz: number, glideSeconds: number): void;
  disposeNow(): void;
}

export class ToneAudioEngine implements AudioEngine {
  private tone?: ToneModule;
  private readyPromise?: Promise<ToneModule>;
  private graph = new PersistentAudioGraph();
  private channelVoices = new Map<string, { busId: string; voice: Voice }>();
  private heldNotes = new Map<string, HeldVoice>();
  private scheduledQueue = new ScheduledVoiceQueue();
  private monoPool = new MonoVoicePool();
  private pendingReleaseCleanups = new Set<() => void>();
  private listeners = new Set<() => void>();
  private samplerHost: SamplerHost;
  private soundfontHost: SoundfontWorkletHost;
  private sessionPlayer: SessionPlayer;

  constructor(
    private readonly loadTone: () => Promise<ToneModule> = () => import('tone'),
    loadSampler: () => Promise<SamplerModule> = () => import('smplr'),
    loadSoundfontRenderer: () => Promise<SoundfontRenderer> = () => import('./soundfontSynth'),
    workletHostDeps?: WorkletHostDeps
  ) {
    this.samplerHost = new SamplerHost(loadSampler, loadSoundfontRenderer);
    this.soundfontHost = new SoundfontWorkletHost(workletHostDeps);
    this.sessionPlayer = new SessionPlayer({
      ensureTone: () => this.ensureTone(),
      getTone: () => this.tone,
      getChannelInput: (busId) => this.graph.getChannelInput(busId),
      samplerHost: this.samplerHost,
      pendingReleaseCleanups: this.pendingReleaseCleanups,
      onNotify: () => this.notify(),
    });
  }

  get playing() {
    return this.sessionPlayer.playing;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async ensureReady(): Promise<void> {
    const [tone] = await Promise.all([this.ensureTone(), warmWorkerTicker()]);
    await this.warmConfiguredVoices(tone);
  }

  getAudioTime(): number | undefined {
    if (!this.tone) {
      return undefined;
    }
    const ctx = this.tone.getContext?.() as
      | { rawContext?: { currentTime?: number }; currentTime?: number }
      | undefined;
    const rawTime = ctx?.rawContext?.currentTime;
    if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
      return rawTime;
    }
    const ctxTime = ctx?.currentTime;
    if (typeof ctxTime === 'number' && Number.isFinite(ctxTime)) {
      return ctxTime;
    }
    return this.tone.now?.();
  }

  configureChannel(busId: string, config: Partial<ChannelConfig>): void {
    const prevPatch = this.graph.getChannelConfig(busId).synthPatch;
    this.graph.configureChannel(busId, config);
    if (config.synthPatch !== undefined && !sameSynthPatch(prevPatch, config.synthPatch)) {
      const sameCustomKind =
        prevPatch !== undefined &&
        prevPatch.kind === config.synthPatch.kind &&
        config.synthPatch.kind !== 'preset';
      if (sameCustomKind) {
        const patchEntry = this.channelVoices.get(`${busId}\0patch`);
        patchEntry?.voice.updatePatch?.(config.synthPatch);
      } else {
        this.graph.clickGuardChannelInput(busId);
        for (const [key, entry] of Array.from(this.channelVoices.entries())) {
          if (entry.busId === busId) {
            entry.voice.releaseAll();
            entry.voice.dispose();
            this.channelVoices.delete(key);
          }
        }
      }
    }
    if (this.tone) {
      const sfId =
        config.synthPatch?.kind === 'preset' ? config.synthPatch.instrumentId : config.instrumentId;
      if (sfId && isSoundfontVoice(sfId)) {
        this.soundfontHost.warmUp(this.tone, busId, this.graph.getChannelInput(busId), sfId);
      }
    }
  }

  removeChannel(busId: string): void {
    if (busId === PREVIEW_BUS_ID) {
      return;
    }
    this.scheduledQueue.cancelBus(busId, this.getAudioTime() ?? 0);
    this.releaseChannel(busId);
    this.monoPool.disposeBus(busId);
    this.soundfontHost.disposeBus(busId);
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

  setMasterInserts(inserts: InsertFxSlot[]): void {
    this.graph.setMasterInserts(inserts);
  }

  setMasterMute(muted: boolean, rampSeconds?: number): void {
    this.graph.setMasterMute(muted, rampSeconds);
  }

  setSoloInFront(enabled: boolean, dimDb?: number, rampSeconds?: number): void {
    this.graph.setSoloInFront(enabled, dimDb, rampSeconds);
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

  getChannelMeterStereoDb(busId: string): [number, number] {
    return this.graph.getChannelMeterStereoDb(busId);
  }

  getMasterMeterStereoDb(): [number, number] {
    return this.graph.getMasterMeterStereoDb();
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

    const heldKey = `${busId}\0${voiceKey}`;
    if (this.heldNotes.has(heldKey)) {
      this.noteOff(busId, voiceKey, options?.time);
    }

    const hz = eventFrequencyHz({ pitch });
    const vel = clampGain(velocity);
    const time = options?.time ?? this.getAudioTime() ?? tone.now();
    const channelInput = this.graph.getChannelInput(busId);
    const config = this.graph.getChannelConfig(busId);

    if (!options?.instrumentId && config.synthPatch && config.synthPatch.kind !== 'preset') {
      const voice = this.getOrCreatePatchVoice(tone, busId, config.synthPatch);
      if (voice?.noteOn && voice.noteOff) {
        voice.noteOn(voiceKey, hz, vel, time);
        this.heldNotes.set(heldKey, {
          busId,
          release: (releaseTime) => voice.noteOff?.(voiceKey, releaseTime),
          glide: voice.glideVoice
            ? (targetHz, glideSec) => voice.glideVoice?.(voiceKey, targetHz, glideSec)
            : undefined,
          disposeNow: () => voice.noteOff?.(voiceKey),
        });
        return;
      }
    }

    if (definition.kind === 'soundfont') {
      const held = await this.soundfontHost.noteOn(
        tone,
        busId,
        channelInput,
        voiceKey,
        instrumentId,
        hz,
        vel,
        time
      );
      if (held) {
        this.heldNotes.set(heldKey, held);
      }
      return;
    }

    if (definition.kind === 'sampled') {
      const entry = await this.samplerHost.loadSampledVoice(tone, instrumentId, definition);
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

    const poolKey = `${busId}\0${instrumentId}`;
    const pooled = this.monoPool.acquire(poolKey);
    const mono = pooled ?? createMonophonicSynth(tone, definition);
    if (
      mono &&
      typeof mono.triggerAttack === 'function' &&
      typeof mono.triggerRelease === 'function'
    ) {
      if (!pooled) {
        mono.connect(channelInput);
      }
      mono.triggerAttack(hz, time, vel);
      let releaseTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
      let settled = false;
      const recycle = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (releaseTimer !== undefined) {
          globalThis.clearTimeout(releaseTimer);
          releaseTimer = undefined;
        }
        this.pendingReleaseCleanups.delete(disposeNow);
        if (busId === PREVIEW_BUS_ID || this.graph.hasChannel(busId)) {
          this.monoPool.release(poolKey, mono);
        } else {
          mono.dispose();
        }
      };
      const disposeNow = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (releaseTimer !== undefined) {
          globalThis.clearTimeout(releaseTimer);
          releaseTimer = undefined;
        }
        this.pendingReleaseCleanups.delete(disposeNow);
        mono.dispose();
      };
      this.heldNotes.set(heldKey, {
        busId,
        release: (releaseTime) => {
          if (settled) {
            return;
          }
          mono.triggerRelease(releaseTime ?? this.getAudioTime());
          const waitMs = Math.max(20, (definition.envelope.release + 0.05) * 1000);
          releaseTimer = globalThis.setTimeout(recycle, waitMs);
          this.pendingReleaseCleanups.add(disposeNow);
        },
        glide: (targetHz, glideSeconds) => {
          if (settled || !mono.frequency) {
            return;
          }
          safeRampParam(mono.frequency, targetHz, {
            min: 10,
            max: 20000,
            rampSeconds: glideSeconds,
          });
        },
        disposeNow,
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
        voice = this.getOrCreateChannelVoice(this.tone, busId, config.synthPatch.instrumentId);
      } else {
        voice = this.getOrCreatePatchVoice(this.tone, busId, config.synthPatch);
      }
    } else {
      const instrumentId = event.instrumentId ?? config.instrumentId;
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
    const vel = clampGain(event.velocity);
    const now = this.getAudioTime() ?? 0;
    this.scheduledQueue.schedule({
      busId,
      noteId: event.noteId,
      hz,
      audioTime,
      durationSeconds: event.durationSeconds,
      now,
      voice,
      dispatch: () => voice.triggerAttackRelease(hz, event.durationSeconds, audioTime, vel),
    });
  }

  cancelNote(busId: string, noteId: string): void {
    this.scheduledQueue.cancelNote(busId, noteId, this.getAudioTime() ?? 0);
  }

  releaseChannel(busId: string): void {
    const now = this.getAudioTime() ?? 0;
    // Cancel scheduled future attacks/releases FIRST, then immediately trigger note-off at `now`
    // so ringing notes stop via their release envelope while downstream FX/reverb tails ring out.
    this.channelVoices.forEach((entry) => {
      if (entry.busId === busId) {
        entry.voice.cancelFuture?.(now);
        entry.voice.releaseAll(now);
      }
    });
    this.scheduledQueue.cancelBus(busId, now);
    for (const [key, held] of this.heldNotes.entries()) {
      if (held.busId === busId) {
        this.heldNotes.delete(key);
        held.release(now);
      }
    }
    this.soundfontHost.releaseBus(busId, now);
  }

  releaseAllChannels(): void {
    const now = this.getAudioTime() ?? 0;
    // Cancel future envelope automation BEFORE triggering immediate note-off at `now`, so
    // `cancelFuture` never wipes out the stop release ramp while insert/return FX tails ring out.
    this.channelVoices.forEach((entry) => {
      entry.voice.cancelFuture?.(now);
      entry.voice.releaseAll(now);
    });
    this.scheduledQueue.cancelAll(now);
    for (const [key, held] of this.heldNotes.entries()) {
      this.heldNotes.delete(key);
      held.release(now);
    }
    this.soundfontHost.releaseAll(now);
  }

  setTransport(settings: TransportSettings, metronomeSounds?: SoundSet) {
    this.sessionPlayer.setTransport(settings, metronomeSounds);
  }

  clock(sourceId: string) {
    return this.sessionPlayer.clock(sourceId);
  }

  play(original: PlaybackRequest): Promise<PlaybackSession> {
    return this.sessionPlayer.play(original);
  }

  stopSource(sourceId: string) {
    this.sessionPlayer.stopSource(sourceId);
  }

  stopAll() {
    this.sessionPlayer.stopAll();
  }

  dispose() {
    this.stopAll();
    this.scheduledQueue.cancelAll(this.getAudioTime() ?? 0);
    for (const [key, held] of this.heldNotes.entries()) {
      this.heldNotes.delete(key);
      held.disposeNow();
    }
    [...this.pendingReleaseCleanups].forEach((cleanup) => cleanup());
    this.pendingReleaseCleanups.clear();
    this.monoPool.disposeAll();
    this.channelVoices.forEach((entry) => {
      entry.voice.releaseAll();
      entry.voice.dispose();
    });
    this.channelVoices.clear();
    this.soundfontHost.disposeAll();
    this.samplerHost.dispose();
    this.graph.dispose();
    this.tone = undefined;
    this.readyPromise = undefined;
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private async ensureTone(): Promise<ToneModule> {
    if (this.tone) {
      this.graph.attach(this.tone);
      return this.tone;
    }
    this.readyPromise ??= (async () => {
      const tone = await this.loadTone();
      bindToneToSharedContext(tone);
      if (sharedAudioContextHost.peekContext()?.state === 'suspended') {
        await sharedAudioContextHost.resume().catch(() => undefined);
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

  private async warmConfiguredVoices(tone: ToneModule): Promise<void> {
    const tasks: Promise<unknown>[] = [];
    for (const busId of this.graph.getChannelIds()) {
      const config = this.graph.getChannelConfig(busId);
      const patch = config.synthPatch;
      if (
        patch &&
        (patch.kind === 'csound' ||
          patch.kind === 'modal' ||
          patch.kind === 'waveguide' ||
          patch.kind === 'granular')
      ) {
        const voice = this.getOrCreatePatchVoice(tone, busId, patch);
        if (voice.ready) {
          tasks.push(withWarmTimeout(voice.ready, `channel ${busId} (${patch.kind} patch)`));
        }
        continue;
      }
      const instrumentId = patch?.kind === 'preset' ? patch.instrumentId : config.instrumentId;
      const definition = instrumentDefinition(instrumentId);
      if (definition.kind === 'soundfont') {
        tasks.push(
          withWarmTimeout(
            this.soundfontHost.warmUpAsync(
              tone,
              busId,
              this.graph.getChannelInput(busId),
              instrumentId
            ),
            `channel ${busId} (${instrumentId})`
          )
        );
      } else if (definition.kind === 'sampled') {
        tasks.push(
          withWarmTimeout(
            this.samplerHost.loadSampledVoice(tone, instrumentId, definition),
            `channel ${busId} (${instrumentId})`
          )
        );
      }
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  private getOrCreatePatchVoice(tone: ToneModule, busId: string, patch: SynthPatch): Voice {
    const key = `${busId}\0patch`;
    const existing = this.channelVoices.get(key);
    if (existing) {
      return existing.voice;
    }
    const channelInput = this.graph.getChannelInput(busId);
    const voice = createPatchSynthVoice(tone, patch, channelInput);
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
      return this.soundfontHost.getOrWarmVoice(tone, busId, channelInput, instrumentId);
    }
    if (definition.kind === 'sampled') {
      const entry = this.samplerHost.getSampledEntry(instrumentId);
      if (!entry) {
        return undefined;
      }
      const voice = this.samplerHost.createSampledVoice(entry, channelInput, true);
      this.channelVoices.set(key, { busId, voice });
      return voice;
    }
    const voice = createPolySynthVoice(tone, definition, channelInput);
    this.channelVoices.set(key, { busId, voice });
    return voice;
  }
}
