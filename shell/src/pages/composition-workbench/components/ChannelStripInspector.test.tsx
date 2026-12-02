import { fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { INSERT_FX_REGISTRY } from '../audio/insertFxRegistry';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { sceneDataOf, trackDataOf, type TrackData } from '../scene/sceneTypes';
import { ChannelStripInspector, MasterChannelInspector } from './ChannelStripInspector';

describe('ChannelStripInspector', () => {
  it('renders generic InsertFx controls from INSERT_FX_REGISTRY and updates Gain/Synth/FX', async () => {
    let blocks: readonly StoredDataBlock[] = [trackBlock('t1', false, 'Lead')];
    const apply = vi.fn(
      (
        fn: (list: readonly StoredDataBlock[]) => {
          ok: boolean;
          blocks?: readonly StoredDataBlock[];
        }
      ) => {
        const res = fn(blocks);
        if (res.ok && res.blocks) {
          blocks = res.blocks;
        }
      }
    );

    const track = (): TrackData => trackDataOf(blocks[0])!;

    const { rerender } = render(
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={track()}
        disabled={false}
        apply={apply}
      />
    );

    // Toggle -∞ gain floor
    fireEvent.click(screen.getByRole('button', { name: '-∞' }));
    expect(track().gainDb).toBeNull();

    // Select Delay insert dynamically from pure registry metadata
    const combo = screen.getByPlaceholderText('+ Select FX');
    fireEvent.click(combo);
    fireEvent.click(await screen.findByText(INSERT_FX_REGISTRY.delay.label));
    expect(track().inserts).toHaveLength(1);
    expect(track().inserts?.[0].type).toBe('delay');

    rerender(
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={track()}
        disabled={false}
        apply={apply}
      />
    );

    // Every parameter declared in INSERT_FX_REGISTRY.delay renders automatically
    for (const spec of INSERT_FX_REGISTRY.delay.params) {
      expect(screen.getByLabelText(`Delay ${spec.label}`)).toBeInTheDocument();
    }
  });

  it('adds, bypasses, reorders and removes Master Insert FX', async () => {
    let blocks: readonly StoredDataBlock[] = [sceneBlock('s1', null)];
    const apply = vi.fn(
      (
        fn: (list: readonly StoredDataBlock[]) => {
          ok: boolean;
          blocks?: readonly StoredDataBlock[];
        }
      ) => {
        const res = fn(blocks);
        if (res.ok && res.blocks) {
          blocks = res.blocks;
        }
      }
    );
    const inserts = () => sceneDataOf(blocks[0])?.masterInserts ?? [];
    const draw = () => (
      <MasterChannelInspector
        sceneId="s1"
        scene={sceneDataOf(blocks[0])!}
        disabled={false}
        apply={apply}
      />
    );
    const { rerender } = render(draw());

    for (const type of ['delay', 'filter'] as const) {
      fireEvent.click(screen.getByPlaceholderText('+ Select FX'));
      fireEvent.click(await screen.findByText(INSERT_FX_REGISTRY[type].label));
      rerender(draw());
    }
    expect(inserts().map((slot) => slot.type)).toEqual(['delay', 'filter']);

    fireEvent.click(
      screen.getByRole('button', { name: `Bypass ${INSERT_FX_REGISTRY.delay.label}` })
    );
    expect(inserts()[0].enabled).toBe(false);
    rerender(draw());

    // Drag the second card onto the top half of the first one.
    const [first, second] = screen.getAllByTestId(/^insert-fx-/);
    fireEvent.dragStart(second.querySelector('[draggable="true"]')!);
    fireEvent.dragOver(first);
    fireEvent.drop(first);
    expect(inserts().map((slot) => slot.type)).toEqual(['filter', 'delay']);
    rerender(draw());

    fireEvent.click(
      screen.getByRole('button', { name: `Remove ${INSERT_FX_REGISTRY.filter.label}` })
    );
    expect(inserts().map((slot) => slot.type)).toEqual(['delay']);
  });
});
