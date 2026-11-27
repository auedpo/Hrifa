import { render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REF_HZ_C4 } from '../../../lib/pitch-output/monzo';
import { monzoPitch } from '../../../lib/pitch-output/pitch';
import { CompositionSettingsProvider } from '../compositionSettings';
import type { PacketBlock } from '../dataBlock';
import '../dataBlocks/types';
import { DeskProvider, useDesk } from '../desk';
import { LAB_CHORD_SHELF_KEY } from '../labHandoff';
import type { NoteEventValue } from '../melodicization';
import { ImportLabChordPopover } from './ImportLabChordPopover';

const MONZO_10001_10000 = { '2': -4, '5': -4, '73': 1, '137': 1 };

let desk: ReturnType<typeof useDesk>;

function Harness({ onImported }: { onImported?(block: PacketBlock): void }) {
  desk = useDesk();
  return <ImportLabChordPopover onImported={onImported} />;
}

function renderPopover(onImported?: (block: PacketBlock) => void) {
  return render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Harness onImported={onImported} />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('ImportLabChordPopover', () => {
  it('shows an empty state with disabled Import when the Lab shelf has no chords', async () => {
    const user = userEvent.setup();
    renderPopover();
    const trigger = screen.getByRole('button', { name: 'Import from Lab...' });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);

    expect(await screen.findByText('No chords on the Harmonic Field Lab shelf.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Import as Notes' })).toBeDisabled();
  });

  it('imports a 10001/10000 shelf chord into the desk with its exact monzo intact', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      LAB_CHORD_SHELF_KEY,
      JSON.stringify({
        version: 1,
        next: 2,
        chords: [
          {
            id: 'c1',
            name: 'Slow Comma 10001',
            pitches: [
              { m: {}, c: 0 },
              { m: MONZO_10001_10000, c: 1200 * Math.log2(10001 / 10000) },
            ],
            template: '1/1 : 10001/10000',
            rootDeg: 0,
            pattern: null,
            tail: null,
            tol: 10,
            date: '2026-11-27T00:00:00Z',
            refHz: REF_HZ_C4,
            frame: 'parallel',
            parent: null,
            source: null,
          },
        ],
      })
    );
    const onImported = vi.fn();
    renderPopover(onImported);
    const trigger = screen.getByRole('button', { name: 'Import from Lab...' });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);

    const importButton = await screen.findByRole('button', { name: 'Import as Notes' });
    expect(importButton).toBeEnabled();
    await user.click(importButton);

    await waitFor(() => expect(desk.dataBlocks).toHaveLength(1));
    const added = desk.dataBlocks[0];
    expect(added.typeId).toBe('notes');
    expect(added.name).toBe('Slow Comma 10001');
    const note = added.payload.packet.items[0].value as NoteEventValue;
    expect(note.pitches).toEqual([monzoPitch({}), monzoPitch(MONZO_10001_10000)]);
    expect(onImported).toHaveBeenCalledWith(added);
  });
});
