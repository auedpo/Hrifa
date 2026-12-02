import { fireEvent, render, screen, userEvent, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrangerPanel } from './components/ArrangerPanel';
import { MixerPanel } from './components/MixerPanel';
import { mockEngineState } from './components/sceneEngineMock';
import { PropertiesPanel } from './components/ScenePanels';
import { CompositionSettingsProvider } from './compositionSettings';
import type { StoredDataBlock } from './dataBlocks/registry';
import { DeskProvider, useDeskActions, type DeskActions } from './desk';
import { seedDesk } from './deskTestUtils';
import { resetHistory } from './history';
import { writeSceneSession } from './scene/sceneSession';
import { collectionBlock, sceneBlock, trackBlock } from './scene/sceneTestHelpers';
import { trackDataOf } from './scene/sceneTypes';

vi.mock('./audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./components/sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

let actions: DeskActions | undefined;
function Grab() {
  actions = useDeskActions();
  return null;
}

function withData(block: StoredDataBlock, extra: Record<string, unknown>): StoredDataBlock {
  if (block.payload.kind !== 'record') {
    return block;
  }
  return {
    ...block,
    payload: { kind: 'record', data: { ...(block.payload.data as object), ...extra } },
  } as StoredDataBlock;
}

async function renderAll(blocks: StoredDataBlock[], selectedId: string | null) {
  await seedDesk(blocks);
  writeSceneSession({ activeSceneId: 's', selectedId });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Grab />
        <ArrangerPanel />
        <MixerPanel />
        <PropertiesPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByLabelText('Mixer', undefined, { timeout: 5000 });
}

const laneIds = () =>
  Array.from(document.querySelectorAll('[data-lane]')).map((row) => row.getAttribute('data-lane'));
const returnToggle = () => screen.getByRole('button', { name: 'Return', pressed: undefined });

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  actions = undefined;
});

const flat = (extra: StoredDataBlock[] = []) => [
  withData(sceneBlock('s', 'root'), { returnsAsTracks: true }),
  collectionBlock('root', ['t1', 't2']),
  trackBlock('t1', false, 'Alpha'),
  trackBlock('t2', false, 'Beta'),
  ...extra,
];

describe('Return tracks are tracks (M4e b3)', () => {
  it('turning Return on moves the track below the others and beside Master', async () => {
    await renderAll(flat(), 't1');
    await waitFor(() => expect(laneIds()).toEqual(['t1', 't2']));
    expect(within(screen.getByTestId('return-dock')).queryByText('Alpha')).toBeNull();
    fireEvent.click(returnToggle());
    await waitFor(() => expect(laneIds()).toEqual(['t2', 't1']));
    expect(within(screen.getByTestId('return-dock')).getAllByText('Alpha').length).toBeGreaterThan(
      0
    );
    expect(trackDataOf(actions?.latestDataBlockList().find((b) => b.id === 't1'))?.isReturn).toBe(
      true
    );
  });

  it('a click on a return strip selects the track and shows Return pressed', async () => {
    await renderAll(
      flat([withData(trackBlock('echo', false, 'Echo'), { isReturn: true })]).map((b) =>
        b.id === 'root' ? collectionBlock('root', ['t1', 't2', 'echo']) : b
      ),
      null
    );
    const dock = within(screen.getByTestId('return-dock'));
    fireEvent.click(dock.getAllByText('Echo')[0]);
    await waitFor(() => expect(returnToggle()).toHaveAttribute('aria-pressed', 'true'));
    expect(laneIds()).toEqual(['t1', 't2', 'echo']);
  });

  it('inside a group the toggle is disabled and says why', async () => {
    await renderAll(
      [
        withData(sceneBlock('s', 'root'), { returnsAsTracks: true }),
        collectionBlock('root', ['g']),
        collectionBlock('g', ['t3'], {}, 'Group'),
        trackBlock('t3', false, 'Inner'),
      ],
      't3'
    );
    await waitFor(() => expect(returnToggle()).toBeDisabled());
    expect(screen.getByText('Move the track out of its group first.')).toBeInTheDocument();
  });

  it('Add send to a normal track adds a row, and a looping send shows the refusal', async () => {
    const user = userEvent.setup();
    await renderAll(
      flat([trackBlock('t3', false, 'Gamma')])
        .map((b) => (b.id === 'root' ? collectionBlock('root', ['t1', 't2', 't3']) : b))
        .map((b) =>
          b.id === 't2' ? withData(b, { sends: [{ id: 'x', targetBusId: 't1', gainDb: -6 }] }) : b
        ),
      't1'
    );
    const picker = await screen.findByPlaceholderText('+ Select track');
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Beta' }));
    expect(await screen.findByText(/would loop back/)).toBeInTheDocument();
    expect(
      trackDataOf(actions?.latestDataBlockList().find((b) => b.id === 't1'))?.sends ?? []
    ).toEqual([]);

    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Gamma' }));
    expect(await screen.findByRole('spinbutton', { name: 'Gamma Send' })).toBeInTheDocument();
    expect(trackDataOf(actions?.latestDataBlockList().find((b) => b.id === 't1'))?.sends).toEqual([
      expect.objectContaining({ targetBusId: 't3' }),
    ]);
  });
});
