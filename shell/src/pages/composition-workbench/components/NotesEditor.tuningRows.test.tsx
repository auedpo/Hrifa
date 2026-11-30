import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  centsPitch,
  edoPitch,
  monzoPitch,
  pitchEquals,
  type Pitch,
} from '../../../lib/pitch-output/pitch';
import { CompositionSettingsProvider, useCompositionSettings } from '../compositionSettings';
import { DeskProvider, useDesk } from '../desk';
import { resetHistory } from '../history';
import type { NoteEventValue } from '../melodicization';
import type { DataItem } from '../model';
import { musicalDuration, musicalPosition, rational } from '../musicalTime';
import { LAB_TABS_STORAGE_KEY } from '../tuningRows';
import { NotesEditor } from './NotesEditor';

vi.mock('../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({ play: async () => undefined, subscribe: () => () => undefined }),
}));

let desk: ReturnType<typeof useDesk>;
let setEdo!: (edo: number) => void;

function Harness() {
  desk = useDesk();
  const settings = useCompositionSettings();
  setEdo = (edo) => settings.updateSettings({ edo });
  const notesBlock = desk.dataBlocks.find((b) => b.typeId === 'notes');
  return notesBlock ? <NotesEditor dataBlock={notesBlock} /> : null;
}

function seedNote(
  id: string,
  start: number,
  duration: number,
  pitch: Pitch
): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: musicalPosition(start),
      interOnset: musicalDuration(duration),
      duration: musicalDuration(duration),
      pitches: [pitch],
      velocity: 0.8,
    },
    label: id,
    provenance: [],
  };
}

function seedLabStorage(selCents: number[] = [0, 386.313714, 701.955001]) {
  localStorage.setItem(
    LAB_TABS_STORAGE_KEY,
    JSON.stringify({
      active: 0,
      list: [
        {
          id: 't1',
          name: 'Harmonic 4..7',
          snap: {
            gen: 'harmonic',
            rep: '2/1',
            h: 4,
            mask: Array(25).fill(true),
            selCents,
          },
        },
      ],
    })
  );
}

async function open(initialItems: DataItem<NoteEventValue>[] = []) {
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Harness />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await waitFor(() => expect(desk.loading).toBe(false));
  act(() => {
    const created = desk.addBlankDataBlock('notes', rational(4));
    if (created && initialItems.length > 0) {
      desk.commitDataBlockEditById(
        created.id,
        { ...created.payload.packet, items: initialItems },
        'seed',
        { handEdit: false }
      );
    }
  });
  return screen.findByRole('group', { name: /Notes piano roll/ });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
});

describe('NotesEditor School A tuning-aware rows (M3)', () => {
  it('keeps 12-EDO default untouched without Full/Folded controls', async () => {
    await open();
    expect(screen.getByRole('button', { name: /Rows: 12-EDO/i })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Tuning row scope' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-midi]')).toHaveLength(128);
  });

  it('switches to Lab Active Field with ratio (+/- octave) vs unfolded ratios and Full/Folded', async () => {
    seedLabStorage([0, 386.313714, 701.955001]);
    const fifthUp = monzoPitch({ '3': 1 });
    await open([seedNote('n1', 0, 1, fifthUp)]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Rows: 12-EDO/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Lab Active Field/i }));

    expect(screen.getByRole('button', { name: /Rows: Lab: Harmonic 4\.\.7/i })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tuning row scope' })).toBeInTheDocument();
    expect(document.querySelector('[data-marker="prime-3"]')).toBeTruthy();
    expect(screen.getAllByText('3/2 +1').length).toBeGreaterThan(0);

    // Toggle unfolded ratio labels in View menu
    await user.click(screen.getByRole('button', { name: 'View' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Unfolded ratio labels' }));
    expect(screen.getAllByText('3/1').length).toBeGreaterThan(0);

    // Toggle Full -> Folded reduces visible rows to subset only
    const fullCount = document.querySelectorAll('[data-row-id]').length;
    await user.click(screen.getByRole('button', { name: 'Folded' }));
    const foldedCount = document.querySelectorAll('[data-row-id]').length;
    expect(foldedCount).toBeLessThan(fullCount);

    // Velocity lane gutter aligns with custom tuning gutter width (112px)
    const laneHeader = screen.getByRole('group', { name: 'Velocity lane' })
      .previousElementSibling as HTMLElement;
    expect(laneHeader.style.width).toBe('112px');
  });

  it('falls back gracefully with a quiet status note when Lab subset is empty or Desk Pitch set is empty', async () => {
    seedLabStorage([]); // Empty subset
    await open();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Rows: 12-EDO/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Lab Active Field/i }));
    await user.click(screen.getByRole('button', { name: 'Folded' }));

    expect(
      screen.getByText(/No subset selected in Lab — showing full field\./i)
    ).toBeInTheDocument();
    expect(document.querySelectorAll('[data-row-id]').length).toBeGreaterThan(0);

    // Now add an empty Pitch set block and select it
    act(() => {
      desk.addBlankDataBlock('pitch-set', rational(4));
    });
    await user.click(screen.getByRole('button', { name: /Rows:/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'New data-block 2' }));
    expect(screen.getByText(/New data-block 2" is empty — showing 12-EDO\./i)).toBeInTheDocument();
  });

  it('commits exact monzo on Lab row entry and exact edo on Project EDO row entry', async () => {
    seedLabStorage();
    const roll = await open();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Rows: 12-EDO/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Lab Active Field/i }));

    // Row 0 is the top custom row; click it with the Pencil tool (the editor opens on Pointer)
    await user.click(screen.getByRole('radio', { name: 'Pencil' }));
    fireEvent.pointerDown(roll, { clientX: 64, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: 64, clientY: 11, pointerId: 1 });

    const created = desk.dataBlocks[0].payload.packet.items[0].value as NoteEventValue;
    expect(created.pitches[0].kind).toBe('monzo');

    // Switch to Project 19-EDO and draw another note
    act(() => setEdo(19));
    await user.click(screen.getByRole('button', { name: /Rows:/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Project EDO \(19-EDO\)/i }));

    fireEvent.pointerDown(roll, { clientX: 128, clientY: 11, pointerId: 2 });
    fireEvent.pointerUp(roll, { clientX: 128, clientY: 11, pointerId: 2 });

    const second = desk.dataBlocks[0].payload.packet.items[1].value as NoteEventValue;
    expect(second.pitches[0].kind).toBe('edo');
    expect((second.pitches[0] as ReturnType<typeof edoPitch>).edo).toBe(19);
  });

  it('keeps off-row Pitch untouched on horizontal drag and snaps onto target row exact Pitch on vertical drag', async () => {
    seedLabStorage();
    const offRow = centsPitch(114); // 6114 mc (C#4 +14c)
    const roll = await open([seedNote('off', 0, 1, offRow)]);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Rows: 12-EDO/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Lab Active Field/i }));

    const noteEl = roll.querySelector('[data-info]') as HTMLElement;
    const topPx = parseFloat(noteEl.style.top);
    const leftPx = parseFloat(noteEl.style.left);

    // Horizontal move only -> off-row cents Pitch preserved
    fireEvent.pointerDown(noteEl, { clientX: leftPx + 10, clientY: topPx + 10, pointerId: 1 });
    fireEvent.pointerMove(roll, { clientX: leftPx + 74, clientY: topPx + 10, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: leftPx + 74, clientY: topPx + 10, pointerId: 1 });

    let val = desk.dataBlocks[0].payload.packet.items[0].value as NoteEventValue;
    expect(pitchEquals(val.pitches[0], offRow)).toBe(true);

    // Vertical move up by 1 row (22px) -> snaps onto target row's exact monzo
    const noteAfter = roll.querySelector('[data-info]') as HTMLElement;
    const top2 = parseFloat(noteAfter.style.top);
    const left2 = parseFloat(noteAfter.style.left);
    fireEvent.pointerDown(noteAfter, { clientX: left2 + 10, clientY: top2 + 10, pointerId: 2 });
    fireEvent.pointerMove(roll, { clientX: left2 + 10, clientY: top2 + 10 - 22, pointerId: 2 });
    fireEvent.pointerUp(roll, { clientX: left2 + 10, clientY: top2 + 10 - 22, pointerId: 2 });

    val = desk.dataBlocks[0].payload.packet.items[0].value as NoteEventValue;
    expect(val.pitches[0].kind).toBe('monzo');
    expect(
      monzoPitch((val.pitches[0] as { kind: 'monzo'; monzo: Record<string, number> }).monzo)
    ).toEqual(val.pitches[0]);
  });

  it('uses a non-empty Desk Pitch set block when selected', async () => {
    await open();
    let psBlock!: NonNullable<ReturnType<typeof desk.addBlankDataBlock>>;
    act(() => {
      psBlock = desk.addBlankDataBlock('pitch-set', rational(4))!;
    });
    act(() => {
      const res = desk.commitDataBlockEditById(
        psBlock.id,
        {
          ...psBlock.payload.packet,
          items: [
            { id: 'p1', value: 6000, label: 'C4', provenance: [] },
            { id: 'p2', value: 6386.31, label: '5/4', provenance: [] },
          ],
        },
        'seed',
        { handEdit: false }
      );
      expect(res.ok).toBe(true);
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Rows: 12-EDO/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'New data-block 2' }));
    await user.click(screen.getByRole('button', { name: 'Folded' }));

    expect(screen.getAllByText('386c').length).toBeGreaterThan(0);
  });
});
