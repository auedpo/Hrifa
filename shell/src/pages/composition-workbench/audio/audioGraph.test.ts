import { afterEach, describe, expect, it, vi } from 'vitest';
import { centsPitch, edoPitch, monzoPitch } from '../../../lib/pitch-output/pitch';
import { ToneAudioEngine } from './ToneAudioEngine';
import { PREVIEW_BUS_ID, type SecondsPerformancePlan } from './types';

function createPersistentFakeTone() {
  const gains: FakeGain[] = [];
  const panners: FakePanner[] = [];
  const limiters: FakeLimiter[] = [];
  const polySynths: FakePolySynth[] = [];
  const monoSynths: FakeMonoSynth[] = [];
  let nowSeconds = 10;

  class FakeGain {
    gain = {
      value: 1,
      rampTo: vi.fn((val: number, _time?: number) => {
        this.gain.value = val;
      }),
      setValueAtTime: vi.fn((val: number, _time: number) => {
        this.gain.value = val;
      }),
      linearRampToValueAtTime: vi.fn((val: number, _time: number) => {
        this.gain.value = val;
      }),
    };
    input = {};
    connectedTo: unknown[] = [];
    toDestinationCalled = false;
    dispose = vi.fn();
    disconnect = vi.fn(() => {
      this.connectedTo = [];
    });
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });

    constructor(public value: number) {
      this.gain.value = value;
      gains.push(this);
    }

    toDestination() {
      this.toDestinationCalled = true;
      return this;
    }
  }

  class FakePanner {
    pan = {
      value: 0,
      rampTo: vi.fn((val: number, _time?: number) => {
        this.pan.value = val;
      }),
    };
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      return this;
    });

    constructor(public initialPan: number) {
      this.pan.value = initialPan;
      panners.push(this);
    }
  }

  class FakeLimiter {
    toDestinationCalled = false;
    dispose = vi.fn();

    constructor(public threshold: number) {
      limiters.push(this);
    }

    toDestination() {
      this.toDestinationCalled = true;
      return this;
    }
  }

  class FakePolySynth {
    triggerAttackRelease = vi.fn();
    releaseAll = vi.fn();
    dispose = vi.fn();
    connectedTo: unknown[] = [];

    constructor() {
      polySynths.push(this);
    }

    connect(dest: unknown) {
      this.connectedTo.push(dest);
      return this;
    }
  }

  class FakeMonoSynth {
    triggerAttack = vi.fn();
    triggerRelease = vi.fn();
    dispose = vi.fn();
    connectedTo: unknown[] = [];
    frequency = {
      value: 0,
      rampTo: vi.fn((hz: number) => {
        this.frequency.value = hz;
      }),
    };

    constructor() {
      monoSynths.push(this);
    }

    connect(dest: unknown) {
      this.connectedTo.push(dest);
      return this;
    }
  }

  const transport = {
    PPQ: 960,
    ticks: 0,
    state: 'stopped' as 'stopped' | 'started',
    loop: false,
    loopStart: '',
    loopEnd: '',
    bpm: { value: 120, setValueAtTime: vi.fn() },
    schedule: vi.fn(() => 1),
    clear: vi.fn(),
    start: vi.fn(),
  };

  return {
    tone: {
      start: vi.fn().mockResolvedValue(undefined),
      now: vi.fn(() => nowSeconds),
      Gain: FakeGain,
      Panner: FakePanner,
      Limiter: FakeLimiter,
      PolySynth: FakePolySynth,
      Synth: FakeMonoSynth,
      MembraneSynth: FakeMonoSynth,
      Ticks: vi.fn((v: number) => v),
      Player: class {},
      getContext: vi.fn(() => ({
        sampleRate: 48000,
        rawContext: {},
      })),
      getTransport: vi.fn(() => transport),
    },
    setNow(seconds: number) {
      nowSeconds = seconds;
    },
    gains,
    panners,
    limiters,
    polySynths,
    monoSynths,
  };
}

function secondsPlan(sourceId: string, busId: string): SecondsPerformancePlan {
  return {
    id: `${sourceId}:plan`,
    sourceId,
    timebase: { kind: 'seconds' },
    durationSeconds: 0.5,
    warnings: [],
    events: [
      {
        id: `${sourceId}:e1`,
        atSeconds: 0,
        durationSeconds: 0.25,
        pitch: edoPitch(12, 0),
        velocity: 0.8,
        instrumentId: 'preview.triangle',
        busId,
        provenance: [],
      },
    ],
  };
}

describe('PersistentAudioGraph & ToneAudioEngine live channels', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('wires Master through a safety Limiter(-1) and keeps channels + Preview bus alive across Play/Stop', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureChannel('track-1', { instrumentId: 'preview.sine', gain: 0.7 });
    await engine.ensureReady();

    expect(fake.limiters).toHaveLength(1);
    expect(fake.limiters[0].threshold).toBe(-1);
    expect(fake.limiters[0].toDestinationCalled).toBe(true);
    // W-136: master sum (gains[0]) -> master FX -> fader (gains[1]) -> limiter; the fader feeds the limiter.
    const masterGain = fake.gains[1];
    expect(masterGain.connectedTo).toContain(fake.limiters[0]);

    const session = await engine.play({ plan: secondsPlan('preview-src', PREVIEW_BUS_ID) });
    session.stop();

    // Preview bus and configured track-1 strip survive Play/Stop
    expect(masterGain.dispose).not.toHaveBeenCalled();
    const previewPanner = fake.panners[0];
    expect(previewPanner.dispose).not.toHaveBeenCalled();

    // Preview bus cannot be removed; track-1 is disposed only on removeChannel
    engine.removeChannel(PREVIEW_BUS_ID);
    expect(previewPanner.dispose).not.toHaveBeenCalled();

    engine.removeChannel('track-1');
    expect(fake.panners.some((p) => p.dispose.mock.calls.length === 1)).toBe(true);

    engine.dispose();
    expect(fake.limiters[0].dispose).toHaveBeenCalledOnce();
    expect(masterGain.dispose).toHaveBeenCalledOnce();
  });

  it('sums nested GroupBuses into Master and prevents parent cycles', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureGroupBus('top', { gain: 0.9 });
    engine.configureGroupBus('sub', { parentGroupId: 'top', gain: 0.8 });
    engine.configureChannel('track-a', { groupId: 'sub', gain: 0.5 });
    // Attempt a cycle: top -> sub (must be ignored)
    engine.configureGroupBus('top', { parentGroupId: 'sub' });

    await engine.ensureReady();

    const masterGain = fake.gains[0];
    // Verify top group connects to master, sub connects to top input, and track-a connects to sub input
    const topInput = fake.gains.find((g) =>
      g.connectedTo.some((d) => fake.panners.includes(d as never) && d === fake.panners[0])
    );
    expect(topInput).toBeDefined();

    // Check that at least 2 group buses + 2 channels (preview + track-a) have their own panners
    expect(fake.panners).toHaveLength(4);
    // Master receives preview, top group, and shared reverb return (and nothing cyclic)
    const masterFeeders = fake.gains.filter((g) => g.connectedTo.includes(masterGain));
    expect(masterFeeders).toHaveLength(3); // preview + top + shared reverb return

    // Removing 'sub' reparents 'track-a' to 'top' without disposing 'track-a'
    engine.removeGroupBus('sub');
    expect(fake.panners).toHaveLength(4);
    expect(fake.panners.filter((p) => p.dispose.mock.calls.length === 1)).toHaveLength(1);

    engine.dispose();
  });

  it('applies Mute, Solo, and Preview exemption across Track and GroupBuses', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureGroupBus('strings', { gain: 0.8 });
    engine.configureGroupBus('winds', { gain: 0.8 });
    engine.configureChannel('vln', { groupId: 'strings', gain: 0.7 });
    engine.configureChannel('flute', { groupId: 'winds', gain: 0.6 });
    await engine.ensureReady();

    // Find output gains by their initial value (panner -> gain -> parent)
    const gainByInit = (v: number) => fake.gains.find((g) => g.value === v)!;
    const stringsGain = fake.gains.filter((g) => g.value === 0.8)[0];
    const windsGain = fake.gains.filter((g) => g.value === 0.8)[1];
    const vlnGain = gainByInit(0.7);
    const fluteGain = gainByInit(0.6);
    const masterGain = fake.gains[0];
    const previewGain = fake.gains.find(
      (g) => g.value === 1 && g.connectedTo.includes(masterGain)
    )!;

    // Solo group 'strings': vln stays 0.7, flute drops to 0, preview stays 1
    engine.setChannelParam('strings', 'solo', true);
    expect(vlnGain.gain.value).toBeCloseTo(0.7);
    expect(fluteGain.gain.value).toBe(0);
    expect(previewGain.gain.value).toBe(1);

    // Mute 'strings' while soloed: group output drops to 0
    engine.setChannelParam('strings', 'mute', true);
    expect(stringsGain.gain.value).toBe(0);

    // Unmute & unsolo: both tracks restore their configured gains
    engine.setChannelParam('strings', 'mute', false);
    engine.setChannelParam('strings', 'solo', false);
    expect(stringsGain.gain.value).toBeCloseTo(0.8);
    expect(windsGain.gain.value).toBeCloseTo(0.8);
    expect(vlnGain.gain.value).toBeCloseTo(0.7);
    expect(fluteGain.gain.value).toBeCloseTo(0.6);

    // Live pan update (negative value avoids Param.rampTo exponential hazards via safeRampParam)
    engine.setChannelParam('vln', 'pan', -0.4, 0.02);
    expect(fake.panners.some((p) => p.pan.value === -0.4)).toBe(true);

    engine.setChannelParam('vln', 'pan', 0.4, 0.02);
    expect(
      fake.panners.some((p) => p.pan.rampTo.mock.calls.some(([v, t]) => v === 0.4 && t === 0.02))
    ).toBe(true);

    engine.dispose();
  });

  it('routes a send into a normal track group with its own clips, and solo passes what it receives', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureGroupBus('B', { gain: 0.8 });
    engine.configureChannel('B', { groupId: 'B', gain: 0.55 });
    engine.configureChannel('A', { gain: 0.7 });
    engine.configureChannel('C', { gain: 0.45 });
    engine.setChannelParam('A', 'send:B', 0.5);
    await engine.ensureReady();

    const gainByInit = (v: number) => fake.gains.find((g) => g.value === v)!;
    const groupB = gainByInit(0.8);
    const ownB = gainByInit(0.55);
    const sendAB = gainByInit(0.35);
    // The send and B's own clips land on the same input node, ahead of B's inserts, gain and pan.
    const input = sendAB.connectedTo[0];
    expect(input).toBeDefined();
    expect(ownB.connectedTo).toContain(input);

    engine.setChannelParam('A', 'solo', true);
    expect(groupB.gain.value).toBeCloseTo(0.8);
    expect(sendAB.gain.value).toBeCloseTo(0.35);
    expect(ownB.gain.value).toBe(0);
    expect(gainByInit(0.45).gain.value).toBe(0);

    // Soloing B itself plays its own clips.
    engine.setChannelParam('A', 'solo', false);
    engine.setChannelParam('B', 'solo', true);
    expect(ownB.gain.value).toBeCloseTo(0.55);
    engine.dispose();
  });

  it('keeps a return track audible while a normal track is soloed, with its own clips silent', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureGroupBus('R', { gain: 0.9, isReturn: true });
    engine.configureChannel('R', { groupId: 'R', gain: 0.55 });
    engine.configureChannel('A', { gain: 0.7 });
    engine.setChannelParam('A', 'send:R', 0.5);
    await engine.ensureReady();

    const gainByInit = (v: number) => fake.gains.find((g) => g.value === v)!;
    engine.setChannelParam('A', 'solo', true);
    expect(gainByInit(0.9).gain.value).toBeCloseTo(0.9);
    expect(gainByInit(0.35).gain.value).toBeCloseTo(0.35);
    expect(gainByInit(0.55).gain.value).toBe(0);

    // Soloing the return track plays its own clips and leaves normal tracks dimmed (today's rule).
    engine.setChannelParam('A', 'solo', false);
    engine.setChannelParam('R', 'solo', true);
    expect(gainByInit(0.55).gain.value).toBeCloseTo(0.55);
    expect(gainByInit(0.7).gain.value).toBe(0);
    engine.dispose();
  });

  it('supports live noteOn, monzo glideVoice, independent same-Hz noteOff, and triggerAt', async () => {
    vi.useFakeTimers();
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);
    engine.configureChannel('track-1', { instrumentId: 'preview.triangle' });

    // Trigger two simultaneous notes at identical 440 Hz with distinct voiceKeys
    await engine.noteOn('track-1', 'n1', centsPitch(900), 0.8);
    await engine.noteOn('track-1', 'n2', centsPitch(900), 0.6);

    expect(fake.monoSynths).toHaveLength(2);
    expect(fake.monoSynths[0].triggerAttack).toHaveBeenCalledWith(expect.closeTo(440, 10), 10, 0.8);
    expect(fake.monoSynths[1].triggerAttack).toHaveBeenCalledWith(expect.closeTo(440, 10), 10, 0.6);

    // Glide n1 to exact 3/2 (monzo {2:-1, 3:1}) relative to C4
    engine.glideVoice('track-1', 'n1', monzoPitch({ 2: -1, 3: 1 }), 50);
    expect(fake.monoSynths[0].frequency.rampTo).toHaveBeenCalledWith(
      expect.closeTo(261.6255653005986 * 1.5, 6),
      0.05
    );
    expect(fake.monoSynths[1].frequency.rampTo).not.toHaveBeenCalled();

    // Release only n1; n2 stays held
    fake.setNow(10.5);
    engine.noteOff('track-1', 'n1');
    expect(fake.monoSynths[0].triggerRelease).toHaveBeenCalledWith(10.5);
    expect(fake.monoSynths[1].triggerRelease).not.toHaveBeenCalled();

    // Release tail recycles n1 into the channel MonoVoicePool instead of disposing it prematurely
    vi.advanceTimersByTime(100);
    expect(fake.monoSynths[0].dispose).not.toHaveBeenCalled();
    expect(fake.monoSynths[1].dispose).not.toHaveBeenCalled();

    // Pressing n3 reuses the pooled monoSynth instead of allocating a 3rd instance
    await engine.noteOn('track-1', 'n3', centsPitch(700), 0.7);
    expect(fake.monoSynths).toHaveLength(2);
    expect(fake.monoSynths[0].triggerAttack).toHaveBeenCalledTimes(2);

    // triggerAt uses persistent PolySynth on the channel without starting Transport
    engine.triggerAt(
      'track-1',
      { pitch: edoPitch(12, 0), durationSeconds: 0.2, velocity: 0.9 },
      11.25
    );
    expect(fake.polySynths).toHaveLength(1);
    expect(fake.polySynths[0].triggerAttackRelease).toHaveBeenCalledWith(
      expect.closeTo(261.6255653005986, 6),
      0.2,
      11.25,
      0.9
    );
    expect(fake.tone.getTransport().start).not.toHaveBeenCalled();

    // releaseChannel releases remaining held voices and PolySynth without disposing the channel
    engine.releaseChannel('track-1');
    expect(fake.monoSynths[1].triggerRelease).toHaveBeenCalled();
    expect(fake.polySynths[0].releaseAll).toHaveBeenCalledOnce();
    expect(fake.polySynths[0].dispose).not.toHaveBeenCalled();

    engine.dispose();
    expect(fake.monoSynths[0].dispose).toHaveBeenCalledOnce();
    expect(fake.monoSynths[1].dispose).toHaveBeenCalledOnce();
  });

  it('preserves overlapping ScaleExplorer drone crossfades on the same busId', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    const droneA = await engine.play({
      plan: secondsPlan('drone-a', 'drone'),
      busGains: { drone: 0.5 },
    });
    const droneAGain = fake.gains.at(-1)!;
    const droneB = await engine.play({
      plan: secondsPlan('drone-b', 'drone'),
      busGains: { drone: 0.5 },
    });
    const droneBGain = fake.gains.at(-1)!;

    // Fading out drone-a does not touch drone-b's session bus
    droneA.setBusGain('drone', 0);
    expect(droneAGain.gain.rampTo).toHaveBeenCalledWith(0, 0.008);
    expect(droneBGain.gain.rampTo).not.toHaveBeenCalled();

    droneA.stop();
    expect(droneA.active).toBe(false);
    expect(droneB.active).toBe(true);

    engine.dispose();
  });

  it('gates scheduled send automation through mute and solo state while preserving atAudioTime when audible', async () => {
    const fake = createPersistentFakeTone();
    const engine = new ToneAudioEngine(async () => fake.tone as never);

    engine.configureGroupBus('R', { gain: 0.9, isReturn: true });
    engine.configureChannel('A', { gain: 1 });
    engine.configureChannel('B', { gain: 0.65 });
    engine.setChannelParam('A', 'send:R', 0.25);
    await engine.ensureReady();

    const sendAR = fake.gains.find((g) => g.value === 0.25);
    expect(sendAR).toBeDefined();
    if (!sendAR) {
      return;
    }

    // 1. Muted channel: scheduled send must apply 0 (never bleed level), then restore on unmute
    engine.setChannelParam('A', 'mute', true);
    expect(sendAR.gain.value).toBe(0);

    sendAR.gain.linearRampToValueAtTime.mockClear();
    engine.setChannelParam('A', 'send:R', 0.6, 0.02, 12.5);
    expect(sendAR.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 12.5);
    expect(sendAR.gain.value).toBe(0);

    engine.setChannelParam('A', 'mute', false);
    expect(sendAR.gain.value).toBeCloseTo(0.6);

    // 2. Another track soloed: non-soloed channel's scheduled send must apply 0 (never bleed)
    engine.setChannelParam('B', 'solo', true);
    expect(sendAR.gain.value).toBe(0);

    sendAR.gain.linearRampToValueAtTime.mockClear();
    engine.setChannelParam('A', 'send:R', 0.5, 0.02, 13.0);
    expect(sendAR.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 13.0);
    expect(sendAR.gain.value).toBe(0);

    // Soloing A itself restores and schedules level at atAudioTime
    engine.setChannelParam('A', 'solo', true);
    expect(sendAR.gain.value).toBeCloseTo(0.5);

    sendAR.gain.linearRampToValueAtTime.mockClear();
    engine.setChannelParam('A', 'send:R', 0.7, 0.02, 14.0);
    expect(sendAR.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.7, 14.0);
    expect(sendAR.gain.value).toBeCloseTo(0.7);

    // 3. Unsoloed & unmuted (audible): passes atAudioTime through, including same-value hold points
    engine.setChannelParam('A', 'solo', false);
    engine.setChannelParam('B', 'solo', false);
    sendAR.gain.linearRampToValueAtTime.mockClear();
    engine.setChannelParam('A', 'send:R', 0.7, 0.02, 15.0);
    expect(sendAR.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.7, 15.0);

    engine.setChannelParam('A', 'send:R', 0.4, 0.02, 15.5);
    expect(sendAR.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.4, 15.5);
    expect(sendAR.gain.value).toBeCloseTo(0.4);

    engine.dispose();
  });
});
