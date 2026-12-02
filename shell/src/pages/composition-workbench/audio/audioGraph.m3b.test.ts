import { describe, expect, it, vi } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { PersistentAudioGraph } from './audioGraph';
import { MAX_LINEAR_GAIN, createInsertFxSlot } from './audioSchema';
import { ToneAudioEngine } from './ToneAudioEngine';

function createM3bFakeTone() {
  const gains: FakeGain[] = [];
  const meters: FakeMeter[] = [];
  const filters: FakeFilter[] = [];
  const convolvers: FakeConvolver[] = [];
  const fmSynths: FakePolySynth[] = [];

  class FakeGain {
    gain = {
      value: 1,
      rampTo: vi.fn((v: number) => {
        this.gain.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        this.gain.value = v;
      }),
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
      this.gain.value = value;
      gains.push(this);
    }
  }

  class FakeMeter {
    value: number | number[] = -60;
    getValue = vi.fn(() => this.value);
    dispose = vi.fn();
    constructor() {
      meters.push(this);
    }
  }

  class FakeFilter {
    frequency = {
      value: 2400,
      rampTo: vi.fn((v: number) => {
        this.frequency.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        this.frequency.value = v;
      }),
    };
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

  class FakeConvolver {
    buffer: unknown = null;
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });
    constructor() {
      convolvers.push(this);
    }
  }

  class FakePolySynth {
    triggerAttackRelease = vi.fn();
    releaseAll = vi.fn();
    dispose = vi.fn();
    constructor(
      public voiceCtor: unknown,
      public opts: unknown
    ) {
      fmSynths.push(this);
    }
    connect() {
      return this;
    }
  }

  return {
    tone: {
      start: vi.fn().mockResolvedValue(undefined),
      now: vi.fn(() => 10),
      Gain: FakeGain,
      Panner: class {
        pan = { value: 0, rampTo: vi.fn() };
        connect = vi.fn(() => this);
        dispose = vi.fn();
      },
      Limiter: class {
        toDestination = vi.fn(() => this);
        dispose = vi.fn();
      },
      Meter: FakeMeter,
      Filter: FakeFilter,
      Convolver: FakeConvolver,
      PolySynth: FakePolySynth,
      Synth: class {},
      FMSynth: class {},
      FeedbackDelay: class {
        delayTime = { value: 0.25, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        feedback = { value: 0.35, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        wet = { value: 0.3, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        connect = vi.fn(() => this);
        dispose = vi.fn();
      },
      Freeverb: class {
        roomSize = { value: 0.75, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        dampening = { value: 3500, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        wet = { value: 0.35, rampTo: vi.fn(), linearRampToValueAtTime: vi.fn() };
        connect = vi.fn(() => this);
        dispose = vi.fn();
      },
      connect: (a: { connect?: (b: unknown) => void }, b: unknown) => a.connect?.(b),
      getContext: vi.fn(() => ({
        sampleRate: 1000,
        rawContext: {
          createBuffer: (_c: number, len: number) => {
            const d = [new Float32Array(len), new Float32Array(len)];
            return { channels: d, getChannelData: (i: number) => d[i] };
          },
        },
      })),
    },
    gains,
    meters,
    filters,
    convolvers,
    fmSynths,
  };
}

describe('M3b AudioGraph + ToneAudioEngine expansions', () => {
  it('supports +6 dB boost, pull-based Meter levels, and Master mute/gain', async () => {
    const fake = createM3bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.configureChannel('track-1', { gain: MAX_LINEAR_GAIN });
    await engine.ensureReady();

    // +6 dB (~1.995) is NOT clamped down to 1.0
    const trackGain = fake.gains.find((g) => Math.abs(g.gain.value - MAX_LINEAR_GAIN) < 1e-4);
    expect(trackGain).toBeDefined();

    // Pull-based metering reads without React state
    fake.meters[0].value = -9.5; // Master meter
    expect(engine.getMasterMeterDb()).toBe(-9.5);
    const lastMeter = fake.meters[fake.meters.length - 1];
    lastMeter.value = [-14, -12.2];
    expect(engine.getChannelMeterDb('track-1')).toBe(-12.2);

    // Master mute and gain act on the fader, the second Gain made in attach() (W-136: sum -> FX -> fader -> limiter).
    const masterFader = fake.gains[1];
    engine.setMasterMute(true);
    expect(masterFader.gain.value).toBe(0);
    engine.setMasterMute(false);
    engine.setMasterGainDb(-6);
    expect(masterFader.gain.value).toBeCloseTo(10 ** (-6 / 20), 4);
    // The master sum stays at unity: mute and gain never touch it.
    expect(fake.gains[0].gain.value).toBe(1);
    engine.dispose();
  });

  it('splices backend-agnostic InsertFx chain, routes insert:<slot>:<param>, and wires reverb send', async () => {
    const fake = createM3bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.configureChannel('track-1', { gain: 1 });
    await engine.ensureReady();

    const slot = createInsertFxSlot('fx-1', 'filter');
    engine.setChannelInserts('track-1', [slot]);
    expect(fake.filters).toHaveLength(1);

    // Route uniform ChannelParamPath to insert param and bypass toggle
    engine.setChannelParam('track-1', 'insert:fx-1:cutoffHz', 880, 0.02, 11.5);
    expect(fake.filters[0].frequency.linearRampToValueAtTime).toHaveBeenCalledWith(880, 11.5);
    engine.setChannelParam('track-1', 'insert:fx-1:enabled', false);

    // Reverb send fills Convolver buffer using shared lib/audio/reverb.ts
    engine.setReverbPreset('room', 0.35);
    engine.setChannelParam('track-1', 'send:reverb', 0.5);
    expect(fake.convolvers[0].buffer).not.toBeNull();
    engine.dispose();
  });

  it('runs master inserts after the master sum and before the master fader, routing insert params', async () => {
    const fake = createM3bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.setMasterInserts([createInsertFxSlot('m-fx', 'filter')]);
    await engine.ensureReady();

    // Creation order in attach(): master input (sum) first, then Master Gain (the fader).
    const masterInput = fake.gains[0];
    const masterGain = fake.gains[1];
    expect(fake.filters).toHaveLength(1);
    // Master input feeds the insert's input node (not the fader directly).
    expect(masterInput.connectedTo).toHaveLength(1);
    const insertInput = masterInput.connectedTo[0];
    expect(fake.gains).toContain(insertInput);
    expect(insertInput).not.toBe(masterGain);
    // The insert chain ends at Master Gain, which feeds the limiter (not a Gain).
    expect(fake.gains.some((g) => g.connectedTo.includes(masterGain))).toBe(true);
    expect(masterGain.connectedTo).toHaveLength(1);
    expect(fake.gains).not.toContain(masterGain.connectedTo[0]);

    engine.setChannelParam('master', 'insert:m-fx:cutoffHz', 880, 0.02, 11.5);
    expect(fake.filters[0].frequency.linearRampToValueAtTime).toHaveBeenCalledWith(880, 11.5);

    // Clearing the chain reconnects the master input straight to Master Gain.
    engine.setMasterInserts([]);
    expect(masterInput.connectedTo).toEqual([masterGain]);
    expect(masterGain.connectedTo).toHaveLength(1);
    engine.dispose();
  });

  it('creates FM SynthPatch with exact JI harmonicity and applies expression detuneCents', async () => {
    const fake = createM3bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.configureChannel('track-1', {
      synthPatch: {
        kind: 'fm',
        harmonicity: 7 / 4,
        modulationIndex: 6,
        carrierType: 'sine',
        modulatorType: 'triangle',
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.3 },
      },
    });
    await engine.ensureReady();

    engine.triggerAt(
      'track-1',
      {
        pitch: edoPitch(12, 0),
        durationSeconds: 0.5,
        velocity: 0.8,
        expression: { detuneCents: 100 },
      },
      12
    );
    expect(fake.fmSynths).toHaveLength(1);
    expect((fake.fmSynths[0].opts as { harmonicity: number }).harmonicity).toBeCloseTo(1.75, 6);
    // +100 cents above C4 = C#4 (~277.18 Hz)
    expect(fake.fmSynths[0].triggerAttackRelease).toHaveBeenCalledWith(
      expect.closeTo(261.6255653005986 * 2 ** (1 / 12), 4),
      0.5,
      12,
      0.8
    );
    engine.dispose();
  });

  it('updates insert params in place and avoids rebuilding reverb buffer when preset is unchanged', async () => {
    const fake = createM3bFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.configureChannel('track-1', { gain: 1 });
    await engine.ensureReady();

    const slot = createInsertFxSlot('fx-1', 'filter');
    engine.setChannelInserts('track-1', [slot]);
    expect(fake.filters).toHaveLength(1);
    const disconnectCallsBefore = fake.gains.reduce(
      (sum, g) => sum + g.disconnect.mock.calls.length,
      0
    );

    // Updating a param on the same slot structure must update in place without disposing/rebuilding
    engine.setChannelInserts('track-1', [{ ...slot, params: { ...slot.params, cutoffHz: 640 } }]);
    expect(fake.filters).toHaveLength(1);
    expect(fake.filters[0].dispose).not.toHaveBeenCalled();
    expect(fake.filters[0].frequency.rampTo).toHaveBeenCalledWith(640, 0.008);
    const disconnectCallsAfter = fake.gains.reduce(
      (sum, g) => sum + g.disconnect.mock.calls.length,
      0
    );
    expect(disconnectCallsAfter).toBe(disconnectCallsBefore);

    // Setting reverb to the same preset adjusts wet mix only and does not rebuild impulse buffer
    engine.setReverbPreset('hall', 0.4);
    const firstBuf = fake.convolvers[0].buffer;
    expect(firstBuf).not.toBeNull();
    engine.setReverbPreset('hall', 0.25);
    expect(fake.convolvers[0].buffer).toBe(firstBuf);
    engine.dispose();
  });

  it('connects send:<returnId> (and deferred return creation) directly into the Return bus input', () => {
    const fake = createM3bFakeTone();
    const graph = new PersistentAudioGraph();
    graph.attach(fake.tone as never);
    graph.configureGroupBus('delay', { gain: 1, pan: 0, muted: false, solo: false });
    graph.setGroupInserts('delay', [createInsertFxSlot('ret-delay-fx', 'delay')]);
    graph.configureChannel('track-1', { gain: 1 });

    // Send to existing delay return connects into delay's group input
    graph.setParam('track-1', 'send:delay', 0.6);
    const delayInput = graph.getGroupInput('delay');
    const delaySendGain = fake.gains.find((g) => g.connectedTo.includes(delayInput));
    expect(delaySendGain).toBeDefined();

    // Send created before a custom return materializes reconnects once ret-3 materializes
    graph.setParam('track-1', 'send:ret-3', 0.45);
    graph.configureGroupBus('ret-3', { gain: 1, pan: 0, muted: false, solo: false });
    graph.setGroupInserts('ret-3', [createInsertFxSlot('ret-3-verb', 'reverb')]);
    const ret3Input = graph.getGroupInput('ret-3');
    const ret3SendGain = fake.gains.find((g) => g.connectedTo.includes(ret3Input));
    expect(ret3SendGain).toBeDefined();
    graph.dispose();
  });
});
