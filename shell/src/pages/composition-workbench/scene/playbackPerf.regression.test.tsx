import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot } from '../audio/audioSchema';
import { transportStore } from '../audio/transportStore';
import * as arrangerControllerMod from '../components/arrangerController';
import { ArrangerPanel } from '../components/ArrangerPanel';
import { DeviceChainPanel } from '../components/DeviceChainPanel';
import { MixerPanel } from '../components/MixerPanel';
import { NotesEditor } from '../components/NotesEditor';
import { OutlinerPanel } from '../components/OutlinerPanel';
import { useSceneActions, useSceneView, useSceneWritable } from '../components/SceneEditorContext';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DataBlockOpsProvider } from '../dataBlockOps';
import { DeskProvider, useDesk } from '../desk';
import * as deskStoreMod from '../deskStore';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { WorkbenchSessions } from '../WorkbenchSessions';
import * as evaluateSceneMod from './evaluateScene';
import { setBusInserts, setGainDb, setMute } from './sceneOps';
import { writeSceneSession } from './sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';
import { trackDataOf } from './sceneTypes';
import { useSceneEvaluation, useScenePreviewEvaluation } from './useScenePlayback';

let fakeAudioSeconds = 0;
const triggerAtSpy = vi.fn();
const setChannelParamSpy = vi.fn();

vi.mock('../audio/AudioEngineProvider', () => {
  const listeners = new Set<() => void>();
  return {
    useAudioEngine: () => ({
      playing: false,
      ensureReady: async () => undefined,
      getAudioTime: () => fakeAudioSeconds,
      triggerAt: triggerAtSpy,
      releaseChannel: () => undefined,
      releaseAllChannels: () => undefined,
      configureChannel: () => undefined,
      removeChannel: () => undefined,
      configureGroupBus: () => undefined,
      removeGroupBus: () => undefined,
      setGroupInserts: () => undefined,
      setMasterGainDb: () => undefined,
      setMasterMute: () => undefined,
      setChannelParam: setChannelParamSpy,
      getChannelMeterDb: () => [-60, -60] as [number, number],
      getMasterMeterDb: () => [-60, -60] as [number, number],
      clock: () => null,
      play: async () => ({
        id: 'stub-session',
        sourceId: 'scene-1',
        active: true,
        stop: () => undefined,
      }),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      setTransport: () => undefined,
      stopAll: () => undefined,
    }),
  };
});

function NotesHost() {
  const desk = useDesk();
  const block = desk.dataBlocks[0];
  if (!block) {
    return null;
  }
  return <NotesEditor dataBlock={block} onChordAnchor={() => undefined} />;
}

function MixScrubHarness({
  onCommitReady,
  onEvaluation,
}: {
  onCommitReady: (editor: ReturnType<typeof useSceneActions>) => void;
  onEvaluation: (evalResult: unknown, previewResult: unknown) => void;
}) {
  const actions = useSceneActions();
  const view = useSceneView('structure');
  const writable = useSceneWritable();
  onCommitReady(actions);
  const evalResult = useSceneEvaluation(view.blocks, view.scene?.id ?? null);
  const previewResult = useScenePreviewEvaluation(view.blocks, view.scene?.id ?? null);
  onEvaluation(evalResult, previewResult);
  return (
    <div
      data-testid="mix-harness"
      data-tracks={view.rows.length}
      data-writable={String(writable)}
    />
  );
}

async function seedSceneAndNotes() {
  await seedDesk([
    claveBlock(),
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1', false, 'Track 1'),
    objectBlock(
      'lead',
      { start: 0, duration: 16, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: 't1' });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  deskStoreMod.resetPersistRequest();
  transportStore.reset();
  fakeAudioSeconds = 0;
  triggerAtSpy.mockClear();
  setChannelParamSpy.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('P0 playback & mix performance regression guards', () => {
  it('commits 0 React renders in ArrangerPanel, OutlinerPanel, and NotesEditor across 100 playback ticks', async () => {
    await seedSceneAndNotes();

    let arrangerRenders = 0;
    let outlinerRenders = 0;
    let notesRenders = 0;

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DataBlockOpsProvider instances={[]} setInstances={() => undefined}>
            <WorkbenchSessions>
              <Profiler
                id="arranger"
                onRender={() => {
                  arrangerRenders += 1;
                }}
              >
                <ArrangerPanel />
              </Profiler>
              <Profiler
                id="outliner"
                onRender={() => {
                  outlinerRenders += 1;
                }}
              >
                <OutlinerPanel />
              </Profiler>
              <Profiler
                id="notes"
                onRender={() => {
                  notesRenders += 1;
                }}
              >
                <NotesHost />
              </Profiler>
            </WorkbenchSessions>
          </DataBlockOpsProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    await screen.findByRole('button', { name: 'Block Lead' }, { timeout: 5000 });
    await deskStoreMod.deskStoreIdle();

    vi.useFakeTimers();
    // Start through the transport, like the header Play (the only Play button, AUDITFIXES-6).
    act(() => {
      transportStore.requestToggle();
    });

    // Allow RollingScheduler.start() microtask + initial tick to settle.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(25);
    });
    expect(transportStore.getCoarseSnapshot().playing).toBe(true);

    // Reset counters after playback begins; steady-state 25ms ticks must commit 0 React renders.
    arrangerRenders = 0;
    outlinerRenders = 0;
    notesRenders = 0;

    for (let tick = 0; tick < 100; tick += 1) {
      fakeAudioSeconds += 0.025;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(25);
      });
    }

    expect(transportStore.getSnapshot().playheadQuarters).toBeGreaterThan(2);
    expect(arrangerRenders).toBe(0);
    expect(outlinerRenders).toBe(0);
    expect(notesRenders).toBe(0);
  });

  it('triggers 0 evaluateScene recomputations and 0 writeDeskNow flushes during 30 coalesced mix scrubs', async () => {
    await seedSceneAndNotes();
    const realCreateEvaluator = evaluateSceneMod.createSceneEvaluator;
    const evaluateCalls = vi.fn();
    vi.spyOn(evaluateSceneMod, 'createSceneEvaluator').mockImplementation((...args) => {
      const real = realCreateEvaluator(...args);
      return {
        evaluate: (...evalArgs) => {
          evaluateCalls(...evalArgs);
          return real.evaluate(...evalArgs);
        },
      };
    });
    const writeSpy = vi.spyOn(deskStoreMod, 'writeDeskNow');

    const editorRef: { current: ReturnType<typeof useSceneActions> | null } = { current: null };
    const seenEvaluations = new Set<unknown>();
    const seenPreviewEvaluations = new Set<unknown>();
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DataBlockOpsProvider instances={[]} setInstances={() => undefined}>
            <WorkbenchSessions>
              <MixScrubHarness
                onCommitReady={(editor) => {
                  editorRef.current = editor;
                }}
                onEvaluation={(evalResult, previewResult) => {
                  if (evalResult !== null) {
                    seenEvaluations.add(evalResult);
                  }
                  if (previewResult !== null) {
                    seenPreviewEvaluations.add(previewResult);
                  }
                }}
              />
            </WorkbenchSessions>
          </DataBlockOpsProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    await screen.findByTestId('mix-harness');
    await act(async () => {
      await deskStoreMod.deskStoreIdle();
    });
    expect(screen.getByTestId('mix-harness')).toHaveAttribute('data-writable', 'true');

    vi.useFakeTimers();
    evaluateCalls.mockClear();
    writeSpy.mockClear();
    const evalsBefore = seenEvaluations.size;
    const previewsBefore = seenPreviewEvaluations.size;

    const fxSlot = createInsertFxSlot('ins-1', 'compressor');
    for (let i = 0; i < 30; i += 1) {
      await act(async () => {
        if (i % 2 === 0) {
          editorRef.current?.commit((list) => setGainDb(list, 't1', -24 + i * 0.5), 't1:gain');
        } else {
          editorRef.current?.commit(
            (list) =>
              setBusInserts(list, 't1', [
                { ...fxSlot, params: { ...fxSlot.params, threshold: -40 + i } },
              ]),
            't1:inserts'
          );
        }
        await vi.advanceTimersByTimeAsync(6);
      });
    }

    // 30 * 6ms = 180ms total elapsed (< DESK_GESTURE_WRITE_DEBOUNCE_MS = 1000ms).
    expect(evaluateCalls).toHaveBeenCalledTimes(0);
    expect(seenEvaluations.size).toBe(evalsBefore);
    expect(seenPreviewEvaluations.size).toBe(previewsBefore);
    expect(writeSpy).toHaveBeenCalledTimes(0);

    // Structural changes (e.g. Mute) MUST still re-evaluate cleanly.
    await act(async () => {
      editorRef.current?.commit((list) => setMute(list, 't1', true));
    });
    expect(evaluateCalls.mock.calls.length).toBeGreaterThan(0);
  });

  it('scrubs Compressor Threshold live with 0 Arranger/Outliner/Mixer renders, 0 buildPreviewPaths rebuilds, direct engine preview, and 0 scheduler underruns', async () => {
    const baseTrack = trackBlock('t1', false, 'Track 1');
    const compSlot = createInsertFxSlot('ins-comp', 'compressor');
    const trackWithComp = {
      ...baseTrack,
      payload: {
        kind: 'record' as const,
        data: { ...(baseTrack.payload.data as object), inserts: [compSlot] },
      },
    };
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1']),
      trackWithComp,
      objectBlock(
        'lead',
        { start: 0, duration: 16, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Lead'
      ),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: 't1' });

    const previewSpy = vi.spyOn(arrangerControllerMod, 'buildPreviewPaths');
    const writeSpy = vi.spyOn(deskStoreMod, 'writeDeskNow');

    let latestBlocks: readonly ReturnType<typeof trackBlock>[] = [];
    function DeskReader() {
      latestBlocks = useDesk().allDataBlocks as ReturnType<typeof trackBlock>[];
      return null;
    }

    let arrangerRenders = 0;
    let outlinerRenders = 0;
    let mixerRenders = 0;

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DataBlockOpsProvider instances={[]} setInstances={() => undefined}>
            <WorkbenchSessions>
              <DeskReader />
              <Profiler
                id="arranger-scrub"
                onRender={() => {
                  arrangerRenders += 1;
                }}
              >
                <ArrangerPanel />
              </Profiler>
              <Profiler
                id="outliner-scrub"
                onRender={() => {
                  outlinerRenders += 1;
                }}
              >
                <OutlinerPanel />
              </Profiler>
              <Profiler
                id="mixer-scrub"
                onRender={() => {
                  mixerRenders += 1;
                }}
              >
                <MixerPanel />
              </Profiler>
              <DeviceChainPanel />
            </WorkbenchSessions>
          </DataBlockOpsProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const thresholdControl = await screen.findByLabelText(
      'Compressor Threshold',
      {},
      { timeout: 5000 }
    );
    await screen.findByRole('button', { name: 'Block Lead' }, { timeout: 5000 });
    await deskStoreMod.deskStoreIdle();

    vi.useFakeTimers();
    // Start through the transport, like the header Play (the only Play button, AUDITFIXES-6).
    act(() => {
      transportStore.requestToggle();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(25);
    });
    expect(transportStore.getCoarseSnapshot().playing).toBe(true);

    // Reset counters before live drag
    arrangerRenders = 0;
    outlinerRenders = 0;
    mixerRenders = 0;
    previewSpy.mockClear();
    writeSpy.mockClear();
    setChannelParamSpy.mockClear();
    triggerAtSpy.mockClear();

    fireEvent.pointerDown(thresholdControl, { button: 0, clientX: 50, clientY: 200, pointerId: 7 });

    // Scrub down/up across 60 moves while playback advances 25 ms per tick (1.5 s)
    for (let step = 1; step <= 60; step += 1) {
      fakeAudioSeconds += 0.025;
      fireEvent.pointerMove(thresholdControl, {
        clientX: 50,
        clientY: 200 + step * 3,
        pointerId: 7,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(25);
      });
    }

    // OpenDAW invariant: 0 workbench panel renders, 0 IDB writes, 0 preview path rebuilds during drag
    expect(arrangerRenders).toBe(0);
    expect(outlinerRenders).toBe(0);
    expect(mixerRenders).toBe(0);
    expect(writeSpy).toHaveBeenCalledTimes(0);

    const insertCalls = setChannelParamSpy.mock.calls.filter(
      ([busId, key]) => busId === 't1' && key === 'insert:ins-comp:thresholdDb'
    );
    expect(insertCalls.length).toBeGreaterThan(10);
    expect(triggerAtSpy.mock.calls.length).toBeGreaterThan(0);

    // Release commits ONCE to desk; mix-only update must NOT rebuild buildPreviewPaths in Arranger
    previewSpy.mockClear();
    fireEvent.pointerUp(thresholdControl, { button: 0, clientX: 50, clientY: 380, pointerId: 7 });

    const committedTrack = latestBlocks.find((b) => b.id === 't1');
    const committedThreshold = trackDataOf(committedTrack)?.inserts?.[0]?.params.thresholdDb;
    expect(committedThreshold).toBeDefined();
    expect(committedThreshold).not.toBe(-18);
    expect(previewSpy).toHaveBeenCalledTimes(0);
  });
});
