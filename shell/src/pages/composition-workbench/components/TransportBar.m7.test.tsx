import { act } from 'react';
import { fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { resetHistory } from '../history';
import { writePositionFormat } from '../positionFormatPreference';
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
  writePositionFormat('subdivision');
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

describe('M12: Meter box and Position format', () => {
  const meterBox = () => screen.getAllByLabelText('Meter')[0];

  it('typing 4/4,5 sets the subdivision, 4/4 clears it, bad text reverts', async () => {
    renderBar();
    await userEvent.clear(meterBox());
    await userEvent.type(meterBox(), '4/4,5{Enter}');
    expect(meterBox()).toHaveValue('4/4,5');
    await userEvent.clear(meterBox());
    await userEvent.type(meterBox(), 'junk');
    await userEvent.tab();
    expect(meterBox()).toHaveValue('4/4,5');
    await userEvent.clear(meterBox());
    await userEvent.type(meterBox(), '4/4{Enter}');
    expect(meterBox()).toHaveValue('4/4');
  });

  it('Enter confirms and leaves the box, so Space plays again (M12 review, human 2026-12-02)', async () => {
    renderBar();
    const toggle = vi.spyOn(transportStore, 'requestToggle');
    await userEvent.clear(meterBox());
    await userEvent.type(meterBox(), '4/4,5{Enter}');
    await waitFor(() => expect(document.activeElement).not.toBe(meterBox()));
    await userEvent.keyboard(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
    toggle.mockRestore();
  });

  it('the list shows every meter whatever is typed; a pick sets it and leaves the box', async () => {
    renderBar();
    await userEvent.clear(meterBox());
    await userEvent.type(meterBox(), '4/4,5{Enter}');
    await userEvent.click(meterBox());
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      '2/4',
      '3/4',
      '4/4',
      '5/4',
      '6/8',
      '7/8',
      '9/8',
      '12/8',
    ]);
    await userEvent.click(screen.getByRole('option', { name: '3/4' }));
    await waitFor(() => expect(document.activeElement).not.toBe(meterBox()));
    expect(meterBox()).toHaveValue('3/4');
  });

  it('the Position format toggle switches the readout', async () => {
    renderBar();
    act(() => transportStore.requestSeek(2.5));
    expect(screen.getByLabelText('Position in bars')).toHaveTextContent('1.3.3.00');
    await userEvent.click(screen.getByRole('button', { name: 'Metronome options' }));
    await userEvent.click(await screen.findByText('Ticks'));
    expect(screen.getByLabelText('Position in bars')).toHaveTextContent('1.3.480');
  });
});

describe('M8: the position readout in the header keeps Space for playback', () => {
  it('a plain click takes no focus and Space still toggles; in the open field Space types', async () => {
    renderBar();
    const toggle = vi.spyOn(transportStore, 'requestToggle');
    const bars = screen.getByLabelText('Position in bars');
    await userEvent.click(bars);
    expect(document.activeElement).not.toBe(bars);
    await userEvent.keyboard(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
    // Ctrl+click opens typing (user-event does not carry Ctrl onto pointer events).
    fireEvent.pointerDown(bars, { ctrlKey: true });
    fireEvent.pointerUp(bars, { ctrlKey: true });
    const input = await screen.findByRole('textbox', { name: 'Position in bars' });
    await userEvent.clear(input);
    await userEvent.type(input, '3 2');
    expect(input).toHaveValue('3 2');
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});

describe('M7: double-click Stop returns to bar 1', () => {
  it('a double-click puts the playhead at 0, also with the loop on', async () => {
    renderBar();
    act(() => {
      transportStore.setLoop({ enabled: true, startQuarters: 4, endQuarters: 12 });
      transportStore.requestSeek(8);
    });
    await userEvent.dblClick(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });
});

describe('M11: Space stops back to the play start; Pause keeps the place', () => {
  const startPlaying = (playStart: number, playhead: number) => {
    act(() => {
      transportStore.requestSeek(playStart);
      transportStore.setPlaying(true);
      transportStore.setPlayheadQuartersSilent(playhead);
    });
  };
  const ctrlSpace = (target: Window | Element) =>
    fireEvent.keyDown(target, { code: 'Space', key: ' ', ctrlKey: true });

  it('the header Play while playing pauses: the play start moves to the playhead', async () => {
    renderBar();
    startPlaying(2, 4.5);
    await userEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(transportStore.getSnapshot().playing).toBe(false);
    expect(transportStore.getSnapshot().playheadQuarters).toBe(4.5);
    expect(transportStore.getSnapshot().playStartQuarters).toBe(4.5);
  });

  it('Ctrl+Space pauses', async () => {
    renderBar();
    startPlaying(2, 4.5);
    ctrlSpace(window);
    expect(transportStore.getSnapshot().playing).toBe(false);
    expect(transportStore.getSnapshot().playStartQuarters).toBe(4.5);
  });

  it('Space stops and returns the playhead to the play start', async () => {
    renderBar();
    startPlaying(2, 4.5);
    await userEvent.keyboard(' ');
    expect(transportStore.getSnapshot().playing).toBe(false);
    expect(transportStore.getSnapshot().playheadQuarters).toBe(2);
    expect(transportStore.getSnapshot().playStartQuarters).toBe(2);
  });

  it('Stop while playing returns to the play start; Stop again goes to bar 1', async () => {
    renderBar();
    startPlaying(2, 4.5);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playheadQuarters).toBe(2);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
    expect(transportStore.getSnapshot().playStartQuarters).toBe(0);
  });

  it('Ctrl+Space typed in an open text field types and does not pause', async () => {
    renderBar();
    startPlaying(2, 4.5);
    const bars = screen.getByLabelText('Position in bars');
    fireEvent.pointerDown(bars, { ctrlKey: true });
    fireEvent.pointerUp(bars, { ctrlKey: true });
    const input = await screen.findByRole('textbox', { name: 'Position in bars' });
    ctrlSpace(input);
    expect(transportStore.getSnapshot().playing).toBe(true);
  });
});
