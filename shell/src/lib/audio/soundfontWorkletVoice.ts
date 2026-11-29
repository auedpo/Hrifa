/**
 * Main-thread real-time SoundFont `AudioWorklet` voice host (`W-114`).
 * Manages module registration, raw SF2 `ArrayBuffer` transfer, microtonal `Float64` Hz playback,
 * scheduled lookahead `triggerAttackRelease`, live `noteOn`/`noteOff`/`glide`, and fault routing.
 */
import { soundfontRawBuffer, soundfontVoice, type SoundfontPatch } from './soundfontLibrary';
import {
  connectWorkletToDestination,
  createWorkletNode,
  ensureWorkletModule,
  supportsAudioWorklet,
  type WorkletHostDeps,
  type WorkletNodeLike,
} from './workletHost';
import type { SoundfontWorkletMessage } from './worklets/soundfont.worklet';
import soundfontWorkletUrl from './worklets/soundfont.worklet.ts?worker&url';

export const SOUNDFONT_WORKLET_KEY = 'hrifa-soundfont';
export const SOUNDFONT_WORKLET_PROCESSOR = 'hrifa-soundfont-processor';

const BEND_RANGE_CENTS = 200;
const BEND_CENTER = 8192;

/** Converts an exact `Float64` frequency in Hz to nearest MIDI note + 14-bit pitch-bend wheel value. */
export function hzToSoundfontMidiBend(hz: number): {
  note: number;
  bendCents: number;
  bendWheel: number;
} {
  const safeHz = Number.isFinite(hz) && hz > 0 ? hz : 261.6255653005986;
  const midi = 69 + 12 * Math.log2(safeHz / 440);
  const note = Math.max(0, Math.min(127, Math.round(midi)));
  const bendCents = Math.max(-BEND_RANGE_CENTS, Math.min(BEND_RANGE_CENTS, (midi - note) * 100));
  const bendWheel = Math.max(
    0,
    Math.min(16383, BEND_CENTER + Math.round((bendCents / BEND_RANGE_CENTS) * BEND_CENTER))
  );
  return { note, bendCents, bendWheel };
}

export interface SoundfontWorkletVoiceOptions {
  context: BaseAudioContext;
  destination: unknown;
  tone?: unknown;
  onError?: (message: string, detail?: string) => void;
  workletUrl?: string;
  hostDeps?: WorkletHostDeps;
}

/**
 * Per-channel real-time SoundFont `AudioWorklet` voice compatible with `Voice` + live `noteOn`/`glide`.
 */
export class SoundfontWorkletVoice {
  readonly tailSeconds = 2;
  private readonly loadedBanks = new Set<string>();
  private readonly scheduledKeysByHz = new Map<number, string[]>();
  private noteSeq = 0;
  private disposed = false;

  constructor(
    private readonly node: WorkletNodeLike,
    private readonly onError?: (message: string, detail?: string) => void
  ) {
    this.node.port.onmessage = (event: MessageEvent<{ type?: string; message?: string }>) => {
      if (event.data?.type === 'error') {
        this.onError?.('SoundFont worklet error', event.data.message);
      }
    };
  }

  /** Transfers the raw SF2 buffer to the worklet once per `fileId`. */
  ensureBankLoaded(fileId: string, rawBuffer?: ArrayBuffer): boolean {
    if (this.disposed) {
      return false;
    }
    if (this.loadedBanks.has(fileId)) {
      return true;
    }
    const buffer = rawBuffer ?? soundfontRawBuffer(fileId);
    if (!buffer) {
      return false;
    }
    this.loadedBanks.add(fileId);
    const msg: SoundfontWorkletMessage = { type: 'load-bank', fileId, buffer };
    this.node.port.postMessage(msg, [buffer]);
    return true;
  }

  noteOn(
    voiceKey: string,
    fileId: string,
    patch: SoundfontPatch,
    hz: number,
    velocity: number,
    atTime?: number,
    rawBuffer?: ArrayBuffer
  ): void {
    if (this.disposed) {
      return;
    }
    if (!this.ensureBankLoaded(fileId, rawBuffer)) {
      return;
    }
    const msg: SoundfontWorkletMessage = {
      type: 'note-on',
      voiceKey,
      patch,
      hz,
      velocity,
      ...(atTime !== undefined ? { atTime } : {}),
    };
    this.node.port.postMessage(msg);
  }

  noteOff(voiceKey: string, atTime?: number): void {
    if (this.disposed) {
      return;
    }
    const msg: SoundfontWorkletMessage = {
      type: 'note-off',
      voiceKey,
      ...(atTime !== undefined ? { atTime } : {}),
    };
    this.node.port.postMessage(msg);
  }

  glide(voiceKey: string, hz: number): void {
    if (this.disposed) {
      return;
    }
    const msg: SoundfontWorkletMessage = { type: 'glide', voiceKey, hz };
    this.node.port.postMessage(msg);
  }

  /** Creates a `Voice`-compatible adapter bound to a specific `sf2:` instrument id. */
  bindInstrument(instrumentId: string) {
    return {
      tailSeconds: this.tailSeconds,
      triggerAttackRelease: (
        hz: number,
        durationSeconds: number,
        time: number,
        velocity: number
      ) => {
        const resolved = soundfontVoice(instrumentId);
        if (!resolved) {
          return;
        }
        const key = `sched:${++this.noteSeq}`;
        const list = this.scheduledKeysByHz.get(hz) ?? [];
        list.push(key);
        this.scheduledKeysByHz.set(hz, list);
        this.noteOn(key, resolved.fileId, resolved.patch, hz, velocity, time);
        this.noteOff(key, time + Math.max(0.01, durationSeconds));
      },
      releaseNote: (hz: number, time?: number) => {
        const list = this.scheduledKeysByHz.get(hz);
        const key = list?.shift();
        if (key) {
          if (list && list.length === 0) {
            this.scheduledKeysByHz.delete(hz);
          }
          this.noteOff(key, time);
        }
      },
      cancelFuture: (afterTime: number) => {
        this.cancelFuture(afterTime);
      },
      releaseAll: () => {
        this.releaseAll();
      },
      dispose: () => {
        this.dispose();
      },
    };
  }

  cancelFuture(afterTime: number): void {
    if (this.disposed) {
      return;
    }
    this.node.port.postMessage({
      type: 'cancel-future',
      afterTime,
    } satisfies SoundfontWorkletMessage);
  }

  releaseAll(): void {
    if (this.disposed) {
      return;
    }
    this.scheduledKeysByHz.clear();
    this.node.port.postMessage({ type: 'release-all' } satisfies SoundfontWorkletMessage);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.releaseAll();
    this.disposed = true;
    try {
      this.node.disconnect();
    } catch {
      // Ignore disconnect errors on already-detached nodes.
    }
  }
}

/**
 * Lazily registers the SoundFont `AudioWorklet` module on `options.context`, constructs a stereo
 * `AudioWorkletNode`, connects it to `options.destination`, and returns a `SoundfontWorkletVoice`.
 * Returns `null` when `AudioWorklet` is unavailable (caller can fall back to `renderSoundfont`).
 */
export async function createSoundfontWorkletVoice(
  options: SoundfontWorkletVoiceOptions
): Promise<SoundfontWorkletVoice | null> {
  if (!options.hostDeps && !supportsAudioWorklet(options.context)) {
    return null;
  }
  try {
    await ensureWorkletModule(
      options.context,
      SOUNDFONT_WORKLET_KEY,
      options.workletUrl ?? soundfontWorkletUrl,
      options.hostDeps
    );
    const node = createWorkletNode(
      options.context,
      SOUNDFONT_WORKLET_PROCESSOR,
      {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      },
      options.onError,
      options.hostDeps
    );
    connectWorkletToDestination(node, options.destination, options.tone);
    return new SoundfontWorkletVoice(node, options.onError);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    options.onError?.('Failed to initialize SoundFont AudioWorklet', detail);
    return null;
  }
}
