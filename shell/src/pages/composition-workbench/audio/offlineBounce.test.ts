import { describe, expect, it } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { defaultMusicalTimeline, rational } from '../musicalTime';
import { collectionBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { bounceSceneToWav } from './offlineBounce';
import type { MusicalPerformancePlan } from './types';

function createMockToneForOffline(renderedFrames = 2400) {
  let activeContext: unknown = { kind: 'live-ctx' };
  const triggered: Array<{ freq: number; dur: number; time: number; vel: number }> = [];

  class MockParam {
    value: number;
    constructor(v = 0) {
      this.value = v;
    }
    setValueAtTime(v: number) {
      this.value = v;
    }
    linearRampToValueAtTime(v: number) {
      this.value = v;
    }
    cancelScheduledValues() {}
  }

  class MockGain {
    gain: MockParam;
    constructor(v = 1) {
      this.gain = new MockParam(v);
    }
    connect(d: unknown) {
      return d;
    }
    toDestination() {
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  class MockPanner {
    pan: MockParam;
    constructor(v = 0) {
      this.pan = new MockParam(v);
    }
    connect(d: unknown) {
      return d;
    }
    disconnect() {}
    dispose() {}
  }

  class MockPolySynth {
    connect() {
      return this;
    }
    triggerAttackRelease(freq: number, dur: number, time: number, vel: number) {
      triggered.push({ freq, dur, time, vel });
    }
    releaseAll() {}
    dispose() {}
  }

  class MockOfflineContext {
    readonly rawContext = {
      sampleRate: 48000,
      currentTime: 0,
    };
    constructor(
      public readonly channels: number,
      public readonly duration: number,
      public readonly sampleRate: number
    ) {}
    async render() {
      const left = new Float32Array(renderedFrames);
      const right = new Float32Array(renderedFrames);
      for (let i = 0; i < renderedFrames; i += 1) {
        left[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / this.sampleRate);
        right[i] = 0.4 * Math.cos((2 * Math.PI * 440 * i) / this.sampleRate);
      }
      return {
        numberOfChannels: 2,
        getChannelData: (ch: number) => (ch === 0 ? left : right),
      };
    }
  }

  const tone = {
    Gain: MockGain,
    Panner: MockPanner,
    PolySynth: MockPolySynth,
    Synth: class {},
    OfflineContext: MockOfflineContext,
    getContext: () => activeContext,
    setContext: (ctx: unknown) => {
      activeContext = ctx;
    },
    connect: (a: { connect?: (b: unknown) => void }, b: unknown) => {
      a?.connect?.(b);
    },
  } as unknown as typeof import('tone');

  return { tone, getActiveContext: () => activeContext, triggered };
}

function makeSimplePlan(): MusicalPerformancePlan {
  return {
    id: 'plan-1',
    sourceId: 'scene-1',
    warnings: [],
    timebase: { kind: 'musical', timeline: defaultMusicalTimeline },
    duration: { quarterNotes: rational(4) },
    events: [
      {
        id: 'e1',
        busId: 'trk-1',
        instrumentId: 'sound.tone',
        at: { quarterNotes: rational(0) },
        duration: { quarterNotes: rational(1) },
        pitch: edoPitch(12, 0),
        velocity: 0.8,
        provenance: [],
      },
      {
        id: 'e2',
        busId: 'trk-1',
        instrumentId: 'sound.tone',
        at: { quarterNotes: rational(2) },
        duration: { quarterNotes: rational(1) },
        pitch: edoPitch(12, 7),
        velocity: 0.75,
        provenance: [],
      },
    ],
  };
}

describe('offlineBounce (bounceSceneToWav)', () => {
  it('renders a valid stereo 24-bit WAV, restores the live Tone context, and reports progress', async () => {
    const { tone, getActiveContext, triggered } = createMockToneForOffline(1024);
    const liveCtx = getActiveContext();
    const progressCalls: number[] = [];

    const result = await bounceSceneToWav({
      plan: makeSimplePlan(),
      blocks: [],
      sceneId: 'scene-1',
      sampleRate: 48000,
      bitDepth: 24,
      tailSeconds: 1,
      normalize: true,
      onProgress: (p) => progressCalls.push(p),
      loadTone: async () => tone,
    });

    // Live context must always be restored after offline render
    expect(getActiveContext()).toBe(liveCtx);
    expect(triggered).toHaveLength(2);
    expect(result.sampleRate).toBe(48000);
    expect(result.bitDepth).toBe(24);
    expect(result.frameCount).toBe(1024);
    expect(result.wavBuffer.byteLength).toBe(68 + 1024 * 2 * 3); // 24-bit uses the 68-byte EXTENSIBLE header
    expect(progressCalls[progressCalls.length - 1]).toBe(1);
  });

  it('respects rangeQuarters slicing and AbortSignal cancellation', async () => {
    const { tone, getActiveContext } = createMockToneForOffline(512);
    const liveCtx = getActiveContext();
    const ac = new AbortController();
    ac.abort();

    await expect(
      bounceSceneToWav({
        plan: makeSimplePlan(),
        blocks: [],
        sceneId: 'scene-1',
        signal: ac.signal,
        loadTone: async () => tone,
      })
    ).rejects.toThrow(/cancelled/i);
    expect(getActiveContext()).toBe(liveCtx);

    // Non-aborted loop slice [0, 2) only schedules event 1
    const mock2 = createMockToneForOffline(512);
    const res = await bounceSceneToWav({
      plan: makeSimplePlan(),
      blocks: [],
      sceneId: 'scene-1',
      rangeQuarters: { start: 0, end: 2 },
      bitDepth: 16,
      loadTone: async () => mock2.tone,
    });
    expect(mock2.triggered).toHaveLength(1);
    expect(res.bitDepth).toBe(16);
    expect(res.wavBuffer.byteLength).toBe(44 + 512 * 2 * 2);
  });

  it('renders a clip that sits only on a return track, and leaves a no-send scene unchanged', async () => {
    const returnTrack = {
      ...trackBlock('ret-1', false, 'Reverb'),
      payload: { kind: 'record' as const, data: { mute: false, isReturn: true, gainDb: 0 } },
    };
    const plan = makeSimplePlan();
    plan.events = plan.events.slice(0, 1).map((ev) => ({ ...ev, busId: 'ret-1' }));
    const withReturn = createMockToneForOffline(512);
    const rendered = await bounceSceneToWav({
      plan,
      blocks: [
        sceneBlock('scene-1', 'root'),
        collectionBlock('root', ['ret-1']),
        returnTrack,
      ] as never,
      sceneId: 'scene-1',
      bitDepth: 16,
      loadTone: async () => withReturn.tone,
    });
    // The return track's clip is scheduled and the bounce is not silent.
    expect(withReturn.triggered).toHaveLength(1);
    const samples = new Int16Array(rendered.wavBuffer, 44);
    expect(samples.some((sample) => sample !== 0)).toBe(true);

    // A scene with no sends: the 16-bit stereo bytes match the same bounce without scene blocks.
    const bytes = async (blocks: never[]) =>
      new Uint8Array(
        (
          await bounceSceneToWav({
            plan: makeSimplePlan(),
            blocks,
            sceneId: 'scene-1',
            bitDepth: 16,
            loadTone: async () => createMockToneForOffline(512).tone,
          })
        ).wavBuffer
      );
    const plain = await bytes([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['trk-1']),
      trackBlock('trk-1'),
    ] as never);
    const bare = await bytes([] as never);
    expect(Array.from(plain)).toEqual(Array.from(bare));

    // A new scene's default Reverb and Delay return tracks (no clips, no sends) change nothing either.
    const withDefaults = await bytes([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['trk-1', 'reverb', 'delay']),
      trackBlock('trk-1'),
      ...['reverb', 'delay'].map((id) => ({
        ...trackBlock(id, false, id),
        payload: { kind: 'record' as const, data: { mute: false, isReturn: true, gainDb: 0 } },
      })),
    ] as never);
    expect(Array.from(withDefaults)).toEqual(Array.from(bare));
  });
});
