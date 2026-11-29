interface SinkCapableAudioContext extends AudioContext {
  sinkId?: string | { type: 'none' };
  setSinkId?: (sinkId: string) => Promise<void>;
}

export interface AudioContextHost {
  getContext(): AudioContext;
  peekContext(): AudioContext | null;
  resume(): Promise<void>;
  close(): Promise<void>;
  onStateChange(listener: (state: AudioContextState) => void): () => void;
  supportsSinkId(): boolean;
  getSinkId(): string;
  setSinkId(sinkId: string): Promise<boolean>;
}

function defaultContextFactory(): AudioContext {
  if (typeof globalThis.AudioContext !== 'function') {
    throw new Error('Web Audio AudioContext is not available in this environment.');
  }
  try {
    return new globalThis.AudioContext({ latencyHint: 'balanced' });
  } catch {
    return new globalThis.AudioContext();
  }
}

export function createAudioContextHost(
  factory: () => AudioContext = defaultContextFactory
): AudioContextHost {
  let ctx: AudioContext | null = null;
  let preferredSinkId = '';
  const observed = new WeakSet<AudioContext>();
  const stateListeners = new Set<(state: AudioContextState) => void>();

  const attachStateListener = (instance: AudioContext) => {
    if (observed.has(instance) || typeof instance.addEventListener !== 'function') {
      return;
    }
    observed.add(instance);
    instance.addEventListener('statechange', () => {
      const nextState = instance.state;
      stateListeners.forEach((listener) => listener(nextState));
    });
  };

  const supportsSinkId = (): boolean => {
    if (ctx && ctx.state !== 'closed') {
      return typeof (ctx as SinkCapableAudioContext).setSinkId === 'function';
    }
    return (
      typeof globalThis.AudioContext === 'function' &&
      typeof (globalThis.AudioContext.prototype as SinkCapableAudioContext | undefined)
        ?.setSinkId === 'function'
    );
  };

  const getContext = (): AudioContext => {
    if (!ctx || ctx.state === 'closed') {
      ctx = factory();
      attachStateListener(ctx);
      const setSink = (ctx as SinkCapableAudioContext).setSinkId;
      if (preferredSinkId !== '' && typeof setSink === 'function') {
        void setSink.call(ctx, preferredSinkId).catch(() => undefined);
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    return ctx;
  };

  return {
    getContext,
    peekContext(): AudioContext | null {
      return ctx && ctx.state !== 'closed' ? ctx : null;
    },
    async resume(): Promise<void> {
      const current = ctx;
      if (current && current.state === 'suspended') {
        await current.resume();
      }
    },
    async close(): Promise<void> {
      const current = ctx;
      ctx = null;
      if (current && current.state !== 'closed') {
        await current.close();
      }
    },
    onStateChange(listener: (state: AudioContextState) => void): () => void {
      stateListeners.add(listener);
      return () => {
        stateListeners.delete(listener);
      };
    },
    supportsSinkId,
    getSinkId(): string {
      if (ctx && ctx.state !== 'closed') {
        const raw = (ctx as SinkCapableAudioContext).sinkId;
        if (typeof raw === 'string') {
          return raw;
        }
      }
      return preferredSinkId;
    },
    async setSinkId(sinkId: string): Promise<boolean> {
      preferredSinkId = sinkId;
      if (ctx && ctx.state !== 'closed') {
        const fn = (ctx as SinkCapableAudioContext).setSinkId;
        if (typeof fn !== 'function') {
          return false;
        }
        await fn.call(ctx, sinkId);
        return true;
      }
      return supportsSinkId();
    },
  };
}

export const sharedAudioContextHost = createAudioContextHost();

export function getSharedAudioContext(): AudioContext {
  return sharedAudioContextHost.getContext();
}

export function onAudioContextStateChange(
  listener: (state: AudioContextState) => void
): () => void {
  return sharedAudioContextHost.onStateChange(listener);
}

export function supportsAudioSinkId(): boolean {
  return sharedAudioContextHost.supportsSinkId();
}

export function getAudioSinkId(): string {
  return sharedAudioContextHost.getSinkId();
}

export function setAudioSinkId(sinkId: string): Promise<boolean> {
  return sharedAudioContextHost.setSinkId(sinkId);
}

/**
 * Binds Tone.js to `sharedAudioContextHost`'s single app-wide `AudioContext` so every page and
 * preview shares one audio clock and hardware output node without multiplying active contexts.
 */
export function bindToneToSharedContext(tone: unknown): boolean {
  if (typeof globalThis.AudioContext !== 'function' || typeof tone !== 'object' || tone === null) {
    return false;
  }
  const toneCtx = tone as {
    Context?: new (ctx: AudioContext) => unknown;
    setContext?: (ctx: unknown) => void;
  };
  if (typeof toneCtx.Context !== 'function' || typeof toneCtx.setContext !== 'function') {
    return false;
  }
  try {
    const raw = sharedAudioContextHost.getContext();
    toneCtx.setContext(new toneCtx.Context(raw));
    return true;
  } catch {
    return false;
  }
}

export interface OfflineToneContextLike {
  readonly rawContext?: unknown;
  render(): Promise<{ numberOfChannels: number; getChannelData(channel: number): Float32Array }>;
}

/**
 * Runs an async offline render callback with Tone.js temporarily bound to a fresh
 * `Tone.OfflineContext`, always restoring the previous live Tone context in `finally` (`W-102`, `W-119`).
 */
export async function withOfflineToneContext<T>(
  tone: unknown,
  channels: number,
  durationSeconds: number,
  sampleRate: number,
  fn: (offlineCtx: OfflineToneContextLike) => Promise<T>
): Promise<T> {
  const toneApi = tone as {
    OfflineContext: new (...args: unknown[]) => OfflineToneContextLike;
    getContext: () => unknown;
    setContext: (ctx: unknown) => void;
  };
  const prevContext = toneApi.getContext();
  // Prefer a native browser OfflineAudioContext when available so AudioWorklet.addModule()
  // uses native ES module resolution instead of standardized-audio-context's Blob wrapper,
  // which rejects worklet `import { ... }` statements in Vite dev mode.
  let offlineCtx: OfflineToneContextLike;
  if (typeof globalThis.OfflineAudioContext === 'function') {
    const frameCount = Math.max(1, Math.ceil(durationSeconds * sampleRate));
    const nativeOffline = new globalThis.OfflineAudioContext(channels, frameCount, sampleRate);
    offlineCtx = new toneApi.OfflineContext(nativeOffline);
  } else {
    offlineCtx = new toneApi.OfflineContext(channels, durationSeconds, sampleRate);
  }
  toneApi.setContext(offlineCtx);
  try {
    return await fn(offlineCtx);
  } finally {
    toneApi.setContext(prevContext);
  }
}
