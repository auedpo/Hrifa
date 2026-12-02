import { afterEach, describe, expect, it, vi } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { defaultMusicalTimeline, musicalDuration, musicalPosition } from '../musicalTime';
import { RollingScheduler, quartersToSeconds, secondsToQuarters } from './rollingScheduler';
import { createTransportStore } from './transportStore';
import type { MusicalPerformanceEvent, MusicalPerformancePlan, TriggerEvent } from './types';

function makeEvent(
  id: string,
  atNum: number,
  atDen = 1,
  durNum = 1,
  durDen = 2,
  busId = 'track-1'
): MusicalPerformanceEvent {
  return {
    id,
    at: musicalPosition(atNum, atDen),
    duration: musicalDuration(durNum, durDen),
    pitch: edoPitch(12, 0),
    velocity: 0.8,
    instrumentId: 'preview.triangle',
    busId,
    provenance: [],
  };
}

function makePlan(
  events: MusicalPerformanceEvent[],
  durationQuarters = 4,
  bpm = 120
): MusicalPerformancePlan {
  return {
    id: 'scene-plan',
    sourceId: 'scene-1',
    timebase: {
      kind: 'musical',
      timeline: {
        ...defaultMusicalTimeline,
        tempoMap: [{ at: musicalPosition(0), bpm }],
      },
    },
    duration: musicalDuration(durationQuarters),
    warnings: [],
    events,
  };
}

describe('RollingScheduler & TransportStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('converts between quarters and seconds accurately across tempo changes', () => {
    const tempoMap = [
      { at: musicalPosition(0), bpm: 120 },
      { at: musicalPosition(2), bpm: 60 },
    ];
    expect(quartersToSeconds(2, tempoMap)).toBeCloseTo(1.0);
    expect(quartersToSeconds(3, tempoMap)).toBeCloseTo(2.0);
    expect(secondsToQuarters(2.0, tempoMap)).toBeCloseTo(3);
  });

  it('plays from seeked playhead, advances playhead, and stops cleanly at end when loop is off', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    let audioNow = 10;
    const triggered: { busId: string; event: TriggerEvent; time: number }[] = [];
    const releaseAllChannels = vi.fn();
    const onComplete = vi.fn();
    const plan = makePlan([makeEvent('e0', 0), makeEvent('e2', 2), makeEvent('e3', 3)], 4, 120);

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: (busId, event, time) => triggered.push({ busId, event, time }),
      releaseAllChannels,
      onComplete,
    });

    // Seek to quarter 2 before starting -> e0 is skipped, e2 triggers immediately
    store.setPlayheadQuarters(2);
    scheduler.start();
    expect(store.getSnapshot().playing).toBe(true);
    expect(triggered).toHaveLength(1);
    expect(triggered[0].time).toBeCloseTo(10.02);

    // Advance 0.5 s (= 1 quarter at 120 BPM) -> e3 triggers in lookahead
    audioNow += 0.5;
    vi.advanceTimersByTime(500);
    expect(triggered).toHaveLength(2);
    expect(triggered[1].time).toBeCloseTo(10.52);
    expect(store.getSnapshot().playheadQuarters).toBeCloseTo(2.96, 1);

    // Advance past end of 4-quarter plan (1.02 s total from quarter 2)
    audioNow += 0.6;
    vi.advanceTimersByTime(600);
    expect(store.getSnapshot().playing).toBe(false);
    expect(store.getSnapshot().playheadQuarters).toBe(4);
    expect(onComplete).toHaveBeenCalledOnce();
    expect(releaseAllChannels).toHaveBeenCalled();
  });

  it('open-ended: an empty plan keeps the playhead running until stopped (Space always plays)', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    let audioNow = 10;
    const onComplete = vi.fn();
    const plan = makePlan([], 0, 120);
    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: () => undefined,
      releaseAllChannels: vi.fn(),
      openEnded: true,
      onComplete,
    });
    scheduler.start();
    expect(store.getSnapshot().playing).toBe(true);
    // 2 s at 120 BPM = 4 quarters, in 0.25 s steps (a jump over 1 s is treated as a stall): still running,
    // playhead moving, never "complete".
    for (let step = 0; step < 8; step += 1) {
      audioNow += 0.25;
      vi.advanceTimersByTime(250);
    }
    expect(store.getSnapshot().playing).toBe(true);
    expect(store.getSnapshot().playheadQuarters).toBeGreaterThan(3);
    expect(onComplete).not.toHaveBeenCalled();
    scheduler.dispose();
  });

  it('wraps across loop boundaries without duplicating or dropping events', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    store.setLoop({ enabled: true, startQuarters: 1, endQuarters: 2 });
    store.setPlayheadQuarters(1.8);

    let audioNow = 5;
    const triggered: { time: number }[] = [];
    // Events at quarter 1 (loop start) and quarter 1.9 (near loop end)
    const plan = makePlan([makeEvent('e1', 1), makeEvent('e19', 19, 10, 1, 10)], 4, 120);

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: (_busId, _event, time) => triggered.push({ time }),
      releaseAllChannels: vi.fn(),
    });

    scheduler.start();
    // At 120 BPM, 0.2 quarters = 0.1 s. Within 0.15 s lookahead: triggers e19 (at 5.02 + 0.05 = 5.07)
    // AND wraps to quarter 1.0 triggering e1 (at 5.02 + 0.10 = 5.12) in the first lookahead!
    expect(triggered).toHaveLength(2);
    expect(triggered[0].time).toBeCloseTo(5.07);
    expect(triggered[1].time).toBeCloseTo(5.12);

    // Next small tick: neither e19 nor e1 duplicates
    audioNow += 0.05;
    vi.advanceTimersByTime(50);
    expect(triggered).toHaveLength(2);

    // Full second loop pass (0.5 s per 1-quarter loop)
    audioNow += 0.5;
    vi.advanceTimersByTime(500);
    expect(triggered).toHaveLength(4);
    scheduler.dispose();
  });

  it('picks up live note edits and mutes mid-playback without restarting', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    let audioNow = 0;
    const triggered: { busId: string; event: TriggerEvent; time: number }[] = [];
    const releaseChannel = vi.fn();

    let currentPlan = makePlan([makeEvent('e0', 0, 1, 2, 1, 'track-1')], 4, 120);

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => currentPlan,
      getAudioTime: () => audioNow,
      triggerAt: (busId, event, time) => triggered.push({ busId, event, time }),
      releaseAllChannels: vi.fn(),
      releaseChannel,
    });

    scheduler.start();
    expect(triggered).toHaveLength(1);

    // User mutes track-1 (removing e0) and adds e1 on track-2 at quarter 0.5 while playing
    currentPlan = makePlan([makeEvent('e1', 1, 2, 1, 2, 'track-2')], 4, 120);
    audioNow += 0.15; // 0.3 quarters in; e1 at 0.5 quarters (0.25 s) enters lookahead
    vi.advanceTimersByTime(150);

    expect(releaseChannel).toHaveBeenCalledWith('track-1');
    expect(triggered).toHaveLength(2);
    expect(triggered[1].busId).toBe('track-2');
    expect(triggered[1].time).toBeCloseTo(0.27);

    // Seeking mid-playback resets active channels and resumes from new cursor
    scheduler.seek(0);
    audioNow += 0.15;
    vi.advanceTimersByTime(150);
    expect(triggered).toHaveLength(3);
    expect(triggered[2].busId).toBe('track-2');
    scheduler.dispose();
  });

  it('resyncs clock on cold-start jump / stall without teleporting playhead to end', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    let audioNow = 0;
    const onComplete = vi.fn();
    const onUnderrun = vi.fn();
    const plan = makePlan([makeEvent('e0', 0), makeEvent('e2', 2), makeEvent('e3', 3)], 4, 120);

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: () => undefined,
      releaseAllChannels: vi.fn(),
      onComplete,
      onUnderrun,
    });

    scheduler.start();
    // Simulate a 5-second AudioContext clock jump on cold page reload (longer than the 2s plan)
    audioNow = 5.0;
    vi.advanceTimersByTime(25);

    expect(store.getSnapshot().playing).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();
    expect(onUnderrun).toHaveBeenCalled();
    expect(store.getSnapshot().playheadQuarters).toBeLessThan(2);
    scheduler.dispose();
  });

  it('does not prematurely finish or jump to end at non-power-of-two BPM (e.g. 92 BPM) due to floating-point rounding', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    let audioNow = 0.488;
    const onComplete = vi.fn();
    const plan = makePlan([makeEvent('e0', 0), makeEvent('e4', 4)], 128, 92);

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: () => undefined,
      releaseAllChannels: vi.fn(),
      onComplete,
    });

    scheduler.start();
    // Advance in realistic ~25ms audio steps for 10 seconds (~15 beats of a 128-beat plan at 92 BPM).
    for (let i = 0; i < 400; i += 1) {
      audioNow += 0.025;
      vi.advanceTimersByTime(25);
    }

    expect(onComplete).not.toHaveBeenCalled();
    expect(store.getSnapshot().playing).toBe(true);
    expect(store.getSnapshot().playheadQuarters).toBeGreaterThan(10);
    expect(store.getSnapshot().playheadQuarters).toBeLessThan(25);
    scheduler.dispose();
  });

  it('does not spuriously wrap loop mid-region at non-power-of-two BPM (92 BPM)', () => {
    vi.useFakeTimers();
    const store = createTransportStore();
    store.setLoop({ enabled: true, startQuarters: 0, endQuarters: 16 });
    let audioNow = 0.488;
    const triggered: number[] = [];
    const plan = makePlan(
      [makeEvent('e0', 0), makeEvent('e4', 4), makeEvent('e8', 8), makeEvent('e12', 12)],
      16,
      92
    );

    const scheduler = new RollingScheduler({
      store,
      getPlan: () => plan,
      getAudioTime: () => audioNow,
      triggerAt: (_bus, event) => triggered.push(event.pitch.kind === 'edo' ? 1 : 0),
      releaseAllChannels: vi.fn(),
    });

    scheduler.start();
    // 10 seconds at 92 BPM is ~15.33 beats (< 16), so it should NOT wrap back to 0 yet.
    let prevQ = 0;
    for (let i = 0; i < 400; i += 1) {
      audioNow += 0.025;
      vi.advanceTimersByTime(25);
      const q = store.getSnapshot().playheadQuarters;
      expect(q).toBeGreaterThanOrEqual(prevQ - 1e-6);
      prevQ = q;
    }

    expect(triggered).toHaveLength(4);
    scheduler.dispose();
  });
});
