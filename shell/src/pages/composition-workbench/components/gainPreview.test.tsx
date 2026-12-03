import { fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { trackBlock } from '../scene/sceneTestHelpers';
import { trackDataOf } from '../scene/sceneTypes';
import { ChannelStripInspector } from './ChannelStripInspector';
import { VuGainPill } from './VuGainPill';

vi.mock('../audio/AudioEngineProvider', () => ({ useAudioEngine: () => ({}) }));

function setup() {
  const blocks: readonly StoredDataBlock[] = [trackBlock('t1', false, 'Lead')];
  const apply = vi.fn();
  render(
    <>
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={trackDataOf(blocks[0])!}
        disabled={false}
        apply={apply}
      />
      <VuGainPill busId="t1" label="Mixer" gainDb={0} onChange={vi.fn()} />
    </>
  );
  const scrub = screen.getByLabelText('Channel Gain dB');
  const mixer = () => screen.getByRole('slider', { name: 'Gain Mixer' });
  return { apply, scrub, mixer };
}

describe('Properties gain drag previews live in the mixer', () => {
  it('moves the mixer gain during the drag, then commits once on release', () => {
    const { apply, scrub, mixer } = setup();
    expect(mixer()).toHaveAttribute('aria-valuetext', '0.00 dB');

    fireEvent.pointerDown(scrub, { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(scrub, { clientX: 160, clientY: 50, pointerId: 1 });
    const during = mixer().getAttribute('aria-valuetext');
    expect(during).not.toBe('0.00 dB');
    expect(apply).not.toHaveBeenCalled();

    fireEvent.pointerUp(scrub, { button: 0, clientX: 160, clientY: 50, pointerId: 1 });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('returns the mixer to the old value when the drag is cancelled with Escape', () => {
    const { apply, scrub, mixer } = setup();
    fireEvent.pointerDown(scrub, { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(scrub, { clientX: 160, clientY: 50, pointerId: 1 });
    expect(mixer().getAttribute('aria-valuetext')).not.toBe('0.00 dB');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mixer()).toHaveAttribute('aria-valuetext', '0.00 dB');
    expect(apply).not.toHaveBeenCalled();
  });
});
