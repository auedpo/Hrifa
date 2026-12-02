import { act } from 'react';
import { render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { resetHistory } from '../history';
import { mockEngineState } from './sceneEngineMock';
import { TransportBar } from './TransportBar';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
});

function renderBar() {
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <TransportBar selectedInstanceId={null} />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
}

describe('M7: Pulse in the metronome options', () => {
  it('shows Pulse only inside the Metronome options popover, never in the header', async () => {
    renderBar();
    expect(screen.queryAllByLabelText('Pulse value')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Metronome options' }));
    await waitFor(() => expect(screen.getByText('Count in one bar')).toBeInTheDocument());
    expect(screen.getAllByLabelText('Pulse value').length).toBeGreaterThan(0);
  });
});

describe('M7: double-click Stop returns to bar 1', () => {
  it('a double-click puts the playhead at 0, also with the loop on', async () => {
    renderBar();
    act(() => {
      transportStore.setLoop({ enabled: true, startQuarters: 4, endQuarters: 12 });
      transportStore.setPlayheadQuarters(8);
    });
    await userEvent.dblClick(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });

  it('a single click while stopped leaves the playhead where it is', async () => {
    renderBar();
    act(() => transportStore.setPlayheadQuarters(8));
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playheadQuarters).toBe(8);
  });

  it('while playing, a double-click stops and goes to bar 1', async () => {
    renderBar();
    act(() => {
      transportStore.setPlayheadQuarters(6);
      transportStore.setPlaying(true);
    });
    await userEvent.dblClick(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playing).toBe(false);
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });
});
