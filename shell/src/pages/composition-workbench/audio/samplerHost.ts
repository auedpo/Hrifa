import type { Gain } from 'tone';
import { pitchToMidicents } from '../../../lib/pitch-output/pitch';
import { addDuration, musicalPositionToSeconds } from '../musicalTime';
import { clampGain } from './audioGraph';
import {
  beginAudioLoad,
  recordAudioTelemetryEvent,
  updateAudioLoadProgress,
} from './audioTelemetryStore';
import type { Voice } from './channelVoiceFactory';
import { instrumentDefinition, type SampledInstrumentDefinition } from './instrumentRegistry';
import { soundfontVoice } from './soundfontLibrary';
import type { SoundfontNote } from './soundfontSynth';
import type {
  InstrumentId,
  PerformanceEvent,
  PerformancePlan,
  SecondsPerformancePlan,
} from './types';

export type ToneModule = typeof import('tone');
export type SamplerModule = typeof import('smplr');
export type SoundfontRenderer = typeof import('./soundfontSynth');

/** Longest release a sampled voice is allowed to ring (the sampled players clamp their releases to this). */
export const SAMPLED_TAIL_SECONDS = 4.5;

/** The part of a `smplr` instrument the engine uses. */
export interface SampleVoice {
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

export interface SampledEntry {
  out: Gain;
  instrument: SampleVoice;
  /** The node `out` currently feeds. */
  bus?: Gain;
}

export interface SoundfontPlayback {
  busId: string;
  buffer: AudioBuffer;
  /** Length of the rendered audio, which includes the notes' release tails. */
  seconds: number;
}

/** A SoundFont note is rendered ahead of time rather than triggered on a voice. */
export const isSoundfontEvent = (event: PerformanceEvent): boolean =>
  instrumentDefinition(event.instrumentId).kind === 'soundfont';

export function isSecondsPlan(plan: PerformancePlan): plan is SecondsPerformancePlan {
  return plan.timebase.kind === 'seconds';
}

export function createAbortError(message = 'Playback aborted.'): Error {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, 'AbortError');
  }
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

/**
 * Owns lazy `smplr` instrument downloads/caching and ahead-of-time SoundFont buffer rendering
 * with `AbortSignal` cancellation and `audioTelemetryStore` progress updates (`W-112`, `W-113`).
 */
export class SamplerHost {
  private smplr?: SamplerModule;
  private sampled = new Map<InstrumentId, SampledEntry>();
  private loadSeq = 0;

  constructor(
    private readonly loadSampler: () => Promise<SamplerModule>,
    private readonly loadSoundfontRenderer: () => Promise<SoundfontRenderer>
  ) {}

  getSampledEntry(id: InstrumentId): SampledEntry | undefined {
    return this.sampled.get(id);
  }

  /** Creates a `Voice` adapter pointing `entry.out` at `destination`. */
  createSampledVoice(entry: SampledEntry, destination: Gain, reconnectOnTrigger: boolean): Voice {
    if (entry.bus !== destination) {
      entry.out.disconnect();
      entry.out.connect(destination);
      entry.bus = destination;
    }
    return {
      triggerAttackRelease: (frequency, durationSeconds, time, velocity) => {
        if (reconnectOnTrigger && entry.bus !== destination) {
          entry.out.disconnect();
          entry.out.connect(destination);
          entry.bus = destination;
        }
        const midi = 69 + 12 * Math.log2(frequency / 440);
        const note = Math.round(midi);
        entry.instrument.start({
          note,
          detune: (midi - note) * 100,
          time,
          duration: durationSeconds,
          velocity: Math.round(clampGain(velocity) * 127),
        });
      },
      // only stop and unplug while this caller still owns the output; a later session may have taken it
      releaseAll: () => {
        if (entry.bus === destination) {
          entry.instrument.stop();
        }
      },
      dispose: () => {
        if (entry.bus === destination) {
          entry.out.disconnect();
          entry.bus = undefined;
        }
      },
      tailSeconds: SAMPLED_TAIL_SECONDS,
    };
  }

  async loadSampledVoice(
    tone: ToneModule,
    id: InstrumentId,
    definition: SampledInstrumentDefinition,
    signal?: AbortSignal
  ): Promise<SampledEntry> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    this.smplr ??= await raceWithAbort(this.loadSampler(), signal);
    if (signal?.aborted) {
      throw createAbortError();
    }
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
    const finishLoad = beginAudioLoad(
      `smplr:${++this.loadSeq}:${id}`,
      `Loading ${definition.label}…`,
      null
    );
    const activeEntry = entry;
    const guardedReady = activeEntry.instrument.ready.catch((error) => {
      // a failed download must not leave a dead instrument cached: the next play tries again
      if (this.sampled.get(id) === activeEntry) {
        this.sampled.delete(id);
        activeEntry.out.dispose();
      }
      recordAudioTelemetryEvent(
        'load-error',
        `Failed to load ${definition.label}`,
        error instanceof Error ? error.message : String(error)
      );
      throw error;
    });
    try {
      await raceWithAbort(guardedReady, signal);
    } finally {
      finishLoad();
    }
    return entry;
  }

  /** Download (once) every sampled instrument the plan uses, so scheduling never waits on the network. */
  async loadSampledVoices(tone: ToneModule, plan: PerformancePlan, signal?: AbortSignal) {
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
        this.loadSampledVoice(
          tone,
          id,
          instrumentDefinition(id) as SampledInstrumentDefinition,
          signal
        )
      )
    );
  }

  /**
   * Render every SoundFont note of the plan to audio, one buffer per bus. The synthesizer runs ahead of
   * playback, so this finishes before the session is created and scheduling never waits on it.
   */
  async renderSoundfontEvents(
    tone: ToneModule,
    plan: PerformancePlan,
    signal?: AbortSignal
  ): Promise<SoundfontPlayback[]> {
    const events = plan.events.filter(isSoundfontEvent);
    if (!events.length) {
      return [];
    }
    if (signal?.aborted) {
      throw createAbortError();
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
    const loadId = `sf2:${++this.loadSeq}:${plan.sourceId}`;
    const finishLoad = beginAudioLoad(loadId, 'Rendering SoundFont…', 0);
    try {
      const renderer = await raceWithAbort(this.loadSoundfontRenderer(), signal);
      if (signal?.aborted) {
        throw createAbortError();
      }
      const context = tone.getContext();
      const sampleRate = context.sampleRate;
      const groupList = [...groups.values()];
      const ratios = Array.from({ length: groupList.length }, () => 0);
      return await Promise.all(
        groupList.map(async (group, idx) => {
          const rendered = await renderer.renderSoundfont({
            bank: group.voice.bank,
            notes: group.notes,
            sampleRate,
            signal,
            onProgress: ({ ratio }) => {
              ratios[idx] = ratio;
              const sum = ratios.reduce((acc, value) => acc + value, 0);
              updateAudioLoadProgress(loadId, sum / ratios.length);
            },
          });
          if (signal?.aborted) {
            throw createAbortError();
          }
          const buffer = context.rawContext.createBuffer(2, rendered.left.length, sampleRate);
          buffer.getChannelData(0).set(rendered.left);
          buffer.getChannelData(1).set(rendered.right);
          return { busId: group.busId, buffer, seconds: rendered.left.length / sampleRate };
        })
      );
    } finally {
      finishLoad();
    }
  }

  dispose(): void {
    this.sampled.forEach((entry) => {
      entry.instrument.stop();
      entry.out.dispose();
    });
    this.sampled.clear();
  }
}
