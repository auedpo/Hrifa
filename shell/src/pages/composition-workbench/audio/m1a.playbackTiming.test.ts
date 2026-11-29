import { afterEach, describe, expect, it, vi } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import {
  defaultMusicalTimeline,
  musicalDuration,
  musicalPosition,
  rationalFromNumber,
} from '../musicalTime';
import { RollingScheduler } from './rollingScheduler';
import { DISPATCH_LEAD_SECONDS } from './scheduledVoiceQueue';
import { ToneAudioEngine } from './ToneAudioEngine';
import { createTransportStore } from './transportStore';
import type { MusicalPerformanceEvent, MusicalPerformancePlan } from './types';

function createClockAndVoiceFakeTone() {
  let rawCurrentTime = 10;
  const toneNowOffset = 0.1;
  const attackReleaseCalls: { hz: number; dur: number; time: number; vel: number }[] = [];
  const releaseNoteCalls: { hz: number; time?: number }[] = [];
  const releaseAllCalls: number[] = [];
  const envelopeCancelCalls: number[] = [];
  const monoAttacks: { hz: number; time?: number; vel?: number }[] = [];
  let monoCtorCount = 0;

  class FakeGain {
    gain = { value: 1, rampTo: vi.fn() };
    input = {};
    connect = vi.fn(() => this);
    disconnect = vi.fn();
    dispose = vi.fn();
    toDestination = vi.fn(() => this);
  }

  class FakePolySynth {
    _activeVoices = [
      { voice: { envelope: { cancel: (t: number) => envelopeCancelCalls.push(t) } } },
    ];
    triggerAttackRelease = vi.fn((hz: number, dur: number, time: number, vel: number) => {
      attackReleaseCalls.push({ hz, dur, time, vel });
    });
    triggerRelease = vi.fn((hz: number, time?: number) => {
      releaseNoteCalls.push({ hz, time });
    });
    releaseAll = vi.fn(() => {
      releaseAllCalls.push(rawCurrentTime);
    });
    dispose = vi.fn();
    connect = vi.fn(() => this);
  }

  class FakeMonoSynth {
    dispose = vi.fn();
    connect = vi.fn(() => this);
    triggerAttack = vi.fn((hz: number, time?: number, vel?: number) => {
      monoAttacks.push({ hz, time, vel });
    });
    triggerRelease = vi.fn();
    constructor() {
      monoCtorCount += 1;
    }
  }

  const fakeTone = {
    start: vi.fn().mockResolvedValue(undefined),
    now: vi.fn(() => rawCurrentTime + toneNowOffset),
    getContext: vi.fn(() => ({
      sampleRate: 48000,
      currentTime: rawCurrentTime + toneNowOffset,
      rawContext: {
        get currentTime() {
          return rawCurrentTime;
        },
      },
    })),
    Gain: FakeGain,
    PolySynth: FakePolySynth,
    Synth: FakeMonoSynth,
    MembraneSynth: FakeMonoSynth,
  };

  return {
    fakeTone,
    getRawTime: () => rawCurrentTime,
    advanceRawTime: (dt: number) => {
      rawCurrentTime += dt;
    },
    attackReleaseCalls,
    releaseNoteCalls,
    releaseAllCalls,
    envelopeCancelCalls,
    monoAttacks,
    getMonoCtorCount: () => monoCtorCount,
  };
}

function makeEvent(
  id: string,
  startQ: number,
  durQ = 1,
  semitone = 0,
  busId = 'track-1'
): MusicalPerformanceEvent {
  const start = rationalFromNumber(startQ);
  const dur = rationalFromNumber(durQ);
  return {
    id,
    at: musicalPosition(start.numerator, start.denominator),
    duration: musicalDuration(dur.numerator, dur.denominator),
    pitch: edoPitch(12, semitone),
    velocity: 0.8,
    instrumentId: 'preview.triangle',
    busId,
    provenance: [],
  };
}

function makePlan(events: MusicalPerformanceEvent[], durationQuarters = 8): MusicalPerformancePlan {
  return {
    id: 'm1a-plan',
    sourceId: 'scene-1',
    timebase: {
      kind: 'musical',
      timeline: { ...defaultMusicalTimeline, tempoMap: [{ at: musicalPosition(0), bpm: 120 }] },
    },
    duration: musicalDuration(durationQuarters),
    warnings: [],
    events,
  };
}

describe('M1a: cancelable lookahead voices, exact raw clock, and noteOn voice pooling', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses rawContext.currentTime in getAudioTime() instead of Tone now() +100ms offset', async () => {
    const fake = createClockAndVoiceFakeTone();
    const engine = new ToneAudioEngine(async () => fake.fakeTone as never);
    await engine.ensureReady();

    expect(fake.fakeTone.now()).toBeCloseTo(10.1, 6);
    expect(engine.getAudioTime()).toBeCloseTo(10.0, 6);

    fake.advanceRawTime(0.25);
    expect(engine.getAudioTime()).toBeCloseTo(10.25, 6);
    engine.dispose();
  });

  it('cancels future lookahead attacks cleanly on Stop and Seek with zero ghost notes', async () => {
    vi.useFakeTimers();
    const fake = createClockAndVoiceFakeTone();
    const engine = new ToneAudioEngine(async () => fake.fakeTone as never);
    await engine.ensureReady();
    engine.configureChannel('track-1', { instrumentId: 'preview.triangle' });

    const store = createTransportStore();
    // 120 BPM -> 0.5 s per quarter: e0 at q=0 (10.02s, immediate), e_future at q=0.22 (10.13s, queued past 30ms dispatch lead).
    const plan = makePlan([makeEvent('e0', 0, 0.5, 0), makeEvent('e-future', 0.22, 0.5, 4)]);
    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => engine.getAudioTime(),
      triggerAt: (busId, ev, t) => engine.triggerAt(busId, ev, t),
      releaseAllChannels: () => engine.releaseAllChannels(),
      releaseChannel: (busId) => engine.releaseChannel(busId),
      cancelNote: (busId, noteId) => engine.cancelNote(busId, noteId),
    });

    scheduler.start();
    // Only e0 (10.02s <= 10.0 + DISPATCH_LEAD_SECONDS) has hit PolySynth; e-future (10.13s) is deferred.
    expect(DISPATCH_LEAD_SECONDS).toBeCloseTo(0.03, 6);
    expect(fake.attackReleaseCalls).toHaveLength(1);
    expect(fake.attackReleaseCalls[0].time).toBeCloseTo(10.02, 4);

    // Stop playback before 10.10s hardware dispatch: active envelope is canceled and future note NEVER triggers.
    scheduler.stop();
    expect(fake.envelopeCancelCalls.length).toBeGreaterThan(0);

    fake.advanceRawTime(0.25);
    vi.advanceTimersByTime(250);
    expect(fake.attackReleaseCalls).toHaveLength(1);

    // Restart from q=0, then Seek to q=4 before e-future fires -> old e-future timer is canceled, no duplicate ghost!
    fake.attackReleaseCalls.length = 0;
    const plan2 = makePlan([
      makeEvent('e0', 0, 0.5, 0),
      makeEvent('e-future', 0.22, 0.5, 4),
      makeEvent('e4', 4, 0.5, 7),
    ]);
    const scheduler2 = new RollingScheduler({
      store,
      getPlan: () => plan2,
      getAudioTime: () => engine.getAudioTime(),
      triggerAt: (busId, ev, t) => engine.triggerAt(busId, ev, t),
      releaseAllChannels: () => engine.releaseAllChannels(),
      releaseChannel: (busId) => engine.releaseChannel(busId),
      cancelNote: (busId, noteId) => engine.cancelNote(busId, noteId),
    });
    scheduler2.start();
    expect(fake.attackReleaseCalls).toHaveLength(1);
    scheduler2.seek(4);
    expect(fake.attackReleaseCalls).toHaveLength(2);
    expect(fake.attackReleaseCalls[1].time).toBeCloseTo(fake.getRawTime() + 0.01, 4);

    // Advance past old q=0.22 offset: deleted/skipped e-future must NOT fire.
    fake.advanceRawTime(0.25);
    vi.advanceTimersByTime(250);
    expect(fake.attackReleaseCalls).toHaveLength(2);

    scheduler2.dispose();
    engine.dispose();
  });

  it('releases ONLY a deleted active note without killing surviving notes on the same track', async () => {
    vi.useFakeTimers();
    const fake = createClockAndVoiceFakeTone();
    const engine = new ToneAudioEngine(async () => fake.fakeTone as never);
    await engine.ensureReady();
    engine.configureChannel('track-1', { instrumentId: 'preview.triangle' });

    const store = createTransportStore();
    let currentPlan = makePlan([makeEvent('e-keep', 0, 4, 0), makeEvent('e-drop', 0, 4, 7)]);
    const scheduler = new RollingScheduler({
      store,
      getPlan: () => currentPlan,
      getAudioTime: () => engine.getAudioTime(),
      triggerAt: (busId, ev, t) => engine.triggerAt(busId, ev, t),
      releaseAllChannels: () => engine.releaseAllChannels(),
      releaseChannel: (busId) => engine.releaseChannel(busId),
      cancelNote: (busId, noteId) => engine.cancelNote(busId, noteId),
    });

    scheduler.start();
    expect(fake.attackReleaseCalls).toHaveLength(2);
    const dropHz = fake.attackReleaseCalls[1].hz;

    // Delete ONLY 'e-drop' mid-note while 'e-keep' continues ringing
    currentPlan = makePlan([makeEvent('e-keep', 0, 4, 0)]);
    fake.advanceRawTime(0.05);
    vi.advanceTimersByTime(50);

    expect(fake.releaseAllCalls).toHaveLength(0);
    expect(fake.releaseNoteCalls).toHaveLength(1);
    expect(fake.releaseNoteCalls[0].hz).toBeCloseTo(dropHz, 6);

    scheduler.dispose();
    engine.dispose();
  });

  it('pools MonoSynth instances across repeated noteOn live auditions and cleans up on dispose', async () => {
    vi.useFakeTimers();
    const fake = createClockAndVoiceFakeTone();
    const engine = new ToneAudioEngine(async () => fake.fakeTone as never);
    await engine.ensureReady();
    engine.configureChannel('preview', { instrumentId: 'preview.triangle' });

    await engine.noteOn('preview', 'k1', edoPitch(12, 0), 0.8);
    expect(fake.getMonoCtorCount()).toBe(1);
    engine.noteOff('preview', 'k1');
    vi.advanceTimersByTime(150);

    // Next press reuses the pooled synth instead of constructing a second instance
    await engine.noteOn('preview', 'k1', edoPitch(12, 7), 0.7);
    expect(fake.getMonoCtorCount()).toBe(1);
    expect(fake.monoAttacks).toHaveLength(2);

    engine.dispose();
  });
});
