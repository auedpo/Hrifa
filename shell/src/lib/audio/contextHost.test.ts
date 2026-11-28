import { describe, expect, it, vi } from 'vitest';
import { createAudioContextHost } from './contextHost';

function fakeAudioContext(initialState: AudioContextState = 'running') {
  let state: AudioContextState = initialState;
  const resume = vi.fn(async () => {
    state = 'running';
  });
  const close = vi.fn(async () => {
    state = 'closed';
  });
  return {
    ctx: {
      get state() {
        return state;
      },
      resume,
      close,
    } as unknown as AudioContext,
    setState(next: AudioContextState) {
      state = next;
    },
    resume,
    close,
  };
}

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
});
