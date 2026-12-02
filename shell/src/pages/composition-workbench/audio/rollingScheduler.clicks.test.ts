import { afterEach, describe, expect, it, vi } from 'vitest';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { defaultMusicalTimeline, musicalDuration, musicalPosition } from '../musicalTime';
import { defaultSoundSettings } from '../sounds';
import { RollingScheduler, type SchedulerClicks } from './rollingScheduler';
import { createTransportStore } from './transportStore';
import type { MusicalPerformanceEvent, MusicalPerformancePlan, TriggerEvent } from './types';

const ACCENT_SECONDS = 0.05;

function makePlan(
  events: MusicalPerformanceEvent[],
  durationQuarters: number
): MusicalPerformancePlan {
  return {
    id: 'scene-plan',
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

function noteAt(id: string, quarters: number): MusicalPerformanceEvent {
  return {
    id,
    at: musicalPosition(quarters),
    duration: musicalDuration(1, 2),
    pitch: edoPitch(12, 0),
    velocity: 0.8,
    instrumentId: 'preview.triangle',
    busId: 'track-1',
    provenance: [],
  };
}

interface Call {
  busId: string;
  event: TriggerEvent;
  time: number;
}

function setUp(
  options: {
    clicks?: Partial<SchedulerClicks>;
    plan?: MusicalPerformancePlan;
    openEnded?: boolean;
    playhead?: number;
  } = {}
) {
  vi.useFakeTimers();
  const store = createTransportStore();
  const state = { audioNow: 10, plan: options.plan ?? makePlan([], 0) };
  const clicks: SchedulerClicks = {
    meter: '4/4',
    metronome: true,
    countIn: false,
    gain: 0.6,
    sounds: defaultSoundSettings.metronome,
    ...options.clicks,
  };
  const calls: Call[] = [];
  const releaseAllChannels = vi.fn();
  const cancelNote = vi.fn();
  const releaseChannel = vi.fn();
  const scheduler = new RollingScheduler({
    store,
    getPlan: () => state.plan,
    getClicks: () => clicks,
    getAudioTime: () => state.audioNow,
    triggerAt: (busId, event, time) => calls.push({ busId, event, time }),
    releaseAllChannels,
    releaseChannel,
    cancelNote,
    openEnded: options.openEnded ?? options.plan === undefined,
  });
  store.setPlayheadQuarters(options.playhead ?? 0);
  const advance = (seconds: number) => {
    const steps = Math.round(seconds / 0.1);
    for (let i = 0; i < steps; i += 1) {
      state.audioNow += 0.1;
      vi.advanceTimersByTime(100);
    }
  };
  const on = (bus: string) => calls.filter((call) => call.busId === bus);
  const quartersOf = (bus: string) =>
    on(bus).map((call) => Number(call.event.noteId?.split(':')[3]));
  const accentsOf = (bus: string) =>
    on(bus).map((call) => call.event.durationSeconds === ACCENT_SECONDS);
  return {
    store,
    state,
    clicks,
    calls,
    scheduler,
    advance,
    on,
    quartersOf,
    accentsOf,
    releaseAllChannels,
    cancelNote,
    releaseChannel,
  };
}

describe('RollingScheduler clicks', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('row 1: clicks every beat from bar 1, accent on 1, on an empty open-ended timeline, none doubled', () => {
    const h = setUp();
    h.scheduler.start();
    h.advance(2.2);
    expect(h.quartersOf('meter')).toEqual([0, 1, 2, 3, 4]);
    expect(h.accentsOf('meter')).toEqual([true, false, false, false, true]);
    expect(h.on('meter')[0].event.velocity).toBe(0.6);
    expect(h.on('meter')[1].time).toBeCloseTo(10.52);
    h.scheduler.stop();
  });

  it('row 2: a loop wrap repeats the first beat once, without a double click', () => {
    const h = setUp({ playhead: 4 });
    h.store.setLoop({ enabled: true, startQuarters: 4, endQuarters: 8 });
    h.scheduler.start();
    h.advance(4.3);
    const quarters = h.quartersOf('meter');
    expect(quarters.slice(0, 9)).toEqual([4, 5, 6, 7, 4, 5, 6, 7, 4]);
    const times = h.on('meter').map((call) => call.time);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i] - times[i - 1]).toBeCloseTo(0.5, 5);
    }
    h.scheduler.stop();
  });

  it('row 3: the grid is anchored at quarter 0, not at the press point', () => {
    const onBeat = setUp({ playhead: 6 });
    onBeat.scheduler.start();
    onBeat.advance(1.1);
    expect(onBeat.quartersOf('meter')).toEqual([6, 7, 8]);
    expect(onBeat.accentsOf('meter')).toEqual([false, false, true]);
    onBeat.scheduler.stop();

    const between = setUp({ playhead: 6.5 });
    between.scheduler.start();
    between.advance(0.7);
    expect(between.quartersOf('meter')).toEqual([7, 8]);
    expect(between.on('meter')[0].time).toBeCloseTo(10.02 + 0.25);
    between.scheduler.stop();
  });

  it('row 4: count-in from 3.1 plays 4 clicks, the playhead waits, the music starts one bar later', () => {
    const plan = makePlan([noteAt('n8', 8)], 12);
    const h = setUp({
      plan,
      playhead: 8,
      clicks: { countIn: true, metronome: false },
    });
    h.scheduler.start();
    expect(h.quartersOf('count-in')).toEqual([4, 5, 6, 7]);
    expect(h.accentsOf('count-in')).toEqual([true, false, false, false]);
    expect(h.on('count-in').map((call) => call.time)).toEqual([
      expect.closeTo(10.02, 5),
      expect.closeTo(10.52, 5),
      expect.closeTo(11.02, 5),
      expect.closeTo(11.52, 5),
    ]);
    h.advance(1.5);
    expect(h.store.getSnapshot().playheadQuarters).toBe(8);
    expect(h.on('track-1')).toHaveLength(0);
    h.advance(1);
    expect(h.on('track-1')).toHaveLength(1);
    expect(h.on('track-1')[0].time).toBeCloseTo(12.02);
    h.advance(0.5);
    expect(h.store.getSnapshot().playheadQuarters).toBeGreaterThan(8);
    h.scheduler.stop();
  });

  it('row 5: count-in from 2.3 plays the bar before it on the bar grid, 2.1 accented', () => {
    const h = setUp({ playhead: 6, clicks: { countIn: true, metronome: false } });
    h.scheduler.start();
    expect(h.quartersOf('count-in')).toEqual([2, 3, 4, 5]);
    expect(h.accentsOf('count-in')).toEqual([false, false, true, false]);
    h.scheduler.stop();
  });

  it('row 5: count-in from bar 1 counts back into negative positions on the same grid', () => {
    const h = setUp({ playhead: 0, clicks: { countIn: true, metronome: false } });
    h.scheduler.start();
    expect(h.quartersOf('count-in')).toEqual([-4, -3, -2, -1]);
    expect(h.accentsOf('count-in')).toEqual([true, false, false, false]);
    h.scheduler.stop();
  });

  it('row 6: no new count-in on a seek or a loop wrap', () => {
    const h = setUp({ playhead: 4, clicks: { countIn: true } });
    h.store.setLoop({ enabled: true, startQuarters: 4, endQuarters: 8 });
    h.scheduler.start();
    expect(h.on('count-in')).toHaveLength(4);
    h.advance(2.5);
    h.scheduler.seek(5);
    h.advance(2.5);
    expect(h.on('count-in')).toHaveLength(4);
    h.scheduler.stop();
  });

  it('row 6: Stop during the count-in releases everything and the playhead stays', () => {
    const h = setUp({ playhead: 8, clicks: { countIn: true } });
    h.scheduler.start();
    h.advance(0.5);
    h.releaseAllChannels.mockClear();
    h.scheduler.stop();
    expect(h.releaseAllChannels).toHaveBeenCalled();
    expect(h.store.getSnapshot().playing).toBe(false);
    expect(h.store.getSnapshot().playheadQuarters).toBe(8);
    const before = h.calls.length;
    h.advance(3);
    expect(h.calls).toHaveLength(before);
  });

  it('row 6: a seek during the count-in drops it, plays from the seek and the playhead stays there', () => {
    const h = setUp({ playhead: 8, clicks: { countIn: true } });
    h.scheduler.start();
    h.advance(0.5);
    h.releaseAllChannels.mockClear();
    const meterBefore = h.on('meter').length;
    h.scheduler.seek(2);
    expect(h.releaseAllChannels).toHaveBeenCalled();
    expect(h.store.getSnapshot().playheadQuarters).toBe(2);
    h.advance(0.6);
    expect(h.quartersOf('meter').slice(meterBefore)).toEqual([2, 3]);
    expect(h.on('count-in')).toHaveLength(4);
  });

  it('row 7: metronome and volume changes land on the next scheduled window', () => {
    const h = setUp();
    h.scheduler.start();
    h.advance(1);
    h.clicks.metronome = false;
    h.advance(0.3);
    const switchedOff = h.state.audioNow;
    h.advance(1.5);
    expect(h.on('meter').every((call) => call.time <= switchedOff + 0.2)).toBe(true);
    h.clicks.metronome = true;
    h.clicks.gain = 0.25;
    h.advance(1.1);
    const last = h.on('meter')[h.on('meter').length - 1];
    expect(last.time).toBeGreaterThan(switchedOff + 1);
    expect(last.event.velocity).toBe(0.25);
    h.scheduler.stop();
  });

  it('row 8: count-in clicks play with the metronome off, then no clicks', () => {
    const h = setUp({ playhead: 4, clicks: { countIn: true, metronome: false } });
    h.scheduler.start();
    h.advance(4);
    expect(h.on('count-in')).toHaveLength(4);
    expect(h.on('count-in')[0].event.velocity).toBe(0.6);
    expect(h.on('meter')).toHaveLength(0);
    h.scheduler.stop();
  });

  it('row 9: 6/8 clicks six eighths per bar with the accent on 1', () => {
    const h = setUp({ clicks: { meter: '6/8' } });
    h.scheduler.start();
    h.advance(1.7);
    expect(h.quartersOf('meter')).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(h.accentsOf('meter')).toEqual([true, false, false, false, false, false, true, false]);
    h.scheduler.stop();
  });

  it('click notes survive the plan reconcile (never cancelled)', () => {
    const h = setUp({ plan: makePlan([noteAt('n0', 0)], 8), openEnded: true });
    h.scheduler.start();
    h.advance(0.3);
    h.state.plan = makePlan([noteAt('n0', 0)], 8);
    h.advance(1);
    expect(h.cancelNote).not.toHaveBeenCalled();
    expect(h.releaseChannel).not.toHaveBeenCalled();
    h.scheduler.stop();
  });
});
