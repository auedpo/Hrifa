import { afterEach, describe, expect, it, vi } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { PersistentAudioGraph } from './audioGraph';
import { ToneAudioEngine } from './ToneAudioEngine';

function createM1bFakeTone() {
  const gains: FakeGain[] = [];
  const polySynths: FakePolySynth[] = [];
  const filters: FakeFilter[] = [];
  let nowSeconds = 10;

  class FakeGain {
    gain: {
      value: number;
      rampTo: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
    };
    input = {};
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    disconnect = vi.fn(() => {
      this.connectedTo = [];
    });
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });
    toDestination = vi.fn(() => this);

    constructor(public value: number) {
      const param = {
        value,
        rampTo: vi.fn((v: number) => {
          param.value = v;
        }),
        linearRampToValueAtTime: vi.fn((v: number) => {
          param.value = v;
        }),
        setValueAtTime: vi.fn((v: number) => {
          param.value = v;
        }),
        cancelScheduledValues: vi.fn(),
      };
      this.gain = param;
      gains.push(this);
    }
  }

  class FakePolySynth {
    triggerAttackRelease = vi.fn();
    releaseAll = vi.fn();
    dispose = vi.fn();
    set = vi.fn();
    connectedTo: unknown[] = [];
    constructor(
      public voiceCtor: unknown,
      public opts: unknown
    ) {
      polySynths.push(this);
    }
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });
  }

  class FakeFilter {
    frequency = { value: 1200, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
    Q = { value: 1, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
    type = 'lowpass';
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });
    constructor(public opts: unknown) {
      filters.push(this);
    }
  }

  return {
    tone: {
      start: vi.fn().mockResolvedValue(undefined),
      now: vi.fn(() => nowSeconds),
      Gain: FakeGain,
      Panner: class {
        pan = { value: 0, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        connectedTo: unknown[] = [];
        connect = vi.fn((dest: unknown) => {
          this.connectedTo.push(dest);
          return this;
        });
        dispose = vi.fn();
      },
      Limiter: class {
        toDestination = vi.fn(() => this);
        dispose = vi.fn();
      },
      Filter: FakeFilter,
      PolySynth: FakePolySynth,
      Synth: class {},
      MembraneSynth: class {},
      connect: (a: { connect?: (b: unknown) => void }, b: unknown) => a.connect?.(b),
    },
    gains,
    polySynths,
    filters,
    setNow: (t: number) => {
      nowSeconds = t;
    },
  };
}

describe('M1b: Return Bus Solo isolation, preFader sends, idempotent gains & patch hygiene', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('isolates Return Bus solo from source tracks and keeps post-fader sends feeding the Return Bus', () => {
    const fake = createM1bFakeTone();
    const graph = new PersistentAudioGraph();
    graph.attach(fake.tone as never);

    const masterGain = graph.getMasterGain() as unknown as {
      gain: { value: number };
    };
    void masterGain;

    const gainsBeforeRet = fake.gains.length;
    graph.configureGroupBus('ret-reverb', {
      parentGroupId: null,
      gain: 1,
      pan: 0,
      muted: false,
      solo: false,
      isReturn: true,
    });
    const retOutGain = fake.gains
      .slice(gainsBeforeRet)
      .find((g) => g.connectedTo.includes(graph.getMasterInput()))!;

    const gainsBeforeT1 = fake.gains.length;
    graph.configureChannel('t1', { gain: 0.8, pan: 0, muted: false, solo: false });
    const t1OutGain = fake.gains
      .slice(gainsBeforeT1)
      .find((g) => Math.abs(g.gain.value - 0.8) < 1e-6)!;
    graph.setParam('t1', 'send:ret-reverb', 0.5);
    const t1RetSend = fake.gains.find((g) =>
      g.connectedTo.includes(graph.getGroupInput('ret-reverb'))
    )!;
    expect(t1RetSend.gain.value).toBeCloseTo(0.4, 5); // post-fader 0.8 * 0.5

    // Solo Return Bus: t1 dry output drops to 0, Return Bus stays 1, AND post-fader send stays 0.4!
    graph.setParam('ret-reverb', 'solo', true);
    expect(t1OutGain.gain.value).toBe(0);
    expect(retOutGain.gain.value).toBe(1);
    expect(t1RetSend.gain.value).toBeCloseTo(0.4, 5);

    // Unsolo Return, then solo Track t1 -> Return Bus stays Solo-Safe (remains audible at 1)!
    graph.setParam('ret-reverb', 'solo', false);
    graph.setParam('t1', 'solo', true);
    expect(t1OutGain.gain.value).toBeCloseTo(0.8, 5);
    expect(retOutGain.gain.value).toBe(1);

    graph.dispose();
  });

  it('supports preFader sends independent of channel fader level and skips unchanged bus ramps', () => {
    const fake = createM1bFakeTone();
    const graph = new PersistentAudioGraph();
    graph.attach(fake.tone as never);

    graph.configureGroupBus('ret-delay', {
      parentGroupId: null,
      gain: 1,
      pan: 0,
      muted: false,
      solo: false,
      isReturn: true,
    });
    graph.configureChannel('t1', { gain: 0.8 });
    graph.configureChannel('t2', { gain: 0.6 });
    graph.setParam('t1', 'send-pre:ret-delay', true);
    graph.setParam('t1', 'send:ret-delay', 0.5);

    const t1Send = fake.gains.find((g) =>
      g.connectedTo.includes(graph.getGroupInput('ret-delay'))
    )!;
    const t2OutGain = fake.gains.find((g) => Math.abs(g.gain.value - 0.6) < 1e-6)!;
    expect(t1Send.gain.value).toBeCloseTo(0.5, 5);

    t2OutGain.gain.rampTo.mockClear();
    t2OutGain.gain.linearRampToValueAtTime.mockClear();

    // Dropping t1 fader to 0 leaves pre-fader send at 0.5 and issues 0 ramp calls on t2!
    graph.setParam('t1', 'gain', 0);
    expect(t1Send.gain.value).toBeCloseTo(0.5, 5);
    expect(t2OutGain.gain.rampTo).not.toHaveBeenCalled();
    expect(t2OutGain.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // Switching t1 send to post-fader drops send gain to 0 immediately
    graph.setParam('t1', 'send-pre:ret-delay', false);
    expect(t1Send.gain.value).toBe(0);

    graph.dispose();
  });

  it('disposes old preset voice with click-guard when switching to custom synthPatch and drives subtractive subLevel', async () => {
    const fake = createM1bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    await engine.ensureReady();

    const gainsBeforeT1 = fake.gains.length;
    engine.configureChannel('t1', { synthPatch: { kind: 'preset', instrumentId: 'sound.tone' } });
    engine.triggerAt(
      't1',
      { pitch: edoPitch(12, 0), durationSeconds: 0.2, velocity: 0.8, instrumentId: 'sound.tone' },
      10.1
    );
    expect(fake.polySynths).toHaveLength(1);
    const presetPoly = fake.polySynths[0];
    const t1InputGain = fake.gains[gainsBeforeT1]!;
    t1InputGain.gain.setValueAtTime.mockClear();

    // Switch preset -> subtractive with subLevel 0.45: old preset voice disposed + click-guard fade runs
    engine.configureChannel('t1', {
      synthPatch: {
        kind: 'subtractive',
        oscillator: 'sawtooth',
        detuneCents: 0,
        subLevel: 0.45,
        filterCutoffHz: 1800,
        filterQ: 2,
        filterType: 'lowpass',
        envelope: { attack: 0.01, decay: 0.1, sustain: 0.7, release: 0.2 },
      },
    });
    expect(presetPoly.dispose).toHaveBeenCalledOnce();
    expect(t1InputGain.gain.setValueAtTime).toHaveBeenCalled();

    // Trigger C4 (~261.63 Hz): both main PolySynth and octave-down sub-oscillator (130.81 Hz) fire
    engine.triggerAt('t1', { pitch: edoPitch(12, 0), durationSeconds: 0.2, velocity: 0.8 }, 10.2);
    expect(fake.polySynths).toHaveLength(3); // 1 preset + 1 main subtractive + 1 sine sub-osc
    const mainSub = fake.polySynths[1];
    const subOsc = fake.polySynths[2];
    expect(mainSub.triggerAttackRelease).toHaveBeenCalledWith(
      expect.closeTo(261.6255653005986, 4),
      0.2,
      10.2,
      0.8
    );
    expect(subOsc.triggerAttackRelease).toHaveBeenCalledWith(
      expect.closeTo(130.8127826502993, 4),
      0.2,
      10.2,
      0.8
    );

    engine.dispose();
  });
});
