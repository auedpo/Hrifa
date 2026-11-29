/**
 * Per-channel host for live `AudioWorklet` SoundFont voices in `ToneAudioEngine` (`W-114`).
 * Keeps `ToneAudioEngine.ts` below its byte ceiling while supporting proactive worklet warmup,
 * live `noteOn`/`noteOff`/`glideVoice`, and `RollingScheduler.triggerAt`.
 */
import type { Gain } from 'tone';
import {
  createSoundfontWorkletVoice,
  resolveRawAudioContext,
  sharedAudioContextHost,
  soundfontVoice,
  type SoundfontWorkletVoice,
  type WorkletHostDeps,
} from '../../../lib/audio';
import { recordAudioTelemetryEvent } from './audioTelemetryStore';
import type { Voice } from './channelVoiceFactory';
import type { InstrumentId } from './types';

export interface SoundfontHeldVoice {
  busId: string;
  release(time?: number): void;
  glide(hz: number, glideSeconds: number): void;
  disposeNow(): void;
}

export type SoundfontWorkletVoiceFactory = typeof createSoundfontWorkletVoice;

export class SoundfontWorkletHost {
  private voices = new Map<string, SoundfontWorkletVoice>();
  private pending = new Map<string, Promise<SoundfontWorkletVoice | null>>();
  private boundVoices = new Map<string, Voice>();

  constructor(
    private readonly hostDeps?: WorkletHostDeps,
    private readonly voiceFactory: SoundfontWorkletVoiceFactory = createSoundfontWorkletVoice
  ) {}

  /** Proactively loads the SoundFont worklet & bank for `busId` so first note plays immediately. */
  async warmUpAsync(
    tone: unknown,
    busId: string,
    channelInput: Gain,
    instrumentId: InstrumentId
  ): Promise<void> {
    const resolved = soundfontVoice(instrumentId);
    if (!resolved) {
      return;
    }
    const voice = await this.ensureBusVoice(tone, busId, channelInput);
    voice?.ensureBankLoaded(resolved.fileId);
  }

  warmUp(tone: unknown, busId: string, channelInput: Gain, instrumentId: InstrumentId): void {
    void this.warmUpAsync(tone, busId, channelInput, instrumentId);
  }

  /** Returns a `Voice` synchronously if ready; otherwise warms up in the background. */
  getOrWarmVoice(
    tone: unknown,
    busId: string,
    channelInput: Gain,
    instrumentId: InstrumentId
  ): Voice | undefined {
    const resolved = soundfontVoice(instrumentId);
    if (!resolved) {
      return undefined;
    }
    const existing = this.voices.get(busId);
    if (!existing) {
      this.warmUp(tone, busId, channelInput, instrumentId);
      return undefined;
    }
    existing.ensureBankLoaded(resolved.fileId);
    const cacheKey = `${busId}\0${instrumentId}`;
    let bound = this.boundVoices.get(cacheKey);
    if (!bound) {
      bound = existing.bindInstrument(instrumentId);
      this.boundVoices.set(cacheKey, bound);
    }
    return bound;
  }

  async noteOn(
    tone: unknown,
    busId: string,
    channelInput: Gain,
    voiceKey: string,
    instrumentId: InstrumentId,
    hz: number,
    velocity: number,
    time?: number
  ): Promise<SoundfontHeldVoice | null> {
    const resolved = soundfontVoice(instrumentId);
    if (!resolved) {
      return null;
    }
    const voice = await this.ensureBusVoice(tone, busId, channelInput);
    if (!voice) {
      return null;
    }
    const fullKey = `live:${busId}:${voiceKey}`;
    voice.noteOn(fullKey, resolved.fileId, resolved.patch, hz, velocity, time);
    return {
      busId,
      release: (releaseTime) => voice.noteOff(fullKey, releaseTime),
      glide: (targetHz) => voice.glide(fullKey, targetHz),
      disposeNow: () => voice.noteOff(fullKey),
    };
  }

  releaseBus(busId: string, now?: number): void {
    const voice = this.voices.get(busId);
    if (!voice) {
      return;
    }
    if (now !== undefined) {
      voice.cancelFuture(now);
    }
    voice.releaseAll();
  }

  releaseAll(now?: number): void {
    this.voices.forEach((voice) => {
      if (now !== undefined) {
        voice.cancelFuture(now);
      }
      voice.releaseAll();
    });
  }

  disposeBus(busId: string): void {
    const voice = this.voices.get(busId);
    if (voice) {
      voice.dispose();
      this.voices.delete(busId);
    }
    this.pending.delete(busId);
    for (const key of Array.from(this.boundVoices.keys())) {
      if (key.startsWith(`${busId}\0`)) {
        this.boundVoices.delete(key);
      }
    }
  }

  disposeAll(): void {
    this.voices.forEach((voice) => voice.dispose());
    this.voices.clear();
    this.pending.clear();
    this.boundVoices.clear();
  }

  private async ensureBusVoice(
    tone: unknown,
    busId: string,
    channelInput: Gain
  ): Promise<SoundfontWorkletVoice | null> {
    const ready = this.voices.get(busId);
    if (ready) {
      return ready;
    }
    const inflight = this.pending.get(busId);
    if (inflight) {
      return inflight;
    }
    const rawCtx = resolveRawAudioContext(tone) ?? sharedAudioContextHost.peekContext();
    if (!rawCtx) {
      return null;
    }
    const task = this.voiceFactory({
      context: rawCtx,
      destination: channelInput,
      tone,
      hostDeps: this.hostDeps,
      onError: (message, detail) => {
        recordAudioTelemetryEvent('playback-error', message, detail);
      },
    })
      .then((voice) => {
        this.pending.delete(busId);
        if (voice) {
          this.voices.set(busId, voice);
        }
        return voice;
      })
      .catch((error) => {
        this.pending.delete(busId);
        const detail = error instanceof Error ? error.message : String(error);
        recordAudioTelemetryEvent('load-error', 'SoundFont worklet failed to load', detail);
        return null;
      });
    this.pending.set(busId, task);
    return task;
  }
}
