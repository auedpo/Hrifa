import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlaybackRuntimeFor } from '../audio/playbackRuntime';
import { transportStore } from '../audio/transportStore';
import { ArrangerPanel } from '../components/ArrangerPanel';
import { mockEngine, mockEngineState } from '../components/sceneEngineMock';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DataBlockOpsProvider } from '../dataBlockOps';
import { DeskProvider, useDeskActions, useDeskStatus, type DeskActions } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { ParkGate } from '../PanelParkGate';
import { SceneEvaluationProvider } from './SceneEvaluationContext';
import { ScenePlaybackHost } from './ScenePlaybackHost';
import { usePlaybackView } from './scenePlaybackStore';
import { writeSceneSession } from './sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine: engine } = await import('../components/sceneEngineMock');
  return { useAudioEngine: () => engine };
});

let actions: DeskActions | undefined;
let loading = true;
let runtimeOf: ReturnType<typeof usePlaybackRuntimeFor> | null = null;
/** The length of the plan the playback currently follows (the runtime's live plan), in quarter notes. */
function livePlanQuarters(): number | null {
  const quarters = runtimeOf?.livePlan?.duration.quarterNotes;
  return quarters ? quarters.numerator / quarters.denominator : null;
}
function Probe() {
  actions = useDeskActions();
  loading = useDeskStatus().loading;
  runtimeOf = usePlaybackRuntimeFor(mockEngine);
  return null;
}

/** What an effect reading the playback view saw in each commit, beside the sources it derives from. */
const seen: { playing: boolean; sourcesPlaying: boolean }[] = [];
function ViewProbe() {
  const { playing } = usePlaybackView('s1');
  const runtime = usePlaybackRuntimeFor(mockEngine);
  useEffect(() => {
    seen.push({
      playing,
      sourcesPlaying: transportStore.getCoarseSnapshot().playing || runtime.hasStarting('s1'),
    });
  });
  return null;
}

const NO_INSTANCES: never[] = [];
const ignoreInstances = () => undefined;

async function setUp(arranger: 'none' | 'parked') {
  await seedDesk([
    claveBlock(),
    sceneBlock('s1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1', false, 'Track One'),
    objectBlock(
      'o1',
      { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
  ]);
  writeSceneSession({ activeSceneId: 's1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <DataBlockOpsProvider instances={NO_INSTANCES} setInstances={ignoreInstances}>
          <SceneEvaluationProvider>
            <Probe />
            <ViewProbe />
            <ScenePlaybackHost />
            {arranger === 'parked' ? (
              <div data-testid="arranger-host" data-panel-host="p" data-parked="true">
                <ParkGate>
                  <ArrangerPanel />
                </ParkGate>
              </div>
            ) : null}
          </SceneEvaluationProvider>
        </DataBlockOpsProvider>
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await waitFor(() => expect(loading).toBe(false));
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
  actions = undefined;
  loading = true;
  runtimeOf = null;
  seen.length = 0;
});

async function playThenLengthen() {
  act(() => {
    transportStore.requestToggle();
  });
  await waitFor(() => expect(mockEngineState.live()).toEqual(['s1']));
  expect(livePlanQuarters()).toBe(4);
  act(() => {
    const list = actions?.latestDataBlockList() ?? [];
    actions?.applyDataBlockList(
      list.map((block) =>
        block.id === 'o1'
          ? objectBlock(
              'o1',
              { start: 0, duration: 8, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
              'Lead'
            )
          : block
      ) as Parameters<DeskActions['applyDataBlockList']>[0]
    );
  });
  await waitFor(() => expect(livePlanQuarters()).toBe(8));
}

describe('scene playback host (M4d)', () => {
  it('plays from the header toggle and follows an edit with no Arranger open', async () => {
    await setUp('none');
    expect(screen.queryByTestId('arranger-host')).toBeNull();
    await playThenLengthen();
  });

  it('follows an edit while the Arranger is parked', async () => {
    await setUp('parked');
    expect(screen.getByTestId('arranger-host')).toHaveAttribute('data-parked', 'true');
    await playThenLengthen();
  });

  it('shows playing in the very commit where Play starts (no lag behind the sources)', async () => {
    await setUp('none');
    seen.length = 0;
    act(() => {
      transportStore.requestToggle();
    });
    await waitFor(() => expect(mockEngineState.live()).toEqual(['s1']));
    expect(seen.some((entry) => entry.sourcesPlaying)).toBe(true);
    expect(seen.filter((entry) => entry.sourcesPlaying && !entry.playing)).toEqual([]);
  });
});
