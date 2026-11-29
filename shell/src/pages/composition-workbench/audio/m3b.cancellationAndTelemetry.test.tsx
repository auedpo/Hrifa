import { act, fireEvent, render, screen, waitFor } from '@test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioContextHost } from '../../../lib/audio';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { AudioOutputControl } from '../components/AudioOutputControl';
import { WorkbenchStatusBar } from '../components/WorkbenchStatusBar';
import { defaultMusicalTimeline, musicalDuration, musicalPosition } from '../musicalTime';
import {
  audioTelemetryStore,
  beginAudioLoad,
  reportAudioUnderrun,
  resetAudioTelemetry,
  updateAudioLoadProgress,
} from './audioTelemetryStore';
import { RollingScheduler } from './rollingScheduler';
import { ToneAudioEngine } from './ToneAudioEngine';
import { createTransportStore } from './transportStore';
import type {
  MusicalPerformanceEvent,
  MusicalPerformancePlan,
  SecondsPerformancePlan,
} from './types';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeToneModule() {
  const scheduled: { callback(time: number): void; time: number }[] = [];
  const transport = {
    PPQ: 960,
    ticks: 0,
    state: 'stopped' as 'stopped' | 'started',
    loop: false,
    loopStart: '',
    loopEnd: '',
    bpm: { value: 120, setValueAtTime: vi.fn() },
    schedule: vi.fn((cb: (t: number) => void, time: number) => {
      scheduled.push({ callback: cb, time });
      return scheduled.length;
    }),
    clear: vi.fn(),
    start: vi.fn(() => {
      transport.state = 'started';
    }),
  };

  class FakeGain {
    gain = { rampTo: vi.fn(), value: 1 };
    input = {};
    dispose = vi.fn();
    disconnect = vi.fn();
    connect = vi.fn(() => this);
    constructor(public value = 1) {
      this.gain.value = value;
    }
    toDestination() {
      return this;
    }
  }

  class FakePlayer {
    start = vi.fn();
    stop = vi.fn();
    dispose = vi.fn();
    connect = vi.fn(() => this);
  }

  class FakePolySynth {
    triggerAttackRelease = vi.fn();
    releaseAll = vi.fn();
    dispose = vi.fn();
    connect() {
      return this;
    }
  }

  return {
    start: vi.fn().mockResolvedValue(undefined),
    now: vi.fn(() => 10),
    Gain: FakeGain,
    PolySynth: FakePolySynth,
    Synth: class {},
    MembraneSynth: class {},
    Ticks: vi.fn((value: number) => value),
    Player: FakePlayer,
    getContext: vi.fn(() => ({
      sampleRate: 48000,
      rawContext: {
        currentTime: 10,
        createBuffer: (_ch: number, len: number) => ({
          getChannelData: () => new Float32Array(len),
        }),
      },
    })),
    getTransport: vi.fn(() => transport),
  };
}

function sampledPlan(sourceId: string): SecondsPerformancePlan {
  return {
    id: `${sourceId}:plan`,
    sourceId,
    timebase: { kind: 'seconds' },
    durationSeconds: 1,
    warnings: [],
    events: [
      {
        id: `${sourceId}:evt`,
        atSeconds: 0,
        durationSeconds: 0.4,
        pitch: edoPitch(12, 0),
        velocity: 0.8,
        instrumentId: 'gm.piano',
        busId: 'preview',
        provenance: [],
      },
    ],
  };
}

function schedulerEvent(id: string, atNum: number): MusicalPerformanceEvent {
  return {
    id,
    at: musicalPosition(atNum, 1),
    duration: musicalDuration(1, 2),
    pitch: edoPitch(12, 0),
    velocity: 0.8,
    instrumentId: 'preview.triangle',
    busId: 'track-1',
    provenance: [],
  };
}

function schedulerPlan(events: MusicalPerformanceEvent[]): MusicalPerformancePlan {
  return {
    id: 'm3b-plan',
    sourceId: 'scene-1',
    timebase: {
      kind: 'musical',
      timeline: { ...defaultMusicalTimeline, tempoMap: [{ at: musicalPosition(0), bpm: 120 }] },
    },
    duration: musicalDuration(8),
    warnings: [],
    events,
  };
}

afterEach(() => {
  resetAudioTelemetry();
  vi.useRealTimers();
});

describe('M3b: Async cancellation, sinkId switching, and overload telemetry', () => {
  it('aborts an in-flight overlapping play() request without creating a zombie session', async () => {
    const toneModule = createFakeToneModule();
    const readyGate = createDeferred<void>();
    const startSpy = vi.fn();

    const engine = new ToneAudioEngine(
      async () => toneModule as never,
      async () =>
        ({
          Soundfont: () => ({
            ready: readyGate.promise,
            start: startSpy,
            stop: vi.fn(),
          }),
        }) as never
    );

    const firstPlay = engine.play({ plan: sampledPlan('scene-a') });
    await waitFor(() => {
      expect(audioTelemetryStore.get().loading.activeCount).toBe(1);
    });

    // Superseding play() for the same source aborts the first pending request cleanly.
    const secondPlay = engine.play({ plan: sampledPlan('scene-a') });
    await expect(firstPlay).rejects.toMatchObject({ name: 'AbortError' });

    readyGate.resolve();
    const session = await secondPlay;
    expect(session.active).toBe(true);
    expect(audioTelemetryStore.get().loading.activeCount).toBe(0);
    engine.dispose();
  });

  it('aborts pending play() on stopSource() cleanly', async () => {
    const toneModule = createFakeToneModule();
    const readyGate = createDeferred<void>();
    const engine = new ToneAudioEngine(
      async () => toneModule as never,
      async () =>
        ({
          Soundfont: () => ({
            ready: readyGate.promise,
            start: vi.fn(),
            stop: vi.fn(),
          }),
        }) as never
    );

    const pending = engine.play({ plan: sampledPlan('scene-stop') });
    await waitFor(() => {
      expect(audioTelemetryStore.get().loading.activeCount).toBe(1);
    });

    engine.stopSource('scene-stop');
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(engine.playing).toBe(false);
    expect(audioTelemetryStore.get().loading.activeCount).toBe(0);
    engine.dispose();
  });

  it('reports scheduler underruns via RollingScheduler.onUnderrun on stalls and dropped events', () => {
    const store = createTransportStore();
    let audioNow = 0;
    const onUnderrun = vi.fn();
    const scheduler = new RollingScheduler({
      store,
      getPlan: () => schedulerPlan([schedulerEvent('n1', 0), schedulerEvent('n2', 4)]),
      getAudioTime: () => audioNow,
      triggerAt: vi.fn(),
      releaseAllChannels: vi.fn(),
      setInterval: () => 1,
      clearInterval: () => undefined,
      onUnderrun,
    });

    scheduler.start();
    expect(onUnderrun).not.toHaveBeenCalled();

    // Advance clock past STALL_FAST_FORWARD_SECONDS (1.0s) to trigger stall fast-forward underrun.
    audioNow = 1.6;
    scheduler.tick();
    expect(scheduler.underrunCount).toBeGreaterThanOrEqual(1);
    expect(onUnderrun).toHaveBeenCalledWith(scheduler.underrunCount);
    scheduler.dispose();
  });

  it('displays loading progress and click-to-reset underruns in WorkbenchStatusBar', () => {
    const finish = beginAudioLoad('sf2:1:scene-1', 'Rendering SoundFont…', 0.4);
    reportAudioUnderrun(2);

    render(
      <WorkbenchStatusBar
        inspectorOpen={false}
        onToggleInspector={() => undefined}
        settingsOpen={false}
        onToggleSettings={() => undefined}
      />
    );

    const loadingBadge = screen.getByText(/Rendering SoundFont… 40%/i);
    expect(loadingBadge).toBeTruthy();

    act(() => {
      updateAudioLoadProgress('sf2:1:scene-1', 0.75);
    });
    expect(screen.getByText(/Rendering SoundFont… 75%/i)).toBeTruthy();

    act(() => {
      finish();
    });
    expect(screen.queryByText(/Rendering SoundFont/i)).toBeNull();

    const underrunButton = screen.getByRole('button', { name: /Underruns: 2/i });
    fireEvent.click(underrunButton);
    expect(screen.queryByRole('button', { name: /Underruns:/i })).toBeNull();
    expect(audioTelemetryStore.get().underrunCount).toBe(0);
  });

  it('switches audio hardware output via AudioOutputControl and renders fallback when unsupported', async () => {
    let sink = '';
    const setSinkId = vi.fn(async (next: string) => {
      sink = next;
      return true;
    });
    const host: Pick<AudioContextHost, 'supportsSinkId' | 'getSinkId' | 'setSinkId'> = {
      supportsSinkId: () => true,
      getSinkId: () => sink,
      setSinkId,
    };

    const { rerender } = render(
      <AudioOutputControl
        host={host}
        enumerateDevices={async () => [
          { deviceId: 'default', kind: 'audiooutput', label: 'Default' },
          { deviceId: 'monitors-1', kind: 'audiooutput', label: 'Studio Monitors' },
        ]}
      />
    );

    const selectInput = await screen.findByRole('combobox', { name: 'Audio output' });
    fireEvent.click(selectInput);
    const option = await screen.findByRole('option', { name: 'Studio Monitors' });
    fireEvent.click(option);

    await waitFor(() => {
      expect(setSinkId).toHaveBeenCalledWith('monitors-1');
    });

    const unsupportedHost: Pick<AudioContextHost, 'supportsSinkId' | 'getSinkId' | 'setSinkId'> = {
      supportsSinkId: () => false,
      getSinkId: () => '',
      setSinkId: async () => false,
    };
    rerender(<AudioOutputControl host={unsupportedHost} />);
    expect(
      screen.getByText(/System default \(output switching unsupported in this browser\)/i)
    ).toBeTruthy();
  });
});
