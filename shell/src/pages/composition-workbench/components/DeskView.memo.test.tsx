import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@test-utils';
import { CompositionSettingsProvider } from '../compositionSettings';
import { captureDataBlock, type PacketBlock } from '../dataBlock';
import { DeskProvider, useDesk } from '../desk';
import { melodicize } from '../melodicization';
import { packet } from '../model';
import { musicalDuration } from '../musicalTime';
import { interpretPitchList } from '../pitch';
import { DeskView } from './DeskView';

vi.mock('../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({ play: async () => undefined, subscribe: () => () => undefined }),
}));

// Each card draws its preview once per render, so the stub counts card renders by packet.
const previewRenders = vi.hoisted(() => [] as unknown[]);
vi.mock('./DataBlockPreview', () => ({
  DataBlockPreview: ({ packet: shown }: { packet: unknown }) => {
    previewRenders.push(shown);
    return <div data-testid="preview" />;
  },
}));

function makeBlock(id: string, name: string, text: string): PacketBlock {
  const rhythm = packet(
    'list',
    'duration',
    [1, 1, 2, 1].map((value, index) => ({ id: `rhythm:${index}`, value, provenance: [] })),
    [],
    undefined,
    { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 5 } }
  );
  const result = melodicize({
    instanceId: 'melodicization',
    rhythm,
    pitches: interpretPitchList({ instanceId: 'pitch-list', format: 'midi-note', inlineText: text })
      .packet,
    allocation: 'cycle',
    pulseUnit: musicalDuration(1, 4),
    articulationPercent: 100,
  });
  const captured = captureDataBlock({
    id,
    createdAt: '2026-11-11T00:00:00Z',
    name,
    nodeInstance: 'mel-1',
    packet: result.packet,
  });
  if (!captured.ok) {
    throw new Error(captured.error);
  }
  return captured.dataBlock;
}

const A = makeBlock('block-a', 'Alpha', '60 62 64');
const B = makeBlock('block-b', 'Beta', '65 67 69');
const C = makeBlock('block-c', 'Gamma', '70 72 74');
const desk: { current: ReturnType<typeof useDesk> | null } = { current: null };

function Harness() {
  const api = useDesk();
  const { addDataBlock, dataBlocks, loading } = api;
  desk.current = api;
  useEffect(() => {
    if (!loading) {
      addDataBlock(A);
      addDataBlock(B);
    }
  }, [addDataBlock, loading]);
  return dataBlocks.length === 2 || dataBlocks.length === 3 ? <DeskView /> : null;
}

const rendersOf = (block: PacketBlock) =>
  previewRenders.filter((shown) => shown === block.payload.packet).length;

describe('DeskView card memoization', () => {
  it('redraws only the card whose data-block changed', async () => {
    localStorage.clear();
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Harness />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(screen.getAllByTestId('preview')).toHaveLength(2));
    const api = desk.current;
    if (!api) {
      throw new Error('no desk');
    }

    // An unrelated block arriving leaves both existing cards alone.
    const aBefore = rendersOf(A);
    const bBefore = rendersOf(B);
    act(() => api.addDataBlock(C));
    await waitFor(() => expect(screen.getAllByTestId('preview')).toHaveLength(3));
    expect(rendersOf(A)).toBe(aBefore);
    expect(rendersOf(B)).toBe(bBefore);
    expect(rendersOf(C)).toBeGreaterThan(0);

    // Renaming one block redraws that card only.
    const cBefore = rendersOf(C);
    act(() => api.renameDataBlock('block-a', 'Alpha 2'));
    // The name field is uncontrolled, so the card's redraw (its preview) is the signal.
    await waitFor(() => expect(rendersOf(A)).toBeGreaterThan(aBefore));
    expect(rendersOf(B)).toBe(bBefore);
    expect(rendersOf(C)).toBe(cBefore);
  });
});
