import { fireEvent, render, screen, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { DEFAULT_RETURN_BUSES } from '../scene/sceneOps';
import { writeSceneSession } from '../scene/sceneSession';
import {
  collectionBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { MixerPanel } from './MixerPanel';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
});

describe('DockStage MixerPanel', () => {
  it('renders Track/Group strips, right-aligned Return Tracks beside Master, S/M, fold, and + Return', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      ...DEFAULT_RETURN_BUSES.map((bus) =>
        returnTrackBlock(`s1:return:${bus.id}`, bus.name, { inserts: bus.inserts })
      ),
      collectionBlock('root', ['drums', 'bass', 's1:return:reverb', 's1:return:delay']),
      collectionBlock('drums', ['kick', 'hats'], {}, 'DRUMS'),
      trackBlock('kick', false, 'kick'),
      trackBlock('hats', false, 'hats'),
      trackBlock('bass', false, 'sub bass'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 'kick' });

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <MixerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    expect(await screen.findByLabelText('Mixer')).toBeInTheDocument();
    expect(screen.getByText('DRUMS')).toBeInTheDocument();
    expect(screen.getByText('kick')).toBeInTheDocument();
    expect(screen.getByText('hats')).toBeInTheDocument();
    expect(screen.getByText('Master')).toBeInTheDocument();

    // Right-aligned Return Tracks render beside Master
    const returnDock = within(screen.getByTestId('return-dock'));
    expect(returnDock.getAllByText('Reverb').length).toBeGreaterThanOrEqual(2);
    expect(returnDock.getAllByText('Delay').length).toBeGreaterThanOrEqual(2);

    // + Return adds Return 3 both to Return dock and track Sends rack
    fireEvent.click(screen.getByRole('button', { name: '+ Return' }));
    expect(returnDock.getByText('Return 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Return send for kick')).toBeInTheDocument();

    // Fold DRUMS group -> hides kick and hats, shows +2 badge
    fireEvent.click(screen.getByRole('button', { name: 'Fold DRUMS' }));
    expect(screen.queryByText('kick')).toBeNull();
    expect(screen.getByText('+2')).toBeInTheDocument();

    // Unfold via Unfold All
    fireEvent.click(screen.getByRole('button', { name: 'Unfold All' }));
    expect(screen.getByText('kick')).toBeInTheDocument();

    // Solo exclusive on click & additive on Ctrl+click
    const soloKick = screen.getByRole('button', { name: 'Solo kick' });
    const soloHats = screen.getByRole('button', { name: 'Solo hats' });
    fireEvent.click(soloKick);
    fireEvent.click(soloHats);
    expect(soloKick).toHaveAttribute('aria-pressed', 'false');
    expect(soloHats).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(soloKick, { ctrlKey: true });
    expect(soloKick).toHaveAttribute('aria-pressed', 'true');
    expect(soloHats).toHaveAttribute('aria-pressed', 'true');

    // Mute Master
    const muteMaster = screen.getByRole('button', { name: 'Mute Master' });
    fireEvent.click(muteMaster);
    expect(muteMaster).toHaveAttribute('aria-pressed', 'true');
  });

  it('clicking the Master strip selects it with the track strip highlight', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1', false, 't1'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <MixerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    const strip = (await screen.findByText('Main Out 1/2')).closest('[data-kind="master"]');
    expect(strip).toHaveAttribute('data-selected', 'false');
    fireEvent.click(screen.getByText('Stereo Bus'));
    await waitFor(() => expect(strip).toHaveAttribute('data-selected', 'true'));
  });

  it('adds a Master insert from the Master strip and toggles its bypass', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1', false, 't1'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <MixerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Add insert to Master' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delay' }));
    const slot = await screen.findByTitle('Toggle master insert bypass');
    expect(slot).toHaveAttribute('data-enabled', 'true');
    fireEvent.click(slot);
    await waitFor(() =>
      expect(screen.getByTitle('Toggle master insert bypass')).toHaveAttribute(
        'data-enabled',
        'false'
      )
    );
  });
});
