import { describe, expect, it, vi } from 'vitest';
import {
  connectWorkletToDestination,
  createWorkletNode,
  ensureWorkletModule,
  resetWorkletRegistrations,
  supportsAudioWorklet,
  type WorkletNodeLike,
} from './workletHost';

function makeFakeContext(withWorklet = true): BaseAudioContext {
  return {
    sampleRate: 48000,
    ...(withWorklet ? { audioWorklet: { addModule: vi.fn().mockResolvedValue(undefined) } } : {}),
  } as unknown as BaseAudioContext;
}

describe('workletHost', () => {
  it('deduplicates addModule calls per BaseAudioContext and allows retry after failure', async () => {
    const ctx = makeFakeContext();
    const addModule = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValue(undefined);

    await expect(
      ensureWorkletModule(ctx, 'sf2', '/Hrifa/assets/sf2.js', { addModule })
    ).rejects.toThrow('network blip');

    // Failed registration was evicted so retry succeeds and subsequent calls deduplicate.
    await Promise.all([
      ensureWorkletModule(ctx, 'sf2', '/Hrifa/assets/sf2.js', { addModule }),
      ensureWorkletModule(ctx, 'sf2', '/Hrifa/assets/sf2.js', { addModule }),
    ]);
    expect(addModule).toHaveBeenCalledTimes(2);

    resetWorkletRegistrations(ctx);
  });

  it('wires onprocessorerror to telemetry callback and connects to Tone/native destinations', () => {
    const ctx = makeFakeContext();
    const connect = vi.fn();
    const fakeNode: WorkletNodeLike = {
      port: { postMessage: vi.fn(), onmessage: null },
      onprocessorerror: null,
      connect,
      disconnect: vi.fn(),
    };
    const onError = vi.fn();

    const node = createWorkletNode(ctx, 'hrifa-test', undefined, onError, {
      createNode: () => fakeNode,
    });
    expect(node.onprocessorerror).toBeTypeOf('function');
    node.onprocessorerror?.({ message: 'NaN sample' } as unknown as Event);
    expect(onError).toHaveBeenCalledWith('AudioWorklet processor error (hrifa-test)', 'NaN sample');

    const dest = { input: { raw: true } };
    connectWorkletToDestination(node, dest);
    expect(connect).toHaveBeenCalledWith(dest.input);
  });

  it('reports false from supportsAudioWorklet when context or AudioWorkletNode is missing', () => {
    expect(supportsAudioWorklet(null)).toBe(false);
    expect(supportsAudioWorklet(makeFakeContext(false))).toBe(false);
  });
});
