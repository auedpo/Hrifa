import {
  connectWorkletToDestination,
  createWorkletNode,
  ensureWorkletModule,
  resolveRawAudioContext,
  supportsAudioWorklet,
  type WorkletHostDeps,
  type WorkletNodeLike,
} from './workletHost';
/**
 * Shared host wrapper for custom `AudioWorklet` synthesizers (`modal`, `waveguide`, and
 * M2c `granular`) (`W-117`).
 *
 * Mounts the worklet asynchronously on the shared `BaseAudioContext`, buffers messages
 * posted before registration completes, and exposes a synchronous voice handle compatible
 * with `ToneAudioEngine`, `RollingScheduler`, and `OfflineAudioContext` bounce.
 */
import granularWorkletUrl from './worklets/granular.worklet.ts?worker&url';
import modalWorkletUrl from './worklets/modal.worklet.ts?worker&url';
import waveguideWorkletUrl from './worklets/waveguide.worklet.ts?worker&url';

export type WorkletSynthKind = 'modal' | 'waveguide' | 'granular';

export interface WorkletSynthSpec {
  moduleKey: string;
  processorName: string;
  url: string;
}

const SYNTH_WORKLET_CATALOG: Record<WorkletSynthKind, WorkletSynthSpec> = {
  modal: {
    moduleKey: 'hrifa-synth-modal',
    processorName: 'hrifa-modal-synth-processor',
    url: modalWorkletUrl,
  },
  waveguide: {
    moduleKey: 'hrifa-synth-waveguide',
    processorName: 'hrifa-waveguide-synth-processor',
    url: waveguideWorkletUrl,
  },
  granular: {
    moduleKey: 'hrifa-synth-granular',
    processorName: 'hrifa-granular-synth-processor',
    url: granularWorkletUrl,
  },
};

export function getWorkletSynthSpec(kind: WorkletSynthKind): WorkletSynthSpec {
  return SYNTH_WORKLET_CATALOG[kind];
}

export interface WorkletSynthVoiceHandle {
  readonly kind: WorkletSynthKind;
  readonly ready: Promise<void>;
  readonly tailSeconds: number;
  triggerAttackRelease(freqHz: number, durationSec: number, time?: number, velocity?: number): void;
  noteOn(id: string, freqHz: number, velocity?: number, atTime?: number): void;
  noteOff(id: string, atTime?: number): void;
  glide(id: string, targetHz: number, glideSeconds: number, atTime?: number): void;
  updateParams(params: Record<string, unknown>): void;
  postBuffer(left: Float32Array, right: Float32Array | undefined, sampleRate: number): void;
  releaseAll(): void;
  cancelFuture(now?: number): void;
  dispose(): void;
}

export interface CreateWorkletSynthVoiceOptions {
  kind: WorkletSynthKind;
  context: unknown;
  destination: unknown;
  initialParams: Record<string, unknown>;
  tailSeconds?: number;
  deps?: WorkletHostDeps;
  onError?: (kind: WorkletSynthKind, detail: string) => void;
}

function extractRawContext(context: unknown): BaseAudioContext | null {
  const fromTone = resolveRawAudioContext(context);
  if (fromTone) {
    return fromTone;
  }
  if (!context || typeof context !== 'object') {
    return null;
  }
  const maybeWrapped = (context as { rawContext?: unknown }).rawContext ?? context;
  if (
    maybeWrapped &&
    typeof maybeWrapped === 'object' &&
    typeof (maybeWrapped as { sampleRate?: unknown }).sampleRate === 'number'
  ) {
    return maybeWrapped as BaseAudioContext;
  }
  return null;
}

export function createWorkletSynthVoice(
  options: CreateWorkletSynthVoiceOptions
): WorkletSynthVoiceHandle {
  const { kind, context, destination, initialParams, deps, onError } = options;
  const spec = SYNTH_WORKLET_CATALOG[kind];
  let node: WorkletNodeLike | null = null;
  let disposed = false;
  let triggerCounter = 0;
  const pendingMessages: unknown[] = [{ type: 'patch', params: initialParams }];

  const post = (msg: unknown): void => {
    if (disposed) {
      return;
    }
    if (node) {
      try {
        node.port.postMessage(msg);
      } catch {
        // Ignore closed-port races during disposal.
      }
      return;
    }
    pendingMessages.push(msg);
    if (pendingMessages.length > 256) {
      pendingMessages.shift();
    }
  };

  const rawCtx = extractRawContext(context);
  const ready = (async () => {
    if (!rawCtx || (!deps?.createNode && !supportsAudioWorklet(rawCtx))) {
      return;
    }
    try {
      await ensureWorkletModule(rawCtx, spec.moduleKey, spec.url, deps);
      if (disposed) {
        return;
      }
      const created = createWorkletNode(
        rawCtx,
        spec.processorName,
        {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        },
        (msg, detail) => {
          onError?.(kind, detail ?? msg);
        },
        deps
      );
      created.onprocessorerror = () => {
        onError?.(kind, `Worklet synth "${kind}" threw a processorerror`);
      };
      connectWorkletToDestination(created, destination);
      node = created;
      for (const msg of pendingMessages.splice(0)) {
        created.port.postMessage(msg);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      onError?.(kind, detail);
    }
  })();

  return {
    kind,
    ready,
    tailSeconds: options.tailSeconds ?? 1.5,
    triggerAttackRelease(freqHz, durationSec, time, velocity = 0.8) {
      triggerCounter += 1;
      post({
        type: 'trigger',
        id: `t-${triggerCounter}`,
        freqHz,
        durationSec,
        velocity,
        atTime: time,
      });
    },
    noteOn(id, freqHz, velocity = 0.8, atTime) {
      post({ type: 'noteOn', id, freqHz, velocity, atTime });
    },
    noteOff(id, atTime) {
      post({ type: 'noteOff', id, atTime });
    },
    glide(id, targetHz, glideSeconds, atTime) {
      post({ type: 'glide', id, targetHz, glideSeconds, atTime });
    },
    updateParams(params) {
      post({ type: 'patch', params });
    },
    postBuffer(left, right, sampleRate) {
      post({
        type: 'buffer',
        left: new Float32Array(left),
        right: right ? new Float32Array(right) : undefined,
        sampleRate,
      });
    },
    releaseAll() {
      post({ type: 'stopAll' });
    },
    cancelFuture(now) {
      const afterTime = now ?? rawCtx?.currentTime ?? 0;
      post({ type: 'cancelFuture', afterTime });
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      pendingMessages.length = 0;
      if (node) {
        try {
          node.port.postMessage({ type: 'stopAll' });
          node.disconnect();
        } catch {
          // Ignore disconnect errors on torn-down contexts.
        }
        node = null;
      }
    },
  };
}
