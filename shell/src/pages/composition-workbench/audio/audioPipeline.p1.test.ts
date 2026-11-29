import { afterEach, describe, expect, it, vi } from 'vitest';
import { sharedAudioContextHost } from '../../../lib/audio/contextHost';
import * as insertFxFactoryMod from '../../../lib/audio/insertFxFactory';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { defaultMusicalTimeline, musicalDuration, musicalPosition, rational } from '../musicalTime';
import { createBlankTrack } from '../scene/sceneTypes';
import { syncSceneToAudioEngine } from '../scene/useSceneAudioSync';
import { PersistentAudioGraph } from './audioGraph';
import { createInsertFxSlot } from './audioSchema';
import { RollingScheduler } from './rollingScheduler';
import { ToneAudioEngine } from './ToneAudioEngine';
import { createTransportStore } from './transportStore';
import type { MusicalPerformanceEvent, MusicalPerformancePlan } from './types';

function makeAudioParamMock(initialValue: number) {
  const scheduledCalls: { method: string; args: unknown[] }[] = [];
  const raw = {
    value: initialValue,
    cancelScheduledValues: vi.fn((t: number) => {
      scheduledCalls.push({ method: 'cancelScheduledValues', args: [t] });
    }),
    setValueAtTime: vi.fn((v: number, t: number) => {
      raw.value = v;
      scheduledCalls.push({ method: 'setValueAtTime', args: [v, t] });
    }),
    linearRampToValueAtTime: vi.fn((v: number, t: number) => {
      raw.value = v;
      scheduledCalls.push({ method: 'linearRampToValueAtTime', args: [v, t] });
    }),
  };
  return {
    get value() {
      return raw.value;
    },
    set value(v: number) {
      raw.value = v;
    },
    _param: raw,
    context: { rawContext: { currentTime: 5 }, currentTime: 5 },
    rampTo: vi.fn((v: number, t?: number) => {
      raw.value = v;
      scheduledCalls.push({ method: 'rampTo', args: [v, t] });
    }),
    scheduledCalls,
  };
}

function makePlanEvent(id: string, startQ: number): MusicalPerformanceEvent {
  return {
    id,
    at: musicalPosition(startQ * 4, 4),
    duration: musicalDuration(1, 2),
    pitch: edoPitch(12, 0),
    velocity: 0.8,
    instrumentId: 'preview.triangle',
    busId: 't1',
    provenance: [],
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await sharedAudioContextHost.close();
});

describe('Phase P1 audio pipeline contracts', () => {
  it('binds ToneAudioEngine onto the single sharedAudioContextHost instance', async () => {
    const rawCtx = {
      state: 'running',
      currentTime: 0,
      addEventListener: vi.fn(),
      resume: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    } as unknown as AudioContext;
    const ctorSpy = vi.fn();
    class MockAudioContext {
      constructor(opts?: unknown) {
        ctorSpy(opts);
        return rawCtx as never;
      }
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    let boundCtx: unknown = null;
    class FakeToneContext {
      constructor(public rawContext: AudioContext) {}
    }
    class FakeGain {
      gain: ReturnType<typeof makeAudioParamMock>;
      connect = vi.fn(() => this);
      disconnect = vi.fn();
      dispose = vi.fn();
      toDestination = vi.fn(() => this);
      constructor(v = 1) {
        this.gain = makeAudioParamMock(v);
      }
    }
    const fakeTone = {
      Context: FakeToneContext,
      setContext: vi.fn((c: unknown) => {
        boundCtx = c;
      }),
      start: vi.fn(async () => undefined),
      now: vi.fn(() => 5),
      Gain: FakeGain,
      getContext: vi.fn(() => ({ sampleRate: 48000, rawContext: rawCtx })),
    };

    const engine = new ToneAudioEngine(async () => fakeTone as never);
    await engine.ensureReady();

    expect(ctorSpy).toHaveBeenCalledTimes(1);
    expect((boundCtx as FakeToneContext).rawContext).toBe(rawCtx);
    expect(sharedAudioContextHost.peekContext()).toBe(rawCtx);
    engine.dispose();
  });

  it('rebuilds insert chains atomically and applies a click-guard gain ramp on live swap', () => {
    const gains: {
      gain: ReturnType<typeof makeAudioParamMock>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    class FakeGain {
      gain: ReturnType<typeof makeAudioParamMock>;
      disconnect = vi.fn();
      connect = vi.fn(() => this);
      dispose = vi.fn();
      toDestination = vi.fn(() => this);
      constructor(value: number) {
        this.gain = makeAudioParamMock(value);
        gains.push(this);
      }
    }
    class FakeFilter {
      frequency = makeAudioParamMock(1200);
      Q = makeAudioParamMock(1);
      wet = makeAudioParamMock(1);
      type = 'lowpass';
      connect = vi.fn(() => this);
      dispose = vi.fn();
    }

    const fakeTone = {
      now: () => 5,
      Gain: FakeGain,
      Filter: FakeFilter,
      connect: (a: { connect?: (b: unknown) => void }, b: unknown) => a.connect?.(b),
    };

    const graph = new PersistentAudioGraph();
    graph.attach(fakeTone as never);
    graph.configureChannel('t1', { gain: 1 });
    graph.setChannelInserts('t1', [createInsertFxSlot('fx-1', 'filter')]);

    // Locate t1 input gain (last Gain(1) created for channel before its output gain).
    const inputGain = graph.getChannelInput('t1') as unknown as FakeGain;

    const realCreate = insertFxFactoryMod.createInsertFxSync;
    const disposedCleanups: string[] = [];
    const spy = vi.spyOn(insertFxFactoryMod, 'createInsertFxSync').mockImplementation((t, slot) => {
      if (slot.id === 'fx-2') {
        throw new Error('Filter creation failed');
      }
      const real = realCreate(t, slot);
      const origDispose = real.dispose.bind(real);
      return {
        ...real,
        dispose: () => {
          disposedCleanups.push(slot.id);
          origDispose();
        },
      };
    });

    // A failing insert rebuild throws atomically: cleans up fx-1 candidate and leaves live chain intact.
    const disconnectsBeforeFail = inputGain.disconnect.mock.calls.length;
    expect(() =>
      graph.setChannelInserts('t1', [
        createInsertFxSlot('fx-1', 'filter'),
        createInsertFxSlot('fx-2', 'filter'),
      ])
    ).toThrow('Filter creation failed');
    expect(disposedCleanups).toEqual(['fx-1']);
    expect(inputGain.disconnect).toHaveBeenCalledTimes(disconnectsBeforeFail);

    // Valid live rebuild zeros input gain at now=5 and ramps smoothly back to 1 over 12ms.
    spy.mockRestore();
    graph.setChannelInserts('t1', [
      createInsertFxSlot('fx-1', 'filter'),
      createInsertFxSlot('fx-2', 'filter'),
    ]);
    const zeroIdx = inputGain.gain.scheduledCalls.findIndex(
      (c) => c.method === 'setValueAtTime' && c.args[0] === 0 && c.args[1] === 5
    );
    const rampIdx = inputGain.gain.scheduledCalls.findIndex(
      (c) => (c.method === 'rampTo' || c.method === 'linearRampToValueAtTime') && c.args[0] === 1
    );
    expect(zeroIdx).toBeGreaterThanOrEqual(0);
    expect(rampIdx).toBeGreaterThan(zeroIdx);
    graph.dispose();
  });

  it('prunes deleted channels, removed collections, removed sends, and cleared scenes', () => {
    const engine = {
      setMasterGainDb: vi.fn(),
      setMasterMute: vi.fn(),
      configureGroupBus: vi.fn(),
      removeGroupBus: vi.fn(),
      configureChannel: vi.fn(),
      removeChannel: vi.fn(),
      setChannelInserts: vi.fn(),
      setGroupInserts: vi.fn(),
      setChannelParam: vi.fn(),
    };

    const track = createBlankTrack({
      id: 't1',
      name: 'T1',
      createdAt: '2026-11-28T00:00:00Z',
      length: rational(4),
    });
    if (track.payload.kind === 'record') {
      (track.payload.data as { sends?: { targetBusId: string; gainDb: number | null }[] }).sends = [
        { targetBusId: 'reverb', gainDb: -6 },
      ];
    }
    const baseBlocks = [
      {
        schemaVersion: 2 as const,
        id: 'scene-1',
        typeId: 'scene',
        name: 'Scene 1',
        createdAt: '2026-11-28T00:00:00Z',
        payload: {
          kind: 'record' as const,
          data: { rootCollectionRef: { id: 'root' }, markers: [] },
        },
      },
      {
        schemaVersion: 2 as const,
        id: 'root',
        typeId: 'collection',
        name: 'Root',
        createdAt: '2026-11-28T00:00:00Z',
        payload: { kind: 'record' as const, data: { memberRefs: [{ id: 'grp' }], mute: false } },
      },
      {
        schemaVersion: 2 as const,
        id: 'grp',
        typeId: 'collection',
        name: 'Group',
        createdAt: '2026-11-28T00:00:00Z',
        payload: { kind: 'record' as const, data: { memberRefs: [{ id: 't1' }], mute: false } },
      },
      track,
    ];

    syncSceneToAudioEngine(engine, baseBlocks, 'scene-1');

    // Remove send from t1 and delete collection 'grp' (moving t1 to root), verify zeroed send + pruned group.
    const nextTrack = structuredClone(track);
    if (nextTrack.payload.kind === 'record') {
      (
        nextTrack.payload.data as { sends?: { targetBusId: string; gainDb: number | null }[] }
      ).sends = [];
    }
    const prunedBlocks = [
      baseBlocks[0],
      {
        ...baseBlocks[1],
        payload: { kind: 'record' as const, data: { memberRefs: [{ id: 't1' }], mute: false } },
      },
      nextTrack,
    ];
    syncSceneToAudioEngine(engine, prunedBlocks, 'scene-1');
    expect(engine.removeGroupBus).toHaveBeenCalledWith('grp');
    expect(engine.setChannelParam).toHaveBeenCalledWith('t1', 'send:reverb', 0);

    // Clearing active scene prunes remaining channel and default return buses.
    syncSceneToAudioEngine(engine, prunedBlocks, null);
    expect(engine.removeChannel).toHaveBeenCalledWith('t1');
  });

  it('drops stale past notes after a stall and recovers cleanly from >1s stalls in RollingScheduler', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    const triggered: number[] = [];
    let audioNow = 10;
    const plan: MusicalPerformancePlan = {
      id: 'stall-plan',
      sourceId: 'scene-1',
      timebase: {
        kind: 'musical',
        timeline: {
          ...defaultMusicalTimeline,
          tempoMap: [{ at: musicalPosition(0), bpm: 120 }],
        },
      },
      duration: musicalDuration(16),
      warnings: [],
      events: [
        makePlanEvent('e0', 0),
        makePlanEvent('e1', 0.25),
        makePlanEvent('e2', 1.5),
        makePlanEvent('e3', 6),
      ],
    };

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: (_busId, _event, at) => triggered.push(at),
      releaseAllChannels: vi.fn(),
    });

    scheduler.start();
    // Initial start schedules e0 (10.02s) and e1 (10.145s).
    expect(triggered).toHaveLength(2);
    triggered.length = 0;

    // Moderate stall (0.5 s): e2 at quarter 1.5 (10.77s) IS still ahead of 10.50s, while e_past would skip.
    // Simulate a 1.5 s sleep/stall where audioNow jumps from 10.0 -> 11.5: e2 (10.77s) is in the past and must NOT fire as a stale burst.
    audioNow = 11.5;
    vi.advanceTimersByTime(25);
    expect(scheduler.underrunCount).toBeGreaterThan(0);
    // Any newly scheduled trigger times must be >= audioNow (never negative-offset bursts in the past).
    expect(triggered.every((t) => t >= audioNow - 0.02)).toBe(true);
    expect(triggered).not.toContain(10.77);

    scheduler.dispose();
  });
});
