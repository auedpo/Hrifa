import { useEffect, useRef } from 'react';
import type { Pitch } from '../../../lib/pitch-output/pitch';
import { useAudioEngine } from './AudioEngineProvider';
import { PREVIEW_BUS_ID, type AudioEngine, type InstrumentId } from './types';

export const DEFAULT_AUDITION_MS = 260;
export const DEFAULT_AUDITION_VELOCITY = 0.8;

export interface LiveAuditionEngine {
  noteOn?: AudioEngine['noteOn'];
  noteOff?: AudioEngine['noteOff'];
  glideVoice?: AudioEngine['glideVoice'];
}

export interface AuditionOptions {
  velocity?: number;
  instrumentId?: InstrumentId;
  durationMs?: number;
}

/**
 * Coordinates non-transport live note/chord auditions on persistent channels (`noteOn`/`noteOff`/`glideVoice`).
 * Leaves existing `Tone.Transport` playback and FX tails undisturbed.
 */
export class LiveAuditionController {
  private activeByPrefix = new Map<string, string[]>();
  private timers = new Map<string, ReturnType<typeof globalThis.setTimeout>>();

  constructor(private engine: LiveAuditionEngine) {}

  setEngine(engine: LiveAuditionEngine): void {
    this.engine = engine;
  }

  get supported(): boolean {
    return typeof this.engine.noteOn === 'function';
  }

  /**
   * Auditions one or more pitches under a logical prefix (replacing any prior held notes for that prefix).
   * Returns `false` if the engine does not implement `noteOn` (e.g. legacy test mocks).
   */
  auditionNotes(
    busId: string,
    prefix: string,
    pitches: readonly Pitch[],
    options: AuditionOptions = {}
  ): boolean {
    if (typeof this.engine.noteOn !== 'function') {
      return false;
    }
    this.releasePrefix(busId, prefix);
    if (pitches.length === 0) {
      return true;
    }
    const groupKey = `${busId}\0${prefix}`;
    const velocity = options.velocity ?? DEFAULT_AUDITION_VELOCITY;
    const durationMs = options.durationMs ?? DEFAULT_AUDITION_MS;
    const voiceKeys: string[] = [];

    pitches.forEach((pitch, index) => {
      const voiceKey = `${prefix}:${index}`;
      voiceKeys.push(voiceKey);
      void this.engine.noteOn!(
        busId,
        voiceKey,
        pitch,
        velocity,
        options.instrumentId ? { instrumentId: options.instrumentId } : undefined
      );
    });
    this.activeByPrefix.set(groupKey, voiceKeys);

    if (durationMs > 0) {
      const timer = globalThis.setTimeout(() => {
        this.timers.delete(groupKey);
        this.releasePrefix(busId, prefix);
      }, durationMs);
      this.timers.set(groupKey, timer);
    }
    return true;
  }

  holdNote(
    busId: string,
    voiceKey: string,
    pitch: Pitch,
    options: Omit<AuditionOptions, 'durationMs'> = {}
  ): boolean {
    return this.auditionNotes(busId, voiceKey, [pitch], { ...options, durationMs: 0 });
  }

  glideNote(busId: string, voiceKey: string, pitch: Pitch, glideMs = 25): boolean {
    if (typeof this.engine.glideVoice !== 'function') {
      return false;
    }
    this.engine.glideVoice(busId, `${voiceKey}:0`, pitch, glideMs);
    return true;
  }

  releasePrefix(busId: string, prefix: string): void {
    const groupKey = `${busId}\0${prefix}`;
    const timer = this.timers.get(groupKey);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      this.timers.delete(groupKey);
    }
    const keys = this.activeByPrefix.get(groupKey);
    if (!keys) {
      return;
    }
    this.activeByPrefix.delete(groupKey);
    if (typeof this.engine.noteOff === 'function') {
      keys.forEach((voiceKey) => this.engine.noteOff!(busId, voiceKey));
    }
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      globalThis.clearTimeout(timer);
    }
    this.timers.clear();
    if (typeof this.engine.noteOff === 'function') {
      for (const [groupKey, keys] of this.activeByPrefix.entries()) {
        const busId = groupKey.split('\0')[0];
        keys.forEach((voiceKey) => this.engine.noteOff!(busId, voiceKey));
      }
    }
    this.activeByPrefix.clear();
  }
}

export function useLiveAudition(defaultBusId = PREVIEW_BUS_ID) {
  const engine = useAudioEngine();
  const controllerRef = useRef<LiveAuditionController | null>(null);
  controllerRef.current ??= new LiveAuditionController(engine);
  controllerRef.current.setEngine(engine);

  useEffect(() => {
    const controller = controllerRef.current;
    return () => controller?.dispose();
  }, []);

  return {
    audition: (prefix: string, pitches: readonly Pitch[], options?: AuditionOptions) =>
      controllerRef.current!.auditionNotes(defaultBusId, prefix, pitches, options),
    hold: (voiceKey: string, pitch: Pitch, options?: Omit<AuditionOptions, 'durationMs'>) =>
      controllerRef.current!.holdNote(defaultBusId, voiceKey, pitch, options),
    glide: (voiceKey: string, pitch: Pitch, glideMs?: number) =>
      controllerRef.current!.glideNote(defaultBusId, voiceKey, pitch, glideMs),
    release: (prefix: string) => controllerRef.current!.releasePrefix(defaultBusId, prefix),
  };
}
