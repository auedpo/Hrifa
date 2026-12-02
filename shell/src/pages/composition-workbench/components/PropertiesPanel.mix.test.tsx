import { act, fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { DeskProvider, useDeskActions, type DeskActions } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { writeSceneSession } from '../scene/sceneSession';
import { claveBlock, collectionBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { mockEngineState } from './sceneEngineMock';
import { PropertiesPanel } from './ScenePanels';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

let actions: DeskActions | undefined;
function Grab() {
  actions = useDeskActions();
  return null;
}

function withMix(block: StoredDataBlock, extra: Record<string, unknown>): StoredDataBlock {
  if (block.payload.kind !== 'record') {
    return block;
  }
  return {
    ...block,
    payload: { kind: 'record', data: { ...(block.payload.data as object), ...extra } },
  } as StoredDataBlock;
}

/** A return track: a root-level Track flagged `isReturn` (workbench M4e). */
function returnTrack(id: string, name: string): StoredDataBlock {
  return withMix(trackBlock(id, false, name), { isReturn: true, gainDb: 0 });
}

async function renderProperties(selectedId: string | null) {
  await seedDesk([
    claveBlock(),
    withMix(sceneBlock('s', 'root'), {
      masterGainDb: -6,
      returnsAsTracks: true,
    }),
    collectionBlock('root', ['t1', 'echo', 'plate']),
    trackBlock('t1', false, 'Track One'),
    returnTrack('echo', 'Echo Bus'),
    returnTrack('plate', 'Plate Bus'),
  ]);
  writeSceneSession({ activeSceneId: 's', selectedId });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Grab />
        <PropertiesPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  actions = undefined;
});

describe('Properties mix fields come from the whole scene (M4d)', () => {
  it('Master Gain shows the scene value and keeps it after a scrub', async () => {
    await renderProperties(null);
    const gain = await screen.findByRole(
      'spinbutton',
      { name: 'Master Gain dB' },
      { timeout: 5000 }
    );
    await waitFor(() => expect(gain).toHaveAttribute('aria-valuenow', '-6'));
    fireEvent.keyDown(gain, { key: 'ArrowUp' });
    await waitFor(() => {
      const scene = sceneDataOf(actions?.latestDataBlockList().find((block) => block.id === 's'));
      expect(scene?.masterGainDb).toBe(-5.9);
    });
    await waitFor(() =>
      expect(screen.getByRole('spinbutton', { name: 'Master Gain dB' })).toHaveAttribute(
        'aria-valuenow',
        '-5.9'
      )
    );
  });

  it('a renamed or added return bus shows in the send rows and a send writes to its id', async () => {
    await renderProperties('t1');
    const echo = await screen.findByRole(
      'spinbutton',
      { name: 'Echo Bus Send' },
      { timeout: 5000 }
    );
    expect(screen.getByRole('spinbutton', { name: 'Plate Bus Send' })).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Reverb Send' })).toBeNull();
    fireEvent.keyDown(echo, { key: 'ArrowUp' });
    await waitFor(() => {
      const track = trackDataOf(actions?.latestDataBlockList().find((block) => block.id === 't1'));
      expect(track?.sends?.map((send) => send.targetBusId)).toEqual(['echo']);
    });
    // A return bus added after the panel drew shows at once.
    act(() => {
      const list = actions?.latestDataBlockList() ?? [];
      actions?.applyDataBlockList([
        ...list.map((block) =>
          block.id === 'root'
            ? {
                ...block,
                payload: {
                  kind: 'record',
                  data: {
                    memberRefs: [{ id: 't1' }, { id: 'echo' }, { id: 'plate' }, { id: 'late' }],
                    mute: false,
                  },
                },
              }
            : block
        ),
        returnTrack('late', 'Late Bus'),
      ] as StoredDataBlock[]);
    });
    await screen.findByRole('spinbutton', { name: 'Late Bus Send' });
  });
});
