import { act, fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { StoredDataBlock } from '../dataBlocks/registry';
import type { MixerStripItem } from '../scene/mixerModel';
import { trackBlock } from '../scene/sceneTestHelpers';
import { trackDataOf } from '../scene/sceneTypes';
import { ChannelStripInspector } from './ChannelStripInspector';
import { clearGainPreview, setGainPreview } from './gainPreviewStore';
import { createMeterChannelState } from './meterBallistics';
import { MixerTrackStrip, type MixerStripApi } from './MixerStrips';

vi.mock('../audio/AudioEngineProvider', () => ({ useAudioEngine: () => ({}) }));

const strip: MixerStripItem = {
  id: 't1',
  num: 1,
  kind: 'track',
  parentId: null,
  name: 'Lead',
  depth: 0,
  color: null,
  gainDb: 0,
  pan: 0,
  mute: false,
  inheritedMute: false,
  muted: false,
  solo: false,
  inheritedSolo: false,
  passThroughSolo: false,
  audible: true,
  inserts: [],
  sends: [],
  folded: false,
  descendantCount: 0,
  groupOpen: false,
  closingGroups: [],
};

const api: MixerStripApi = {
  commit: vi.fn(),
  updateSession: vi.fn(),
  updateSettings: vi.fn(),
  engine: () => ({}) as ReturnType<MixerStripApi['engine']>,
  ensureMeterEntry: () => ({
    fillL: null,
    fillR: null,
    peakL: null,
    peakR: null,
    clipEl: null,
    hovered: false,
    hoverPeakLEl: null,
    hoverPeakREl: null,
    hoverRmsLEl: null,
    hoverRmsREl: null,
    hoverHoldEl: null,
    l: createMeterChannelState(),
    r: createMeterChannelState(),
  }),
  toggleFold: vi.fn(),
};

function renderStrip() {
  render(
    <MixerTrackStrip
      strip={strip}
      sendBuses={[]}
      soloInFront={false}
      api={api}
      sceneId="s1"
      writable
      selected={false}
    />
  );
  const fader = () => screen.getByRole('slider', { name: 'VU meter gain Lead' });
  const readout = () => document.querySelector('[data-role="db-readout"]')?.textContent;
  return { fader, readout };
}

describe('MixerTrackStrip follows the gain preview', () => {
  it('shows the previewed gain and returns to the committed one when cleared', () => {
    const { fader, readout } = renderStrip();
    const before = readout();
    expect(fader()).toHaveAttribute('aria-valuenow', '0');

    act(() => setGainPreview('t1', -12));
    expect(fader()).toHaveAttribute('aria-valuenow', '-12');
    expect(readout()).not.toBe(before);

    act(() => clearGainPreview('t1'));
    expect(fader()).toHaveAttribute('aria-valuenow', '0');
    expect(readout()).toBe(before);
  });

  it('ignores a preview for another bus', () => {
    const { fader } = renderStrip();
    act(() => setGainPreview('other', -12));
    expect(fader()).toHaveAttribute('aria-valuenow', '0');
    act(() => clearGainPreview('other'));
  });
});

describe('Properties unmount mid-drag', () => {
  it('clears the preview so the mixer returns to the committed gain', () => {
    const blocks: readonly StoredDataBlock[] = [trackBlock('t1', false, 'Lead')];
    const inspector = render(
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={trackDataOf(blocks[0])!}
        disabled={false}
        apply={vi.fn()}
      />
    );
    const scrub = screen.getByLabelText('Channel Gain dB');
    fireEvent.pointerDown(scrub, { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(scrub, { clientX: 160, clientY: 50, pointerId: 1 });
    inspector.unmount();

    const { fader } = renderStrip();
    expect(fader()).toHaveAttribute('aria-valuenow', '0');
  });
});
