import { act, fireEvent, render, screen } from '@test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { rational } from '../musicalTime';
import {
  createSceneEvaluator,
  encodeStableValue,
  modifierStackCacheKey,
  placedEventsCacheKey,
  type SceneEvaluation,
} from '../scene/evaluateScene';
import { MELODICIZE_ID } from '../scene/modifiers';
import {
  claveBlock,
  collectionBlock,
  modifierOf,
  objectBlock,
  pitchClassesBlock,
  sceneBlock,
} from '../scene/sceneTestHelpers';
import { useScenePlayback } from '../scene/useScenePlayback';
import { AudioEngineProvider } from './AudioEngineProvider';
import type { SynthPatch } from './audioSchema';
import { sameSynthPatch } from './channelVoiceFactory';
import { transportStore } from './transportStore';
import type { AudioEngine, PlaybackRequest, PlaybackSession } from './types';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createStubEngine(
  playMock: (request: PlaybackRequest) => Promise<PlaybackSession>
): AudioEngine {
  const listeners = new Set<() => void>();
  return {
    playing: false,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async play(request) {
      return playMock(request);
    },
    stopSource: vi.fn(),
    stopAll: vi.fn(),
    setTransport: vi.fn(),
    clock: vi.fn(() => undefined),
    dispose: vi.fn(),
    ensureReady: vi.fn(async () => undefined),
    getAudioTime: vi.fn(() => 0),
    configureChannel: vi.fn(),
    removeChannel: vi.fn(),
    configureGroupBus: vi.fn(),
    removeGroupBus: vi.fn(),
    setMasterGainDb: vi.fn(),
    setMasterMute: vi.fn(),
    setChannelInserts: vi.fn(),
    setGroupInserts: vi.fn(),
    setReverbPreset: vi.fn(),
    getChannelMeterDb: vi.fn(() => -60),
    getMasterMeterDb: vi.fn(() => -60),
    setChannelParam: vi.fn(),
    noteOn: vi.fn(async () => undefined),
    noteOff: vi.fn(),
    glideVoice: vi.fn(),
    // Omit triggerAt so useScenePlayback uses the pending async engine.play path directly.
    triggerAt: undefined as unknown as AudioEngine['triggerAt'],
    releaseChannel: vi.fn(),
    releaseAllChannels: vi.fn(),
  };
}

function Harness({
  label,
  sceneId,
  evaluation,
}: {
  label: string;
  sceneId: string;
  evaluation: SceneEvaluation;
}) {
  const playback = useScenePlayback(sceneId, evaluation);
  return (
    <div>
      <button type="button" data-testid={`toggle-${label}`} onClick={() => void playback.toggle()}>
        {label}
      </button>
      <span data-testid={`starting-${label}`}>{playback.starting ? 'starting' : 'idle'}</span>
      <span data-testid={`playing-${label}`}>{playback.playing ? 'playing' : 'stopped'}</span>
    </div>
  );
}

afterEach(() => {
  transportStore.reset();
  vi.restoreAllMocks();
});

describe('M3c: Provider-scoped playback runtime and non-JSON cache/equality keys', () => {
  it('isolates pending playback state across sibling AudioEngineProvider mounts', async () => {
    const blocks = [
      claveBlock(),
      objectBlock('obj-1', { primaryDataRef: { id: 'clave' } }),
      collectionBlock('root-1', ['obj-1']),
      sceneBlock('shared-scene', 'root-1'),
    ];
    const evaluation = createSceneEvaluator().evaluate(blocks, 'shared-scene');

    const gateA = createDeferred<PlaybackSession>();
    const gateB = createDeferred<PlaybackSession>();
    const engineA = createStubEngine(() => gateA.promise);
    const engineB = createStubEngine(() => gateB.promise);

    const view = render(
      <CompositionSettingsProvider>
        <AudioEngineProvider engine={engineA}>
          <Harness label="a" sceneId="shared-scene" evaluation={evaluation} />
        </AudioEngineProvider>
        <AudioEngineProvider engine={engineB}>
          <Harness label="b" sceneId="shared-scene" evaluation={evaluation} />
        </AudioEngineProvider>
      </CompositionSettingsProvider>
    );

    expect(screen.getByTestId('starting-a').textContent).toBe('idle');
    expect(screen.getByTestId('starting-b').textContent).toBe('idle');

    // Starting the same scene id inside Provider A must not taint Provider B.
    fireEvent.click(screen.getByTestId('toggle-a'));
    expect(screen.getByTestId('starting-a').textContent).toBe('starting');
    expect(screen.getByTestId('playing-a').textContent).toBe('playing');
    expect(screen.getByTestId('starting-b').textContent).toBe('idle');
    expect(screen.getByTestId('playing-b').textContent).toBe('stopped');

    // Settling Provider A leaves Provider B untouched; Provider B can start independently.
    await act(async () => {
      gateA.resolve({
        id: 'sess-a',
        sourceId: 'shared-scene',
        active: true,
        setBusGain: vi.fn(),
        stop: vi.fn(),
      });
      await gateA.promise;
    });
    expect(screen.getByTestId('starting-a').textContent).toBe('idle');

    fireEvent.click(screen.getByTestId('toggle-b'));
    expect(screen.getByTestId('starting-b').textContent).toBe('starting');
    expect(screen.getByTestId('starting-a').textContent).toBe('idle');

    await act(async () => {
      gateB.resolve({
        id: 'sess-b',
        sourceId: 'shared-scene',
        active: true,
        setBusGain: vi.fn(),
        stop: vi.fn(),
      });
      await gateB.promise;
    });
    view.unmount();
  });

  it('compares all SynthPatch variants structurally without JSON.stringify', () => {
    const stringifySpy = vi.spyOn(JSON, 'stringify');

    const subA: SynthPatch = {
      kind: 'subtractive',
      oscillator: 'sawtooth',
      detuneCents: 7,
      subLevel: 0.4,
      filterCutoffHz: 1800,
      filterQ: 2,
      filterType: 'lowpass',
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.3 },
    };
    const subB: SynthPatch = { ...subA, envelope: { ...subA.envelope } };
    const subC: SynthPatch = { ...subA, subLevel: 0.8 };
    expect(sameSynthPatch(subA, subB)).toBe(true);
    expect(sameSynthPatch(subA, subC)).toBe(false);

    const addA: SynthPatch = {
      kind: 'additive',
      partials: [1, 0.5, 0.25],
      envelope: { attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.2 },
    };
    expect(
      sameSynthPatch(addA, { ...addA, partials: [1, 0.5, 0.25], envelope: { ...addA.envelope } })
    ).toBe(true);
    expect(sameSynthPatch(addA, { ...addA, partials: [1, 0.5] })).toBe(false);

    const samplerA: SynthPatch = {
      kind: 'sampler',
      baseUrl: '/samples/',
      sampleUrls: { C4: 'c4.wav', G4: 'g4.wav' },
      envelope: { attack: 0.01 },
    };
    const samplerB: SynthPatch = {
      kind: 'sampler',
      baseUrl: '/samples/',
      sampleUrls: { G4: 'g4.wav', C4: 'c4.wav' },
      envelope: { attack: 0.01 },
    };
    expect(sameSynthPatch(samplerA, samplerB)).toBe(true);
    expect(
      sameSynthPatch(samplerA, { ...samplerB, sampleUrls: { C4: 'c4.wav', G4: 'other.wav' } })
    ).toBe(false);

    const fmA: SynthPatch = {
      kind: 'fm',
      harmonicity: 2,
      modulationIndex: 4,
      carrierType: 'sine',
      modulatorType: 'triangle',
      envelope: { attack: 0.01, decay: 0.1, sustain: 0.7, release: 0.2 },
    };
    expect(sameSynthPatch(fmA, { ...fmA, envelope: { ...fmA.envelope } })).toBe(true);
    expect(sameSynthPatch(fmA, { ...fmA, modulationIndex: 5 })).toBe(false);

    const pluckA: SynthPatch = {
      kind: 'pluck',
      attackNoise: 1,
      dampeningHz: 3200,
      resonance: 0.85,
    };
    expect(sameSynthPatch(pluckA, { ...pluckA })).toBe(true);
    expect(sameSynthPatch(pluckA, { ...pluckA, resonance: 0.5 })).toBe(false);

    expect(stringifySpy).not.toHaveBeenCalled();
  });

  it('builds deterministic evaluateScene cache keys without invoking JSON.stringify', () => {
    const stringifySpy = vi.spyOn(JSON, 'stringify');

    const key1 = modifierStackCacheKey([
      { id: 'm1', type: 'transpose', mute: false, params: { semitones: 3, wrap: true }, refs: {} },
    ]);
    const key2 = modifierStackCacheKey([
      { id: 'm1', type: 'transpose', mute: false, params: { wrap: true, semitones: 3 }, refs: {} },
    ]);
    const key3 = modifierStackCacheKey([
      { id: 'm1', type: 'transpose', mute: false, params: { wrap: true, semitones: 4 }, refs: {} },
    ]);
    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
    expect(encodeStableValue({ a: 1, b: [true, 'x'] })).toBe(
      encodeStableValue({ b: [true, 'x'], a: 1 })
    );
    expect(
      placedEventsCacheKey('o1', rational(1, 2), rational(4), 'loop', rational(9, 2), rational(0))
    ).toBe('o1|1/2|4/1|loop|9/2|0/1');

    const evaluator = createSceneEvaluator();
    const pitchSet = pitchClassesBlock('ps-1', [0, 4, 7], 12);
    const modded = objectBlock('obj-m', {
      primaryDataRef: { id: 'clave' },
      duration: 8,
      modifiers: [modifierOf('m1', MELODICIZE_ID, { pitches: 'ps-1' })],
    });
    const scene = [
      claveBlock(),
      pitchSet,
      modded,
      collectionBlock('root-m', ['obj-m']),
      sceneBlock('scene-m', 'root-m'),
    ];
    const firstEval = evaluator.evaluate(scene, 'scene-m');
    const secondEval = evaluator.evaluate(scene, 'scene-m');
    expect(firstEval.plan.events.length).toBeGreaterThan(0);
    expect(secondEval.plan.events).toEqual(firstEval.plan.events);
    expect(stringifySpy).not.toHaveBeenCalled();
  });
});
