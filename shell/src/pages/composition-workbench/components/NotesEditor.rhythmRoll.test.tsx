import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pitchFromMidicents, pitchToMidicents } from '../../../lib/pitch-output/pitch';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider, useDesk } from '../desk';
import { resetHistory, undo } from '../history';
import type { NoteEventValue } from '../melodicization';
import type { DataItem } from '../model';
import { rational, rationalFromNumber } from '../musicalTime';
import {
  DEFAULT_VOICE_MIDICENTS,
  RHYTHM_GUTTER_WIDTH,
  voiceFromItemProvenance,
} from '../rhythmRollModel';
import { NotesEditor } from './NotesEditor';

vi.mock('../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({ play: async () => undefined, subscribe: () => () => undefined }),
}));

let desk: ReturnType<typeof useDesk>;

function Harness() {
  desk = useDesk();
  const block = desk.dataBlocks[0];
  return block ? <NotesEditor dataBlock={block} /> : null;
}

function seedNote(
  id: string,
  onset: number,
  midicents: number,
  provenance: DataItem['provenance'] = []
): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: { quarterNotes: rationalFromNumber(onset) },
      interOnset: { quarterNotes: rationalFromNumber(0.5) },
      duration: { quarterNotes: rationalFromNumber(0.5) },
      pitches: [pitchFromMidicents(midicents)],
      velocity: 0.85,
    },
    label: id,
    provenance,
  };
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

describe('NotesEditor Bitwig-style Rhythm Roll (M4)', () => {
  it('smart-defaults to Rhythm for interference blocks and Pitch for melodic/blank blocks', async () => {
    await open([
      seedNote('a', 0, 6000, [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g0', 'g1'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [0, 1] },
        },
      ]),
      seedNote('b', 1, 6000, [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g0'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [0] },
        },
      ]),
    ]);

    const rhythmBtn = screen.getByRole('button', { name: 'Rhythm' });
    const pitchBtn = screen.getByRole('button', { name: 'Pitch' });
    expect(rhythmBtn).toHaveAttribute('aria-pressed', 'true');
    expect(pitchBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('[data-row-id="gen:0+1"]')).toBeTruthy();
    expect(document.querySelector('[data-row-id="gen:0"]')).toBeTruthy();
    // Folds to populated voice slots only (Bitwig-style)
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(2);

    // Velocity lane header aligns to 112px rhythm gutter
    const laneHeader = screen.getByRole('group', { name: 'Velocity lane' })
      .previousElementSibling as HTMLElement;
    expect(laneHeader.style.width).toBe(`${RHYTHM_GUTTER_WIDTH}px`);

    // User can toggle between Rhythm and Pitch without losing data
    const user = userEvent.setup();
    await user.click(pitchBtn);
    expect(document.querySelectorAll('[data-midi]')).toHaveLength(128);
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(2);
  });

  it('folds blank blocks to 1 voice row, adds rows with + Voice, and draws distinct pitches + rhythm-voice provenance in one undo step', async () => {
    const roll = await open();
    const user = userEvent.setup();

    expect(screen.getByRole('button', { name: 'Pitch' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Rhythm' }));
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '+ Voice' }));
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(2);

    // The editor opens on Pointer (e4c36e2); drawing needs Pencil.
    expect(screen.getByRole('radio', { name: 'Pointer' })).toBeChecked();
    // Draw on row 0 (voice 1 -> 3600 mc) and row 1 (voice 2 -> 3800 mc) with Pencil (3)
    roll.focus();
    fireEvent.keyDown(roll, { key: '3' });
    fireEvent.pointerDown(roll, { clientX: 64, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: 64, clientY: 11, pointerId: 1 });

    fireEvent.pointerDown(roll, { clientX: 128, clientY: 33, pointerId: 2 });
    fireEvent.pointerUp(roll, { clientX: 128, clientY: 33, pointerId: 2 });

    const items = desk.dataBlocks[0].payload.packet.items;
    expect(items).toHaveLength(2);
    expect(pitchToMidicents((items[0].value as NoteEventValue).pitches[0])).toBe(
      DEFAULT_VOICE_MIDICENTS[0]
    );
    expect(pitchToMidicents((items[1].value as NoteEventValue).pitches[0])).toBe(
      DEFAULT_VOICE_MIDICENTS[1]
    );
    expect(items[0].provenance.some((step) => step.transformation === 'rhythm-voice')).toBe(true);
    expect(voiceFromItemProvenance(items[0])?.id).toBe('voice:1');
    expect(voiceFromItemProvenance(items[1])?.id).toBe('voice:2');

    // Switch to Pointer tool and drag first hit down one row (22px) -> moves to voice 2 / 3800 mc in one undo step
    roll.focus();
    fireEvent.keyDown(roll, { key: '1' });
    const noteEl = roll.querySelector('[data-info]') as HTMLElement;
    const topPx = parseFloat(noteEl.style.top);
    const leftPx = parseFloat(noteEl.style.left);
    fireEvent.pointerDown(noteEl, { clientX: leftPx + 14, clientY: topPx + 10, pointerId: 3 });
    fireEvent.pointerMove(roll, { clientX: leftPx + 14, clientY: topPx + 10 + 22, pointerId: 3 });
    fireEvent.pointerUp(roll, { clientX: leftPx + 14, clientY: topPx + 10 + 22, pointerId: 3 });

    const moved = desk.dataBlocks[0].payload.packet.items[0];
    expect(pitchToMidicents((moved.value as NoteEventValue).pitches[0])).toBe(
      DEFAULT_VOICE_MIDICENTS[1]
    );
    expect(voiceFromItemProvenance(moved)?.id).toBe('voice:2');

    act(() => undo());
    const afterUndo = desk.dataBlocks[0].payload.packet.items[0];
    expect(pitchToMidicents((afterUndo.value as NoteEventValue).pitches[0])).toBe(
      DEFAULT_VOICE_MIDICENTS[0]
    );
  });

  it('selects polyrhythmic ratio presets, toggles Per bar / Per beat scope, and applies custom P:Q grids', async () => {
    await open();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Grid: Auto/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ratio 3:4' }));
    expect(screen.getByRole('button', { name: 'Grid: 3:4 (bar)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Grid: 3:4 (bar)' }));
    await user.click(await screen.findByRole('menuitem', { name: /Ratio scope: Per bar/i }));
    expect(screen.getByRole('button', { name: 'Grid: 3:4 (beat)' })).toBeInTheDocument();

    const input = await screen.findByLabelText('Custom ratio grid');
    await user.clear(input);
    await user.type(input, '7:4');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('button', { name: 'Grid: 7:4 (beat)' })).toBeInTheDocument();
  });
});
