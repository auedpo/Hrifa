import { Profiler } from 'react';
import { fireEvent, render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot } from '../audio/audioSchema';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { writeSceneSession } from '../scene/sceneSession';
import {
  collectionBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { ChannelStripInspector } from './ChannelStripInspector';
import { MixerPanel } from './MixerPanel';
import { mockEngineState } from './sceneEngineMock';
import { VuGainPill } from './VuGainPill';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
});

describe('Phase P2 UI smoothness and scrub ergonomics', () => {
  it('commits 0 React renders in MixerPanel when hovering across zero send slots', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      returnTrackBlock('s1:return:reverb', 'Reverb'),
      returnTrackBlock('s1:return:delay', 'Delay'),
      collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
      trackBlock('t1', false, 'Lead'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });

    let renderCount = 0;
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Profiler
            id="mixer"
            onRender={() => {
              renderCount += 1;
            }}
          >
            <MixerPanel />
          </Profiler>
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const reverbSend = await screen.findByLabelText('Reverb send for Lead');
    const delaySend = screen.getByLabelText('Delay send for Lead');

    renderCount = 0;
    for (let i = 0; i < 10; i += 1) {
      fireEvent.mouseEnter(reverbSend);
      fireEvent.mouseLeave(reverbSend);
      fireEvent.mouseEnter(delaySend);
      fireEvent.mouseLeave(delaySend);
    }
    expect(renderCount).toBe(0);
  });

  it('supports jump-free Shift precision and Escape revert in VuGainPill', () => {
    let latest: number | null = 0;
    const onChange = vi.fn((next: number | null) => {
      latest = next;
    });
    render(<VuGainPill busId="t1" label="Lead" gainDb={0} onChange={onChange} />);

    const slider = screen.getByRole('slider', { name: 'Gain Lead' });
    fireEvent.pointerDown(slider, { button: 0, clientY: 100, pointerId: 1 });
    // Move up 30px at 0.28 dB/px -> ~ +8.4 dB -> clamped to +6 dB
    fireEvent.pointerMove(slider, { clientY: 70, pointerId: 1 });
    expect(latest).toBe(6);

    // Engage Shift mid-drag and drag down 5px (0.06 dB/px = -0.3 dB): must stay near +5.7 dB, never jump back to 0!
    fireEvent.pointerMove(slider, { clientY: 75, shiftKey: true, pointerId: 1 });
    expect(latest).toBeCloseTo(5.7, 1);

    // Escape reverts back to initial gainDb (0)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('renders formatted logarithmic FX readouts in ChannelStripInspector', () => {
    const filterSlot = createInsertFxSlot('fx-f', 'filter');
    render(
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={{ mute: false, inserts: [filterSlot] }}
        disabled={false}
        apply={() => ({ ok: true, blocks: [] })}
      />
    );

    const cutoff = screen.getByLabelText('Filter Cutoff');
    expect(cutoff).toHaveTextContent('2.40 kHz');
    expect(cutoff).toHaveAttribute('aria-valuetext', '2.40 kHz');
  });
});
