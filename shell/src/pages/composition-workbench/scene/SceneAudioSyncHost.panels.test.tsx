import { act, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrangerPanel } from '../components/ArrangerPanel';
import { DeviceChainPanel } from '../components/DeviceChainPanel';
import { MixerPanel } from '../components/MixerPanel';
import { mockEngineState } from '../components/sceneEngineMock';
import { PropertiesPanel } from '../components/ScenePanels';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DataBlockOpsProvider } from '../dataBlockOps';
import { DeskProvider, useDeskActions, useDeskStatus, type DeskActions } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { WorkbenchSessions } from '../WorkbenchSessions';
import { writeSceneSession } from './sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';

/** One entry per RUN of the sync (an effect keyed on the desk list and the scene), not per render. */
const syncRuns: { blockCount: number; sceneId: string | null }[] = [];

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('../components/sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

vi.mock('./useSceneAudioSync', async () => {
  const { useEffect } = await import('react');
  return {
    useSceneAudioSync: (blocks: readonly unknown[], sceneId: string | null) => {
      useEffect(() => {
        syncRuns.push({ blockCount: blocks.length, sceneId });
      }, [blocks, sceneId]);
    },
    syncSceneToAudioEngine: () => undefined,
    audioSyncFaultStore: {
      get: () => null,
      set: () => undefined,
      subscribe: () => () => undefined,
    },
  };
});

let actions: DeskActions | undefined;
let loading = true;
function Grab() {
  actions = useDeskActions();
  loading = useDeskStatus().loading;
  return null;
}

const NO_INSTANCES: never[] = [];
const ignoreInstances = () => undefined;

describe('scene audio sync runs once per change with the scene panels open (M4d)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    mockEngineState.reset();
    syncRuns.length = 0;
    actions = undefined;
    loading = true;
  });

  it('runs exactly once for a desk edit with the Arranger, Mixer, Device chain and Properties open', async () => {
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
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DataBlockOpsProvider instances={NO_INSTANCES} setInstances={ignoreInstances}>
            <WorkbenchSessions>
              <Grab />
              <ArrangerPanel />
              <MixerPanel />
              <DeviceChainPanel />
              <PropertiesPanel />
            </WorkbenchSessions>
          </DataBlockOpsProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(loading).toBe(false));
    await screen.findByLabelText('Mixer');
    await act(async () => {
      await Promise.resolve();
    });
    syncRuns.length = 0;
    act(() => actions?.renameDataBlock('t1', 'Renamed Track'));
    expect(syncRuns).toHaveLength(1);
    act(() => actions?.renameDataBlock('o1', 'Renamed Lead'));
    expect(syncRuns).toHaveLength(2);
    expect(syncRuns.every((run) => run.sceneId === 's1')).toBe(true);
  });
});
