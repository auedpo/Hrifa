import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot } from './audioSchema';
import {
  createInsertFx,
  createInsertFxSync,
  setWorkletInsertFxErrorHandler,
} from './insertFxFactory';
import { getWorkletFxSpec } from './workletFxCatalog';
import type { WorkletHostDeps, WorkletNodeLike } from './workletHost';

function createMockTone() {
  class MockParam {
    value: number;
    rampCalls: Array<{ value: number; time: number }> = [];
    constructor(v: number) {
      this.value = v;
    }
    setValueAtTime(v: number) {
      this.value = v;
    }
    linearRampToValueAtTime(v: number, t: number) {
      this.value = v;
      this.rampCalls.push({ value: v, time: t });
    }
    cancelScheduledValues() {}
  }

  class MockGain {
    gain: MockParam;
    connected: unknown[] = [];
    disposed = false;
    constructor(v = 1) {
      this.gain = new MockParam(v);
    }
    connect(dest: unknown) {
      this.connected.push(dest);
      return dest;
    }
    disconnect() {}
    dispose() {
      this.disposed = true;
    }
  }

  const rawCtx = {
    currentTime: 0,
    sampleRate: 48000,
    audioWorklet: {
      addModule: vi.fn(async () => {}),
    },
  };

  return {
    rawCtx,
    tone: {
      Gain: MockGain,
      getContext: () => ({ rawContext: rawCtx }),
      connect: (a: { connect?: (b: unknown) => void }, b: unknown) => {
        a?.connect?.(b);
      },
    } as unknown as typeof import('tone'),
  };
}

function createMockWorkletDeps() {
  const createdNodes: Array<
    WorkletNodeLike & {
      paramsMap: Map<string, { value: number }>;
      disconnected: boolean;
      triggerError: () => void;
    }
  > = [];

  const deps: WorkletHostDeps = {
    createNode: (_ctx, _name, opts) => {
      const paramsMap = new Map<string, { value: number }>();
      for (const [k, v] of Object.entries(opts?.parameterData ?? {})) {
        paramsMap.set(k, { value: v });
      }
      const parameters = {
        get(key: string) {
          let entry = paramsMap.get(key);
          if (!entry) {
            entry = { value: 0 };
            paramsMap.set(key, entry);
          }
          return entry;
        },
      };
      const node: WorkletNodeLike & {
        paramsMap: Map<string, { value: number }>;
        disconnected: boolean;
        triggerError: () => void;
      } = {
        parameters: parameters as unknown as Map<string, AudioParam>,
        port: {
          postMessage: vi.fn(),
          onmessage: null,
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          node.disconnected = true;
        }),
        onprocessorerror: null,
        paramsMap,
        disconnected: false,
        triggerError: () => {
          node.onprocessorerror?.(new Event('processorerror'));
        },
      };
      createdNodes.push(node);
      return node;
    },
  };

  return { deps, createdNodes };
}

describe('insertFxFactory worklet backend', () => {
  afterEach(() => {
    setWorkletInsertFxErrorHandler(undefined);
  });

  it('registers Vite worklet specs for all 7 M2a worklet FX', () => {
    for (const id of [
      'consoleSat',
      'stereoAir',
      'awDistortion',
      'galactic',
      'ironOxide5',
      'creamCoat',
      'combResonator',
    ] as const) {
      const spec = getWorkletFxSpec(id);
      expect(spec).toBeDefined();
      expect(spec?.processorName).toContain('hrifa-');
    }
  });

  it('mounts worklet FX asynchronously, ramps params, toggles bypass, and disposes cleanly', async () => {
    const { tone, rawCtx } = createMockTone();
    const { deps, createdNodes } = createMockWorkletDeps();
    const slot = createInsertFxSlot('fx-tape', 'ironOxide5');

    const fx = await createInsertFx(slot, { tone, workletHostDeps: deps });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(rawCtx.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(createdNodes).toHaveLength(1);

    fx.setParam('flutter', 0.85, 0.01);
    expect(createdNodes[0].paramsMap.get('flutter')?.value).toBeCloseTo(0.85, 6);

    fx.setEnabled(false, 0.01);
    fx.setEnabled(true, 0.01);

    fx.dispose();
    expect(createdNodes[0].disconnected).toBe(true);
  });

  it('routes processorerror to the registered error handler and falls back to dry-through', async () => {
    const { tone } = createMockTone();
    const { deps, createdNodes } = createMockWorkletDeps();
    const onError = vi.fn();
    setWorkletInsertFxErrorHandler(onError);

    const slot = createInsertFxSlot('fx-gal', 'galactic');
    const fx = createInsertFxSync(tone, slot, deps);
    // Flush async worklet mount microtasks
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(createdNodes).toHaveLength(1);
    createdNodes[0].triggerError();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toContain('galactic');

    fx.dispose();
  });
});
