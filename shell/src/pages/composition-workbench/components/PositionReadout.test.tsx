import { act } from 'react';
import { fireEvent, render, screen, userEvent } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider, useCompositionSettingsActions } from '../compositionSettings';
import { writePositionFormat } from '../positionFormatPreference';
import { PositionReadout } from './PositionReadout';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

let setMeter: (meter: string) => void = () => undefined;

function MeterHandle() {
  const { updateTransport } = useCompositionSettingsActions();
  setMeter = (meter) => updateTransport({ meter });
  return null;
}

beforeEach(() => {
  localStorage.clear();
  mockEngineState.reset();
  transportStore.reset();
  writePositionFormat('ticks');
});

function renderReadout() {
  return render(
    <CompositionSettingsProvider>
      <MeterHandle />
      <PositionReadout />
    </CompositionSettingsProvider>
  );
}

const bars = () => screen.getByLabelText('Position in bars');
const time = () => screen.getByLabelText('Position in time');

async function ctrlClick(el: HTMLElement) {
  // jsdom user-event does not carry Ctrl onto pointer events, so the press is fired directly.
  fireEvent.pointerDown(el, { ctrlKey: true });
  fireEvent.pointerUp(el, { ctrlKey: true });
  await Promise.resolve();
}

describe('M8 position readout', () => {
  it('starts at bar 1 and zero time, and follows a seek', () => {
    renderReadout();
    expect(bars()).toHaveTextContent('1.1.0');
    expect(time()).toHaveTextContent('00:00:000');
    act(() => transportStore.requestSeek(2.5));
    expect(bars()).toHaveTextContent('1.3.480');
    expect(time()).toHaveTextContent('00:01:250');
  });

  it('Ctrl+click opens typing, Enter jumps to 3.2 (9 quarters)', async () => {
    renderReadout();
    await ctrlClick(bars());
    const input = screen.getByLabelText('Position in bars');
    expect(input.tagName).toBe('INPUT');
    await userEvent.keyboard('3.2{Enter}');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(9);
    expect(screen.getByLabelText('Position in bars').tagName).toBe('BUTTON');
    expect(screen.getByLabelText('Position in bars')).toHaveTextContent('3.2.0');
  });

  it('the time readout types seconds', async () => {
    renderReadout();
    await ctrlClick(time());
    await userEvent.keyboard('90{Enter}');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(180);
  });

  it('a plain click does not open typing', async () => {
    renderReadout();
    await userEvent.click(bars());
    expect(bars().tagName).toBe('BUTTON');
  });

  it('Esc cancels without moving', async () => {
    renderReadout();
    await ctrlClick(bars());
    await userEvent.keyboard('3{Escape}');
    expect(bars().tagName).toBe('BUTTON');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });

  it('invalid Enter keeps it open and marked, and does not move', async () => {
    renderReadout();
    await ctrlClick(bars());
    await userEvent.keyboard('3.0{Enter}');
    expect(bars().tagName).toBe('INPUT');
    expect(bars()).toHaveAttribute('aria-invalid', 'true');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });

  it('blur with invalid text closes without moving; with valid text jumps', async () => {
    renderReadout();
    await ctrlClick(bars());
    await userEvent.keyboard('abc');
    await userEvent.tab();
    expect(bars().tagName).toBe('BUTTON');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
    await ctrlClick(bars());
    await userEvent.keyboard('2');
    await userEvent.tab();
    expect(transportStore.getSnapshot().playheadQuarters).toBe(4);
  });

  it('a meter change while stopped updates the bars text', () => {
    renderReadout();
    act(() => transportStore.requestSeek(1.5));
    expect(bars()).toHaveTextContent('1.2.480');
    act(() => setMeter('6/8'));
    expect(bars()).toHaveTextContent('1.4.0');
  });

  it('unmounting while typing is clean', async () => {
    const { unmount } = renderReadout();
    await ctrlClick(bars());
    expect(() => unmount()).not.toThrow();
    expect(transportStore.getSnapshot().playheadQuarters).toBe(0);
  });

  it('Ctrl+click while playing opens typing and Enter seeks', async () => {
    renderReadout();
    act(() => transportStore.setPlaying(true));
    await ctrlClick(bars());
    expect(bars().tagName).toBe('INPUT');
    await userEvent.keyboard('2{Enter}');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(4);
    expect(bars().tagName).toBe('BUTTON');
  });
});

describe('M12 readout format', () => {
  it('shows bar.beat.sub.percent by default and follows the preference live', () => {
    renderReadout();
    writePositionFormat('subdivision');
    act(() => transportStore.requestSeek(2.5));
    expect(bars()).toHaveTextContent('1.3.3.00');
    act(() => writePositionFormat('ticks'));
    expect(bars()).toHaveTextContent('1.3.480');
  });

  it('typing follows the shown format and carries', async () => {
    renderReadout();
    await ctrlClick(bars());
    await userEvent.keyboard('1.5{Enter}');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(4);
    act(() => writePositionFormat('subdivision'));
    await ctrlClick(bars());
    await userEvent.keyboard('1.2.5{Enter}');
    expect(transportStore.getSnapshot().playheadQuarters).toBe(2);
  });
});
