import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindToneToSharedContext,
  createAudioContextHost,
  sharedAudioContextHost,
  withOfflineToneContext,
} from './contextHost';

function fakeAudioContext(initialState: AudioContextState = 'running') {
  let state: AudioContextState = initialState;
  const listeners = new Set<() => void>();
  const resume = vi.fn(async () => {
    state = 'running';
    listeners.forEach((fn) => fn());
  });
  const close = vi.fn(async () => {
    state = 'closed';
    listeners.forEach((fn) => fn());
  });
  return {
    ctx: {
      get state() {
        return state;
      },
      addEventListener(event: string, listener: () => void) {
        if (event === 'statechange') {
          listeners.add(listener);
        }
      },
      resume,
      close,
    } as unknown as AudioContext,
    setState(next: AudioContextState) {
      state = next;
      listeners.forEach((fn) => fn());
    },
    resume,
    close,
  };
}

afterEach(async () => {
  await sharedAudioContextHost.close();
  vi.unstubAllGlobals();
});

describe('createAudioContextHost', () => {
  it('lazily creates one context and resumes when suspended', async () => {
    const first = fakeAudioContext('suspended');
    const factory = vi.fn(() => first.ctx);
    const host = createAudioContextHost(factory);

    expect(factory).not.toHaveBeenCalled();
    expect(host.peekContext()).toBeNull();

    const got1 = host.getContext();
    expect(got1).toBe(first.ctx);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(first.resume).toHaveBeenCalledTimes(1);
    expect(host.peekContext()).toBe(first.ctx);

    const got2 = host.getContext();
    expect(got2).toBe(first.ctx);
    expect(factory).toHaveBeenCalledTimes(1);

    first.setState('suspended');
    await host.resume();
    expect(first.resume).toHaveBeenCalledTimes(2);
  });

  it('creates a fresh context after close() or external closed state', async () => {
    const first = fakeAudioContext('running');
    const second = fakeAudioContext('running');
    const third = fakeAudioContext('running');
    const factory = vi
      .fn<() => AudioContext>()
      .mockReturnValueOnce(first.ctx)
      .mockReturnValueOnce(second.ctx)
      .mockReturnValueOnce(third.ctx);

    const host = createAudioContextHost(factory);
    expect(host.getContext()).toBe(first.ctx);

    await host.close();
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(host.peekContext()).toBeNull();

    expect(host.getContext()).toBe(second.ctx);
    second.setState('closed');
    expect(host.peekContext()).toBeNull();
    expect(host.getContext()).toBe(third.ctx);
  });

  it('notifies listeners once on AudioContext state transitions', () => {
    const first = fakeAudioContext('running');
    const host = createAudioContextHost(() => first.ctx);
    const observed: AudioContextState[] = [];
    const unsubscribe = host.onStateChange((next) => observed.push(next));

    host.getContext();
    first.setState('suspended');
    first.setState('running');
    unsubscribe();
    first.setState('closed');

    expect(observed).toEqual(['suspended', 'running']);
  });

  it('binds Tone onto the single shared AudioContext with balanced latencyHint', () => {
    const fake = fakeAudioContext('running');
    const ctorCalls: unknown[] = [];
    class MockAudioContext {
      constructor(opts?: unknown) {
        ctorCalls.push(opts);
        return fake.ctx as never;
      }
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    const wrappedContexts: unknown[] = [];
    class FakeToneContext {
      constructor(public rawContext: AudioContext) {}
    }
    const fakeTone = {
      Context: FakeToneContext,
      setContext: vi.fn((ctx: unknown) => {
        wrappedContexts.push(ctx);
      }),
    };

    expect(bindToneToSharedContext(fakeTone)).toBe(true);
    expect(ctorCalls).toEqual([{ latencyHint: 'balanced' }]);
    expect(wrappedContexts).toHaveLength(1);
    expect((wrappedContexts[0] as FakeToneContext).rawContext).toBe(fake.ctx);
  });

  it('switches hardware output sink via setSinkId and falls back cleanly when unsupported', async () => {
    let sinkId = '';
    const setSinkIdMock = vi.fn(async (next: string) => {
      sinkId = next;
    });
    const capable = fakeAudioContext('running');
    Object.defineProperty(capable.ctx, 'sinkId', { get: () => sinkId });
    Object.assign(capable.ctx, { setSinkId: setSinkIdMock });

    const capableHost = createAudioContextHost(() => capable.ctx);
    capableHost.getContext();
    expect(capableHost.supportsSinkId()).toBe(true);
    expect(capableHost.getSinkId()).toBe('');

    expect(await capableHost.setSinkId('usb-dac-1')).toBe(true);
    expect(setSinkIdMock).toHaveBeenCalledWith('usb-dac-1');
    expect(capableHost.getSinkId()).toBe('usb-dac-1');

    const unsupported = fakeAudioContext('running');
    const unsupportedHost = createAudioContextHost(() => unsupported.ctx);
    unsupportedHost.getContext();
    expect(unsupportedHost.supportsSinkId()).toBe(false);
    expect(await unsupportedHost.setSinkId('usb-dac-1')).toBe(false);
  });

  it('applies preferredSinkId chosen before AudioContext creation when getContext runs', () => {
    const setSinkIdMock = vi.fn(async () => undefined);
    const mockCtx = fakeAudioContext('running');
    Object.assign(mockCtx.ctx, { sinkId: '', setSinkId: setSinkIdMock });
    class MockAudioContext {
      setSinkId() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    const host = createAudioContextHost(() => mockCtx.ctx);
    expect(host.supportsSinkId()).toBe(true);
    void host.setSinkId('studio-monitors');
    host.getContext();
    expect(setSinkIdMock).toHaveBeenCalledWith('studio-monitors');
  });

  it('passes native OfflineAudioContext to Tone.OfflineContext when available and restores live context', async () => {
    const nativeCalls: Array<[number, number, number]> = [];
    class MockNativeOfflineAudioContext {
      constructor(
        public readonly channels: number,
        public readonly length: number,
        public readonly sampleRate: number
      ) {
        nativeCalls.push([channels, length, sampleRate]);
      }
    }
    vi.stubGlobal('OfflineAudioContext', MockNativeOfflineAudioContext);

    const toneCtorArgs: unknown[][] = [];
    const liveCtx = { kind: 'live' };
    let activeCtx: unknown = liveCtx;
    class MockToneOfflineContext {
      readonly rawContext: unknown;
      constructor(...args: unknown[]) {
        toneCtorArgs.push(args);
        this.rawContext = args[0];
      }
      render() {
        return Promise.resolve({
          numberOfChannels: 2,
          getChannelData: () => new Float32Array(4),
        });
      }
    }
    const fakeTone = {
      OfflineContext: MockToneOfflineContext,
      getContext: () => activeCtx,
      setContext: (next: unknown) => {
        activeCtx = next;
      },
    };

    const result = await withOfflineToneContext(fakeTone, 2, 1.5, 48000, async (ctx) => {
      expect(activeCtx).toBe(ctx);
      expect(ctx.rawContext).toBeInstanceOf(MockNativeOfflineAudioContext);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(nativeCalls).toEqual([[2, 72000, 48000]]);
    expect(toneCtorArgs).toHaveLength(1);
    expect(toneCtorArgs[0]).toHaveLength(1);
    expect(toneCtorArgs[0][0]).toBeInstanceOf(MockNativeOfflineAudioContext);
    expect(activeCtx).toBe(liveCtx);
  });

  it('falls back to numeric Tone.OfflineContext arguments when native OfflineAudioContext is absent', async () => {
    vi.stubGlobal('OfflineAudioContext', undefined);
    const toneCtorArgs: unknown[][] = [];
    const liveCtx = { kind: 'live' };
    let activeCtx: unknown = liveCtx;
    class MockToneOfflineContext {
      constructor(...args: unknown[]) {
        toneCtorArgs.push(args);
      }
      render() {
        return Promise.resolve({
          numberOfChannels: 2,
          getChannelData: () => new Float32Array(4),
        });
      }
    }
    const fakeTone = {
      OfflineContext: MockToneOfflineContext,
      getContext: () => activeCtx,
      setContext: (next: unknown) => {
        activeCtx = next;
      },
    };

    await withOfflineToneContext(fakeTone, 2, 2.0, 44100, async () => 'ok');
    expect(toneCtorArgs).toEqual([[2, 2.0, 44100]]);
    expect(activeCtx).toBe(liveCtx);
  });
});
