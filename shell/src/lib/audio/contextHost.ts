export interface AudioContextHost {
  getContext(): AudioContext;
  peekContext(): AudioContext | null;
  resume(): Promise<void>;
  close(): Promise<void>;
}

function defaultContextFactory(): AudioContext {
  if (typeof globalThis.AudioContext !== 'function') {
    throw new Error('Web Audio AudioContext is not available in this environment.');
  }
  return new globalThis.AudioContext();
}

export function createAudioContextHost(
  factory: () => AudioContext = defaultContextFactory
): AudioContextHost {
  let ctx: AudioContext | null = null;

  const getContext = (): AudioContext => {
    if (!ctx || ctx.state === 'closed') {
      ctx = factory();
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
  };
}

export const sharedAudioContextHost = createAudioContextHost();

export function getSharedAudioContext(): AudioContext {
  return sharedAudioContextHost.getContext();
}
