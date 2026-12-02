import { fireEvent, render, screen, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot, type InsertFxSlot, type SendConfig } from '../audio/audioSchema';
import { CompositionSettingsProvider } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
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
import { trackDataOf } from '../scene/sceneTypes';
import {
  updateBusInsertsInList,
  updateBusSendsInList,
  updateTrackSynthPatchInList,
} from './busCommitHelpers';
import { ChannelStripInspector } from './ChannelStripInspector';
import { DeviceChainPanel } from './DeviceChainPanel';
import { MixerPanel } from './MixerPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { mockEngineState } from './sceneEngineMock';
import { defaultPatchForKind } from './SynthPatchControls';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
});

describe('M2a: Inspector/DeviceChain parity & stale-closure safety', () => {
  it('mirrors Mixer + Return buses into ChannelStripInspector Sends dynamically', async () => {
    await seedDesk([
      sceneBlock('s1', 'root'),
      returnTrackBlock('s1:return:reverb', 'Reverb'),
      returnTrackBlock('s1:return:delay', 'Delay'),
      collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
      trackBlock('t1', false, 'Lead'),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1', propertiesTab: 'collection' });

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <MixerPanel />
          <PropertiesPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const mixer = await screen.findByLabelText('Mixer', {}, { timeout: 4000 });
    expect(
      await screen.findByRole('spinbutton', { name: 'Reverb Send' }, { timeout: 4000 })
    ).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Return 3 Send' })).toBeNull();

    // Adding + Return in MixerPanel immediately creates a dynamic Send scrubber in Properties
    fireEvent.click(within(mixer).getByRole('button', { name: '+ Return' }));
    expect(
      await screen.findByRole('spinbutton', { name: 'Return 3 Send' }, { timeout: 4000 })
    ).toBeInTheDocument();
  });

  it('shares SynthPatchControls including subtractive Sub Level across Inspector and DeviceChain', async () => {
    const t = trackBlock('t1', false, 'Lead');
    const subTrack = {
      ...t,
      payload: {
        kind: 'record' as const,
        data: {
          ...(t.payload.data as object),
          synthPatch: defaultPatchForKind('subtractive'),
        },
      },
    };
    await seedDesk([
      sceneBlock('s1', 'root'),
      returnTrackBlock('s1:return:reverb', 'Reverb'),
      returnTrackBlock('s1:return:delay', 'Delay'),
      collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
      subTrack,
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1', propertiesTab: 'collection' });

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <PropertiesPanel />
          <DeviceChainPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    expect(
      // The desk loads asynchronously (IndexedDB): the first wait allows for a loaded machine.
      await screen.findByRole('spinbutton', { name: 'Sub oscillator level' }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('spinbutton', { name: 'Chain Sub oscillator level' })
    ).toBeInTheDocument();
  });

  it('preserves rapid sequential commits in ChannelStripInspector without stale-closure overwrite', () => {
    const fxA = createInsertFxSlot('fx-a', 'filter');
    const fxB = createInsertFxSlot('fx-b', 'delay');
    const baseTrack = trackBlock('t1', false, 'Lead');
    const seeded = {
      ...baseTrack,
      payload: {
        kind: 'record' as const,
        data: {
          ...(baseTrack.payload.data as object),
          inserts: [fxA, fxB] as InsertFxSlot[],
          sends: [] as SendConfig[],
          synthPatch: defaultPatchForKind('subtractive'),
        },
      },
    };
    let blocks: readonly StoredDataBlock[] = [
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1', 'reverb', 'delay']),
      seeded,
      // The send targets are return tracks (M4e); a send to an id that is no track is refused.
      {
        ...trackBlock('reverb'),
        payload: { kind: 'record' as const, data: { mute: false, isReturn: true } },
      },
      {
        ...trackBlock('delay'),
        payload: { kind: 'record' as const, data: { mute: false, isReturn: true } },
      },
    ];

    const apply = (
      fn: Parameters<typeof ChannelStripInspector>[0]['apply'] extends (
        f: infer F,
        ...a: never[]
      ) => unknown
        ? F
        : never
    ) => {
      const res = fn(blocks);
      expect(res.ok).toBe(true);
      if (res.ok) {
        blocks = res.blocks;
      }
    };

    // Render with stale snapshot props (blocks[2]), then mutate twice synchronously without rerender
    render(
      <ChannelStripInspector
        busId="t1"
        sceneId="s1"
        track={trackDataOf(seeded) ?? undefined}
        disabled={false}
        apply={apply}
      />
    );

    // 1. Synchronous list-based commits from helpers preserve sibling changes without rerender
    apply((list) =>
      updateBusInsertsInList(list, 't1', (cur) =>
        cur.map((s) => (s.id === 'fx-b' ? { ...s, enabled: false } : s))
      )
    );
    apply((list) =>
      updateBusInsertsInList(list, 't1', (cur) =>
        cur.map((s) => (s.id === 'fx-b' ? { ...s, params: { ...s.params, mix: 0.75 } } : s))
      )
    );
    apply((list) =>
      updateBusSendsInList(list, 't1', () => [
        { id: 'send-reverb', targetBusId: 'reverb', gainDb: -6 },
      ])
    );
    apply((list) =>
      updateBusSendsInList(list, 't1', (cur) => [
        ...cur,
        { id: 'send-delay', targetBusId: 'delay', gainDb: -12 },
      ])
    );
    apply((list) =>
      updateTrackSynthPatchInList(list, 't1', defaultPatchForKind('preset'), (cur) =>
        cur.kind === 'subtractive' ? { ...cur, subLevel: 0.8 } : cur
      )
    );
    apply((list) =>
      updateTrackSynthPatchInList(list, 't1', defaultPatchForKind('preset'), (cur) =>
        cur.kind === 'subtractive' ? { ...cur, filterQ: 6 } : cur
      )
    );

    const updated = trackDataOf(blocks.find((b) => b.id === 't1')!)!;
    expect(updated.inserts?.find((s) => s.id === 'fx-b')?.enabled).toBe(false);
    expect(updated.inserts?.find((s) => s.id === 'fx-b')?.params.mix).toBe(0.75);
    expect(updated.sends?.map((s) => s.targetBusId)).toEqual(['reverb', 'delay']);
    expect(updated.synthPatch?.kind).toBe('subtractive');
    if (updated.synthPatch?.kind === 'subtractive') {
      expect(updated.synthPatch.subLevel).toBe(0.8);
      expect(updated.synthPatch.filterQ).toBe(6);
    }

    // 2. Two UI clicks against the un-rerendered stale render still keep both bypass & remove:
    //    Bypass Filter flips fx-a (true -> false); Remove Delay removes fx-b while preserving fx-a.enabled === false.
    fireEvent.click(screen.getByRole('button', { name: 'Bypass Filter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Delay' }));
    const afterUi = trackDataOf(blocks.find((b) => b.id === 't1')!)!;
    expect(afterUi.inserts).toHaveLength(1);
    expect(afterUi.inserts?.[0]?.id).toBe('fx-a');
    expect(afterUi.inserts?.[0]?.enabled).toBe(false);
  });
});
