/**
 * Lazy `@csound/browser` WASM host (`W-120`).
 *
 * Dynamically imports `@csound/browser` ONLY when a track actually uses a `csound` synth patch,
 * running in single-threaded `AudioWorklet` mode (`useWorker: false`, `useSAB: false`) so it
 * works on static GitHub Pages without `COOP`/`COEP` headers or `SharedArrayBuffer`.
 */
import { getCsoundPreset } from './csoundPresets';
import {
  connectWorkletToDestination,
  resolveRawAudioContext,
  type WorkletNodeLike,
} from './workletHost';

export interface CsoundInstanceLike {
  setOption?(opt: string): Promise<number>;
  compileOrc(orc: string): Promise<number>;
  setControlChannel(name: string, value: number): Promise<void>;
  inputMessage(msg: string): Promise<void>;
  start(): Promise<number>;
  stop?(): Promise<number>;
  terminateInstance?(): Promise<void>;
  getNode(): Promise<AudioNode | undefined>;
}

export interface CsoundModuleLike {
  Csound: (params?: {
    audioContext?: AudioContext | OfflineAudioContext;
    inputChannelCount?: number;
    outputChannelCount?: number;
    autoConnect?: boolean;
    useWorker?: boolean;
    useSAB?: boolean;
  }) => Promise<CsoundInstanceLike>;
}

export interface CsoundVoiceParams {
  presetId: string;
  orc?: string;
  k1: number;
  k2: number;
  k3: number;
  k4: number;
}

export interface CreateCsoundVoiceOptions {
  context: unknown;
  destination: unknown;
  initialParams: CsoundVoiceParams;
  loadCsound?: () => Promise<CsoundModuleLike>;
  onError?: (detail: string) => void;
}

export interface CsoundVoiceHandle {
  readonly ready: Promise<void>;
  readonly tailSeconds: number;
  triggerAttackRelease(freqHz: number, durationSec: number, time?: number, velocity?: number): void;
  noteOn(id: string, freqHz: number, velocity?: number, atTime?: number): void;
  noteOff(id: string, atTime?: number): void;
  updateParams(params: CsoundVoiceParams): void;
  releaseAll(): void;
  cancelFuture(): void;
  dispose(): void;
}

function extractRawContext(context: unknown): BaseAudioContext | null {
  const fromTone = resolveRawAudioContext(context);
  if (fromTone) {
    return fromTone;
  }
  if (!context || typeof context !== 'object') {
    return null;
  }
  const maybe = (context as { rawContext?: unknown }).rawContext ?? context;
  if (
    maybe &&
    typeof maybe === 'object' &&
    typeof (maybe as { sampleRate?: unknown }).sampleRate === 'number'
  ) {
    return maybe as BaseAudioContext;
  }
  return null;
}

function resolveOrc(params: CsoundVoiceParams, sampleRate: number): string {
  const base =
    typeof params.orc === 'string' && params.orc.trim().length > 0
      ? params.orc
      : getCsoundPreset(params.presetId).orc;
  // Align `sr = ...` header line with the active AudioContext/OfflineAudioContext sample rate.
  return base.replace(/^\s*sr\s*=\s*\d+/m, `sr = ${Math.round(sampleRate)}`);
}

const defaultLoadCsound = (): Promise<CsoundModuleLike> =>
  import('@csound/browser/dist/csound.js') as unknown as Promise<CsoundModuleLike>;

export function createCsoundVoice(options: CreateCsoundVoiceOptions): CsoundVoiceHandle {
  const { context, destination, initialParams, onError } = options;
  const loader = options.loadCsound ?? defaultLoadCsound;
  const rawCtx = extractRawContext(context);
  const sampleRate = rawCtx?.sampleRate ?? 48000;

  let csound: CsoundInstanceLike | null = null;
  let audioNode: AudioNode | null = null;
  let disposed = false;
  let currentOrc = resolveOrc(initialParams, sampleRate);
  let currentK: [number, number, number, number] = [
    initialParams.k1,
    initialParams.k2,
    initialParams.k3,
    initialParams.k4,
  ];
  const pendingScore: string[] = [];
  const heldSlots = new Map<string, number>();
  let nextSlot = 1;
  const activeTriggered = new Map<number, { startAudioTime: number; endAudioTime: number }>();
  let nextTriggerSlot = 101;

  const sendScore = (msg: string): void => {
    if (disposed) {
      return;
    }
    if (csound) {
      void csound.inputMessage(msg).catch(() => {});
      return;
    }
    pendingScore.push(msg);
    if (pendingScore.length > 256) {
      pendingScore.shift();
    }
  };

  const applyChannels = (
    inst: CsoundInstanceLike,
    k: readonly [number, number, number, number]
  ) => {
    void inst.setControlChannel('k1', k[0]).catch(() => {});
    void inst.setControlChannel('k2', k[1]).catch(() => {});
    void inst.setControlChannel('k3', k[2]).catch(() => {});
    void inst.setControlChannel('k4', k[3]).catch(() => {});
  };

  const ready = (async () => {
    if (!rawCtx) {
      return;
    }
    try {
      const mod = await loader();
      if (disposed) {
        return;
      }
      const inst = await mod.Csound({
        audioContext: rawCtx as AudioContext | OfflineAudioContext,
        inputChannelCount: 0,
        outputChannelCount: 2,
        autoConnect: false,
        useWorker: false,
        useSAB: false,
      });
      if (disposed) {
        await inst.terminateInstance?.();
        return;
      }
      await inst.setOption?.('-odac');
      await inst.compileOrc(currentOrc);
      applyChannels(inst, currentK);
      await inst.start();
      const node = await inst.getNode();
      if (disposed) {
        await inst.stop?.();
        await inst.terminateInstance?.();
        return;
      }
      if (node) {
        audioNode = node;
        connectWorkletToDestination(node as unknown as WorkletNodeLike, destination);
      }
      csound = inst;
      for (const msg of pendingScore.splice(0)) {
        await inst.inputMessage(msg);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      onError?.(detail);
    }
  })();

  return {
    ready,
    tailSeconds: 2.0,
    triggerAttackRelease(freqHz, durationSec, time, velocity = 0.8) {
      const now = rawCtx?.currentTime ?? 0;
      const delay = time !== undefined ? Math.max(0, time - now) : 0;
      const dur = Math.max(0.02, durationSec);
      const hz = Math.max(16, Math.min(20000, freqHz));
      const vel = Math.max(0.01, Math.min(1, velocity));
      for (const [oldSlot, info] of activeTriggered.entries()) {
        if (info.endAudioTime < now - 0.1) {
          activeTriggered.delete(oldSlot);
        }
      }
      const slot = nextTriggerSlot;
      nextTriggerSlot = nextTriggerSlot >= 999 ? 101 : nextTriggerSlot + 1;
      const startAudioTime = time !== undefined ? Math.max(now, time) : now;
      activeTriggered.set(slot, { startAudioTime, endAudioTime: startAudioTime + dur });
      sendScore(
        `i 1.${slot} ${delay.toFixed(4)} ${dur.toFixed(4)} ${hz.toFixed(4)} ${vel.toFixed(4)}`
      );
    },
    noteOn(id, freqHz, velocity = 0.8, atTime) {
      const prevSlot = heldSlots.get(id);
      if (prevSlot !== undefined) {
        sendScore(`i -1.${String(prevSlot).padStart(2, '0')} 0 0`);
      }
      const slot = nextSlot;
      nextSlot = nextSlot >= 98 ? 1 : nextSlot + 1;
      heldSlots.set(id, slot);
      const now = rawCtx?.currentTime ?? 0;
      const delay = atTime !== undefined ? Math.max(0, atTime - now) : 0;
      const hz = Math.max(16, Math.min(20000, freqHz));
      const vel = Math.max(0.01, Math.min(1, velocity));
      sendScore(
        `i 1.${String(slot).padStart(2, '0')} ${delay.toFixed(4)} -1 ${hz.toFixed(4)} ${vel.toFixed(4)}`
      );
    },
    noteOff(id, atTime) {
      const slot = heldSlots.get(id);
      if (slot === undefined) {
        return;
      }
      heldSlots.delete(id);
      const now = rawCtx?.currentTime ?? 0;
      const delay = atTime !== undefined ? Math.max(0, atTime - now) : 0;
      sendScore(`i -1.${String(slot).padStart(2, '0')} ${delay.toFixed(4)} 0`);
    },
    updateParams(params) {
      currentK = [params.k1, params.k2, params.k3, params.k4];
      const nextOrc = resolveOrc(params, sampleRate);
      const orcChanged = nextOrc !== currentOrc;
      currentOrc = nextOrc;
      if (csound) {
        applyChannels(csound, currentK);
        if (orcChanged) {
          void csound.compileOrc(currentOrc).catch((err) => {
            onError?.(err instanceof Error ? err.message : String(err));
          });
        }
      }
    },
    releaseAll() {
      const now = rawCtx?.currentTime ?? 0;
      for (const slot of heldSlots.values()) {
        sendScore(`i -1.${String(slot).padStart(2, '0')} 0 0`);
      }
      heldSlots.clear();
      for (const [slot, info] of activeTriggered.entries()) {
        if (info.endAudioTime > now) {
          const offDelay =
            info.startAudioTime > now ? Math.max(0, info.startAudioTime - now) + 0.005 : 0;
          sendScore(`i -1.${slot} ${offDelay.toFixed(4)} 0`);
        }
      }
      activeTriggered.clear();
    },
    cancelFuture() {
      pendingScore.length = 0;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      pendingScore.length = 0;
      heldSlots.clear();
      activeTriggered.clear();
      try {
        audioNode?.disconnect();
      } catch {
        // Ignore disconnect errors on torn-down contexts.
      }
      audioNode = null;
      const inst = csound;
      csound = null;
      if (inst) {
        void inst.stop?.().catch(() => {});
        void inst.terminateInstance?.().catch(() => {});
      }
    },
  };
}
