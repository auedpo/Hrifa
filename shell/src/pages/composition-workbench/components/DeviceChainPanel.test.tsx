import { fireEvent, render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot } from '../audio/audioSchema';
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
import { DeviceChainPanel } from './DeviceChainPanel';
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

describe('DeviceChainPanel', () => {
  it('displays left-to-right Synth + Insert FX cards, allows drag/button reordering, and edits Return chains', async () => {
    const t = trackBlock('t1', false, 'Lead');
    const fxA = createInsertFxSlot('fx-a', 'filter');
    const fxB = createInsertFxSlot('fx-b', 'delay');
    const trackWithFx = {
      ...t,
      payload: {
        kind: 'record' as const,
        data: { ...(t.payload.data as object), inserts: [fxA, fxB] },
      },
    };
    await seedDesk([
      sceneBlock('s1', 'root'),
      returnTrackBlock('s1:return:reverb', 'Reverb', {
        inserts: DEFAULT_RETURN_BUSES[0]?.inserts,
      }),
      returnTrackBlock('s1:return:delay', 'Delay'),
      collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
      trackWithFx,
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });

    const { rerender } = render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DeviceChainPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    expect(await screen.findByLabelText('Device Chain')).toBeInTheDocument();
    expect(screen.getByTestId('device-synth')).toBeInTheDocument();
    const cardA = screen.getByTestId('chain-device-fx-a');
    const cardB = screen.getByTestId('chain-device-fx-b');
    expect(cardA).toBeInTheDocument();
    expect(cardB).toBeInTheDocument();
    expect(cardA).not.toHaveAttribute('draggable', 'true');
    expect(cardA.querySelector('[draggable="true"]')).not.toBeNull();

    // Move Filter right -> Delay moves before Filter
    fireEvent.click(screen.getByRole('button', { name: 'Move Filter right' }));
    const cardsAfter = screen.getAllByTestId(/^chain-device-/);
    expect(cardsAfter.map((el) => el.getAttribute('data-testid'))).toEqual([
      'chain-device-fx-b',
      'chain-device-fx-a',
    ]);

    // Selecting a Return Track opens its chain too
    writeSceneSession({ activeSceneId: 's1', selectedId: 's1:return:reverb' });
    rerender(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DeviceChainPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    expect(await screen.findByText('Track')).toBeInTheDocument();
    expect(screen.getByTestId('chain-device-ret-reverb-fx')).toBeInTheDocument();
    expect(screen.getAllByText('Reverb').length).toBeGreaterThanOrEqual(2);
  });
});
