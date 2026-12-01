import { act, render, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { captureDataBlock, type PacketBlock } from '../dataBlock';
import { DeskProvider, useDeskActions, useDeskStatus, type DeskActions } from '../desk';
import { resetHistory } from '../history';
import { packet } from '../model';
import { WorkbenchSessions } from '../WorkbenchSessions';

const syncCalls: { blockCount: number; sceneId: string | null }[] = [];

vi.mock('../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({
    playing: false,
    subscribe: () => () => undefined,
    setTransport: () => undefined,
    stopAll: () => undefined,
  }),
}));

vi.mock('./useSceneAudioSync', () => ({
  useSceneAudioSync: (blocks: readonly unknown[], sceneId: string | null) => {
    syncCalls.push({ blockCount: blocks.length, sceneId });
  },
  syncSceneToAudioEngine: () => undefined,
  audioSyncFaultStore: { get: () => null, set: () => undefined, subscribe: () => () => undefined },
}));

function block(id: string): PacketBlock {
  const captured = captureDataBlock({
    id,
    createdAt: '2026-11-11T00:00:00Z',
    name: id,
    nodeInstance: 'mel-1',
    packet: packet(
      'list',
      'duration',
      [{ id: `${id}:0`, value: 1, provenance: [] }],
      [],
      undefined,
      {
        role: 'interOnset',
        frame: { topology: 'cyclic', unit: 'pulse', extent: 1 },
      }
    ),
  });
  if (!captured.ok) {
    throw new Error(captured.error);
  }
  return captured.dataBlock;
}

let actions: DeskActions | undefined;
let loading = true;
function Grab() {
  actions = useDeskActions();
  loading = useDeskStatus().loading;
  return null;
}

describe('scene audio sync host (M4d)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    syncCalls.length = 0;
    actions = undefined;
    loading = true;
  });

  it('keeps syncing on every desk change with no scene panel mounted', async () => {
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <WorkbenchSessions>
            <Grab />
          </WorkbenchSessions>
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(loading).toBe(false));
    expect(syncCalls.length).toBeGreaterThan(0);
    act(() => actions?.addDataBlock(block('a')));
    expect(syncCalls.at(-1)?.blockCount).toBe(1);
    act(() => actions?.addDataBlock(block('b')));
    expect(syncCalls.at(-1)?.blockCount).toBe(2);
  });
});
