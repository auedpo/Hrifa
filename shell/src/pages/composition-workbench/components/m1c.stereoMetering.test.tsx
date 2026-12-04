import { fireEvent, render, screen, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersistentAudioGraph } from '../audio/audioGraph';
import { ToneAudioEngine } from '../audio/ToneAudioEngine';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { writeSceneSession } from '../scene/sceneSession';
import { collectionBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { createMeterChannelState, resetMeterClip, stepMeterChannel } from './meterBallistics';
import { MixerPanel } from './MixerPanel';
import { VuGainPill } from './VuGainPill';

const frameSubscribers = new Set<(nowMs: number) => void>();

vi.mock('../../../lib/core', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/core')>('../../../lib/core');
  return {
    ...actual,
    subscribeFrame: (cb: (nowMs: number) => void) => {
      frameSubscribers.add(cb);
      return {
        terminate: () => {
          frameSubscribers.delete(cb);
        },
      };
    },
  };
});

const stereoEngineState = {
  channelStereo: new Map<string, [number, number]>(),
  masterStereo: [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY] as [number, number],
  reset() {
    this.channelStereo.clear();
    this.masterStereo = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  },
};

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return {
    useAudioEngine: () => ({
      ...mockEngine,
      getChannelMeterDb: (busId: string) => {
        const [l, r] = stereoEngineState.channelStereo.get(busId) ?? [
          Number.NEGATIVE_INFINITY,
          Number.NEGATIVE_INFINITY,
        ];
        return Math.max(l, r);
      },
      getMasterMeterDb: () => Math.max(...stereoEngineState.masterStereo),
      getChannelMeterStereoDb: (busId: string): [number, number] =>
        stereoEngineState.channelStereo.get(busId) ?? [
          Number.NEGATIVE_INFINITY,
          Number.NEGATIVE_INFINITY,
        ],
      getMasterMeterStereoDb: (): [number, number] => stereoEngineState.masterStereo,
    }),
  };
});

function createStereoFakeTone() {
  const meters: FakeMeter[] = [];

  class FakeGain {
    gain = {
      value: 1,
      rampTo: vi.fn((v: number) => {
        this.gain.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        this.gain.value = v;
      }),
      setValueAtTime: vi.fn((v: number) => {
        this.gain.value = v;
      }),
      cancelScheduledValues: vi.fn(),
    };
    sourcePan?: FakePanner;
    sourceGain?: FakeGain;
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    disconnect = vi.fn(() => {
      this.connectedTo = [];
    });
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      if (dest instanceof FakeGain) {
        dest.sourceGain = this;
      } else if (dest instanceof FakeMeter) {
        dest.sourceGain = this;
      }
      return this;
    });
    toDestination = vi.fn(() => this);
    constructor(public value: number) {
      this.gain.value = value;
    }
  }

  class FakePanner {
    pan = {
      value: 0,
      rampTo: vi.fn((v: number) => {
        this.pan.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        this.pan.value = v;
      }),
    };
    connectedTo: unknown[] = [];
    dispose = vi.fn();
    connect = vi.fn((dest: unknown) => {
      this.connectedTo.push(dest);
      if (dest instanceof FakeGain) {
        dest.sourcePan = this;
      }
      return this;
    });
    constructor(value: number) {
      this.pan.value = value;
    }
  }

  class FakeMeter {
    opts: { channelCount?: number } | undefined;
    sourceGain?: FakeGain;
    manualStereo?: [number, number];
    dispose = vi.fn();
    connect = vi.fn(() => this);
    getValue = vi.fn(() => {
      if (this.manualStereo) {
        return this.manualStereo;
      }
      const pan = this.sourceGain?.sourcePan?.pan.value ?? 0;
      const gainLinear = Math.max(0.0001, this.sourceGain?.gain.value ?? 1);
      const lGain = gainLinear * Math.max(0.01, (1 - pan) / 2);
      const rGain = gainLinear * Math.max(0.01, (1 + pan) / 2);
      return [20 * Math.log10(lGain), 20 * Math.log10(rGain)];
    });
    constructor(opts?: { channelCount?: number }) {
      this.opts = opts;
      meters.push(this);
    }
  }

  return {
    tone: {
      start: vi.fn().mockResolvedValue(undefined),
      now: vi.fn(() => 10),
      Gain: FakeGain,
      Panner: FakePanner,
      Meter: FakeMeter,
      Limiter: class {
        toDestination = vi.fn(() => this);
        dispose = vi.fn();
      },
      connect: (a: { connect?: (b: unknown) => void }, b: unknown) => a.connect?.(b),
    },
    meters,
  };
}

function flushFrames(nowMs: number) {
  for (const cb of frameSubscribers) {
    cb(nowMs);
  }
}

function parseClipInsetPct(clipPath: string): number {
  const nums = clipPath.match(/[\d.]+/g);
  if (!nums || nums.length === 0) {
    return 100;
  }
  return Number(nums[0]);
}

describe('M1c: real stereo L/R metering & clip-hold reset', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    frameSubscribers.clear();
    stereoEngineState.reset();
  });

  it('configures 2-channel Tone.Meters on all buses and returns independent L/R dB for pan = -1', async () => {
    const fake = createStereoFakeTone();
    const graph = new PersistentAudioGraph();
    graph.attach(fake.tone as never);

    graph.configureGroupBus('grp-1', { parentGroupId: null, gain: 1, pan: 0 });
    graph.configureGroupBus('ret-1', { parentGroupId: null, gain: 1, pan: 0, isReturn: true });
    graph.configureChannel('t1', { gain: 1, pan: -1 });

    expect(fake.meters.length).toBeGreaterThanOrEqual(4);
    for (const meter of fake.meters) {
      expect(meter.opts).toEqual({ channelCount: 2 });
    }

    const [leftDb, rightDb] = graph.getChannelMeterStereoDb('t1');
    expect(leftDb).toBeGreaterThan(rightDb);
    expect(leftDb).toBeGreaterThan(-3);
    expect(rightDb).toBeLessThan(-30);
    expect(graph.getChannelMeterDb('t1')).toBeCloseTo(Math.max(leftDb, rightDb), 5);

    // Master meter stereo pass-through on both PersistentAudioGraph and ToneAudioEngine
    fake.meters[0]!.manualStereo = [-1.5, -18.0];
    expect(graph.getMasterMeterStereoDb()).toEqual([-1.5, -18.0]);
    expect(graph.getMasterMeterDb()).toBe(-1.5);

    graph.dispose();

    const engineFake = createStereoFakeTone();
    const engine = new ToneAudioEngine(async () => engineFake.tone as never);
    await engine.ensureReady();
    engine.configureChannel('t-pan', { gain: 1, pan: 1 });
    const [eL, eR] = engine.getChannelMeterStereoDb('t-pan');
    expect(eR).toBeGreaterThan(eL);
    engineFake.meters[0]!.manualStereo = [-12, -2];
    expect(engine.getMasterMeterStereoDb()).toEqual([-12, -2]);
    engine.dispose();
  });

  it('latches clip state on >= 0 dBFS peaks across decay until resetMeterClip is called', () => {
    const ch = createMeterChannelState();
    expect(ch.clipped).toBe(false);

    stepMeterChannel(ch, 100, 16, 0.25);
    expect(ch.clipped).toBe(true);

    // Signal falls silent; clip LED remains latched until explicitly reset
    stepMeterChannel(ch, 0, 50, Number.NEGATIVE_INFINITY);
    expect(ch.clipped).toBe(true);

    expect(resetMeterClip(ch)).toBe(true);
    expect(ch.clipped).toBe(false);
    expect(resetMeterClip(ch)).toBe(false);
  });

  it('drives independent L/R bars (without 0.98 fake) and resets clip LED on click in VuGainPill', () => {
    const onChange = vi.fn();
    render(<VuGainPill busId="t1" label="Lead" gainDb={0} onChange={onChange} />);

    // Pan-left signal: L = -3 dB (~86.4%), R = -24 dB (~54.5%)
    stereoEngineState.channelStereo.set('t1', [-3, -24]);
    flushFrames(16);

    const bars = Array.from(document.querySelectorAll('[class*="vuBar"]')) as HTMLDivElement[];
    expect(bars).toHaveLength(2);
    // Horizontal inset(0 right% 0 0): smaller right-inset = longer bar
    const rightInsetL = Number(bars[0]!.style.clipPath.match(/[\d.]+/g)?.[1] ?? 100);
    const rightInsetR = Number(bars[1]!.style.clipPath.match(/[\d.]+/g)?.[1] ?? 100);
    expect(rightInsetL).toBeLessThan(rightInsetR - 20);

    // Clip LED latches on >= 0 dBFS and resets on click without committing gain changes
    const clipBtn = document.querySelector('[data-role="vu-clip"]') as HTMLButtonElement;
    expect(clipBtn.dataset.clipped).toBe('false');

    stereoEngineState.channelStereo.set('t1', [0.5, -18]);
    flushFrames(32);
    expect(clipBtn.dataset.clipped).toBe('true');

    fireEvent.click(clipBtn);
    expect(clipBtn.dataset.clipped).toBe('false');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drives independent L/R columns and resets clip LED on click in MixerPanel', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['kick']),
      trackBlock('kick', false, 'kick'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 'kick' });

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <MixerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const kickVu = await screen.findByRole('slider', { name: 'VU meter gain kick' });
    const masterVu = screen.getByRole('slider', { name: 'VU meter gain Master' });

    stereoEngineState.channelStereo.set('kick', [-2, -20]);
    stereoEngineState.masterStereo = [0.4, -12];
    flushFrames(16);

    const kickBars = Array.from(
      kickVu.querySelectorAll('[class*="meterFill"]')
    ) as HTMLDivElement[];
    expect(kickBars).toHaveLength(2);
    // Vertical inset(top% 0 0 0): smaller top-inset = taller bar
    const topInsetL = parseClipInsetPct(kickBars[0]!.style.clipPath);
    const topInsetR = parseClipInsetPct(kickBars[1]!.style.clipPath);
    expect(topInsetL).toBeLessThan(topInsetR - 15);

    const masterClip = within(masterVu).getByRole('button', {
      name: 'Reset clip indicator for VU meter gain Master',
    });
    expect(masterClip).toHaveAttribute('data-clipped', 'true');
    expect(masterClip.textContent).toBe('+0.4 dB');

    // Hovering the peak readout reveals the Bitwig-style Peak / RMS / Peak Hold telemetry card
    fireEvent.pointerEnter(masterClip);
    const card = within(masterVu).getByText('Peak Hold').closest('[data-role="vu-hover-card"]');
    expect(card?.textContent).toContain('+0.4 dB');
    fireEvent.pointerLeave(masterClip);
    expect(document.querySelector('[data-role="vu-hover-card"]')).toBeNull();

    // Signal returns below 0 dBFS -> LED remains latched until clicked
    stereoEngineState.masterStereo = [-18, -18];
    flushFrames(32);
    expect(masterClip).toHaveAttribute('data-clipped', 'true');

    fireEvent.click(masterClip);
    expect(masterClip).toHaveAttribute('data-clipped', 'false');
    expect(masterClip.textContent).toBe('-∞ dB');
  });
});
