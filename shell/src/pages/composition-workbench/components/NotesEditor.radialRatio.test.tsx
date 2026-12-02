import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELATIVE_RING_STEP, relativeRingAt } from '../../../lib/harmonic-field';
import {
  monzoPitch,
  pitchEquals,
  pitchFromMidicents,
  pitchToMidicents,
} from '../../../lib/pitch-output/pitch';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider, useDesk } from '../desk';
import { resetHistory, undo } from '../history';
import { installEnterLeavesField } from '../inputScope';
import type { NoteEventValue } from '../melodicization';
import type { DataItem } from '../model';
import { rational, rationalFromNumber } from '../musicalTime';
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

function seedMonzoNote(
  id: string,
  onset: number,
  monzo: Record<string, number>
): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: { quarterNotes: rationalFromNumber(onset) },
      interOnset: { quarterNotes: rationalFromNumber(1) },
      duration: { quarterNotes: rationalFromNumber(1) },
      pitches: [monzoPitch(monzo)],
      velocity: 0.8,
    },
    label: id,
    provenance: [],
  };
}

async function open(initialItems: DataItem<NoteEventValue>[]) {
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
    if (created) {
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

describe('NotesEditor Radial Ratio Menu (M5)', () => {
  it('opens via Ratio tool (8), pins on click (<=20px), stacks multiple ratios in monzo space, and closes on Esc', async () => {
    const roll = await open([seedMonzoNote('anchor', 1, {})]);
    const user = userEvent.setup();

    roll.focus();
    await user.keyboard('8');
    expect(screen.getByRole('radio', { name: 'Ratio' })).toBeChecked();

    const anchorEl = document.querySelector('[data-note-id="anchor:pitch:0"]') as HTMLElement;
    expect(anchorEl).toBeTruthy();

    // Short click inside 20px deadzone -> pins menu open
    fireEvent.pointerDown(anchorEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 205, clientY: 220 });

    const menu = screen.getByTestId('radial-ratio-menu');
    expect(menu).toHaveAttribute('data-pinned', 'true');
    expect(menu).toHaveAttribute('data-dir', 'above');

    // Hover 3/2 wedge -> live ghost note + clock dot + readout
    const fifthWedge = menu.querySelector('[data-ratio="3/2"]') as Element;
    expect(fifthWedge).toBeTruthy();
    fireEvent.pointerEnter(fifthWedge);
    expect(screen.getByTestId('radial-clock-dot')).toHaveAttribute('data-dir', 'above');
    expect(document.querySelector('[data-ghost-overlay="pinned"]')).toBeTruthy();

    // Clicking wedge in pinned mode commits and stays open for multi-add
    fireEvent.pointerDown(fifthWedge, { button: 0 });
    expect(screen.getByTestId('radial-ratio-menu')).toBeInTheDocument();

    const thirdWedge = menu.querySelector('[data-ratio="5/4"]') as Element;
    fireEvent.pointerDown(thirdWedge, { button: 0 });
    expect(screen.getByTestId('radial-ratio-menu')).toBeInTheDocument();

    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items).toHaveLength(3);
    // All stacked at clicked note's onset (1 qn) with exact unfolded monzos
    expect(items[1].value.onset.quarterNotes).toEqual(rational(1));
    expect(items[1].value.pitches[0]).toEqual(monzoPitch({ '2': -1, '3': 1 }));
    expect(items[2].value.pitches[0]).toEqual(monzoPitch({ '2': -2, '5': 1 }));

    // Esc closes pinned menu
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('radial-ratio-menu')).toBeNull();

    // Single undo removes the last committed note
    act(() => {
      undo();
    });
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(2);
  });

  it('opens on R+pointerdown and commits on offset flick (>20px) in a single undo step', async () => {
    await open([seedMonzoNote('n1', 0, {})]);
    const noteEl = document.querySelector('[data-note-id="n1:pitch:0"]') as HTMLElement;
    const firstRatio = relativeRingAt(RELATIVE_RING_STEP, 0).ratios[0];

    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    // Flick straight up (0 deg, r = 65 px onto band 1 wedge 0)
    fireEvent.pointerMove(window, { clientX: 202, clientY: 155 });
    expect(screen.getByTestId('radial-wedge-selected')).toHaveAttribute(
      'data-ratio',
      firstRatio.text
    );
    expect(document.querySelector('[data-ghost-overlay="hover"]')).toBeTruthy();

    fireEvent.pointerUp(window, { clientX: 202, clientY: 155 });
    expect(screen.queryByTestId('radial-ratio-menu')).toBeNull();

    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items).toHaveLength(2);
    expect(pitchEquals(items[1].value.pitches[0], monzoPitch(firstRatio.note.m!))).toBe(true);

    act(() => {
      undo();
    });
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(1);
    fireEvent.keyUp(window, { key: 'r' });
  });

  it('flips Above/Below with Alt, steps limits on 2/3 and scroll up wheel, and cancels cleanly on hub click', async () => {
    const roll = await open([seedMonzoNote('base', 0, {})]);
    const user = userEvent.setup();
    roll.focus();
    await user.keyboard('8');

    const noteEl = document.querySelector('[data-note-id="base:pitch:0"]') as HTMLElement;
    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });

    const menu = screen.getByTestId('radial-ratio-menu');
    expect(menu).toHaveAttribute('data-ring-start', '0');

    // Scroll UP (negative deltaY >= 40) -> more complex ring window
    fireEvent.wheel(menu, { deltaY: -40 });
    expect(menu).toHaveAttribute('data-ring-start', '1');
    // Scroll DOWN -> simpler ring window
    fireEvent.wheel(menu, { deltaY: 40 });
    expect(menu).toHaveAttribute('data-ring-start', '0');

    // Keys 3 / 2 step limit while open without switching to Pencil/Time
    fireEvent.keyDown(window, { code: 'Digit3', key: '3' });
    expect(menu).toHaveAttribute('data-ring-start', '1');
    expect(screen.getByRole('radio', { name: 'Ratio' })).toBeChecked();
    fireEvent.keyDown(window, { code: 'Digit2', key: '2' });
    expect(menu).toHaveAttribute('data-ring-start', '0');

    // Hold Alt -> flips direction to below; picking 3/2 emits unfolded 2/3 below C4
    fireEvent.keyDown(window, { key: 'Alt' });
    expect(menu).toHaveAttribute('data-dir', 'below');
    const fifthWedge = menu.querySelector('[data-ratio="3/2"]') as Element;
    fireEvent.pointerDown(fifthWedge, { button: 0 });
    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items[1].value.pitches[0]).toEqual(monzoPitch({ '2': 1, '3': -1 }));
    expect(pitchToMidicents(items[1].value.pitches[0])).toBeCloseTo(5298.045, 2);
    fireEvent.keyUp(window, { key: 'Alt' });

    // Hub click without dragging closes menu without editing
    const hub = screen.getByTestId('radial-hub');
    fireEvent.pointerDown(hub, { button: 0, clientX: 300, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 220 });
    expect(screen.queryByTestId('radial-ratio-menu')).toBeNull();
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(2);
  });

  it('keeps the cursor in the ratio field after Enter, so typing continues (W-148)', async () => {
    const terminator = installEnterLeavesField(window);
    try {
      const roll = await open([seedMonzoNote('c4', 2, {})]);
      const user = userEvent.setup();
      roll.focus();
      await user.keyboard('8');
      const noteEl = document.querySelector('[data-note-id="c4:pitch:0"]') as HTMLElement;
      fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
      fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });

      const input = screen.getByTestId('radial-ratio-input');
      await user.type(input, '7/6{Enter}');
      expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(2);
      await act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 20)));
      expect(input).toHaveFocus();
      await user.keyboard('3/2');
      expect(input).toHaveValue('3/2');
    } finally {
      terminator.terminate();
    }
  });

  it('previews and commits from floating ratio input and closes when switching to Rhythm mode', async () => {
    const roll = await open([seedMonzoNote('c4', 2, {})]);
    const user = userEvent.setup();
    roll.focus();
    await user.keyboard('8');

    const noteEl = document.querySelector('[data-note-id="c4:pitch:0"]') as HTMLElement;
    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });

    const input = screen.getByTestId('radial-ratio-input');
    await user.type(input, '7/6');
    expect(document.querySelector('[data-ghost-overlay="pinned"]')).toBeTruthy();

    await user.keyboard('{Enter}');
    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items).toHaveLength(2);
    expect(items[1].value.pitches[0]).toEqual(monzoPitch({ '2': -1, '3': -1, '7': 1 }));
    // Stays open after Enter so multiple intervals can be typed/picked
    expect(screen.getByTestId('radial-ratio-menu')).toBeInTheDocument();

    // Switching to Rhythm mode closes radial menu and leaves Ratio tool
    await user.click(screen.getByRole('button', { name: 'Rhythm' }));
    expect(screen.queryByTestId('radial-ratio-menu')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Ratio' })).toBeNull();

    // Note that switching back to Pitch restores Ratio tool availability
    await user.click(screen.getByRole('button', { name: 'Pitch' }));
    expect(screen.getByRole('radio', { name: 'Ratio' })).toBeInTheDocument();
  });

  it('handles EDO anchors cleanly via pitchToMidicents fallback on non-octave degrees', async () => {
    const roll = await open([
      {
        id: 'd4',
        value: {
          onset: { quarterNotes: rationalFromNumber(0) },
          interOnset: { quarterNotes: rationalFromNumber(1) },
          duration: { quarterNotes: rationalFromNumber(1) },
          pitches: [pitchFromMidicents(6200)],
          velocity: 0.8,
        },
        label: 'd4',
        provenance: [],
      },
    ]);
    const user = userEvent.setup();
    roll.focus();
    await user.keyboard('8');

    const noteEl = document.querySelector('[data-note-id="d4:pitch:0"]') as HTMLElement;
    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });

    const menu = screen.getByTestId('radial-ratio-menu');
    const fifthWedge = menu.querySelector('[data-ratio="3/2"]') as Element;
    fireEvent.pointerDown(fifthWedge, { button: 0 });
    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items).toHaveLength(2);
    expect(pitchToMidicents(items[1].value.pitches[0])).toBeCloseTo(6901.955, 2);
  });

  it('supports Keep limit persistence across open/close, Shift+Wheel/Shift+2/3 prime jumps, and Anchor as 1/1 clock projection', async () => {
    const roll = await open([seedMonzoNote('g4', 0, { '2': -1, '3': 1 })]);
    const user = userEvent.setup();
    roll.focus();
    await user.keyboard('8');

    const noteEl = document.querySelector('[data-note-id="g4:pitch:0"]') as HTMLElement;
    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });

    const menu = screen.getByTestId('radial-ratio-menu');
    expect(menu).toHaveAttribute('data-ring-start', '0');

    // Shift + Wheel up jumps straight to the first prime odd limit (17 -> ringStart 3)
    fireEvent.wheel(menu, { deltaY: -40, shiftKey: true });
    expect(menu).toHaveAttribute('data-ring-start', '3');
    expect(screen.getAllByTestId('radial-ring-tag')[0]).toHaveAttribute('data-ring', '17');

    // Shift + 3 jumps to next prime (19 -> ringStart 4); Shift + 2 jumps back (17 -> ringStart 3)
    fireEvent.keyDown(window, { code: 'Digit3', key: '#', shiftKey: true });
    expect(menu).toHaveAttribute('data-ring-start', '4');
    fireEvent.keyDown(window, { code: 'Digit2', key: '@', shiftKey: true });
    expect(menu).toHaveAttribute('data-ring-start', '3');

    // Enable Keep limit -> close and reopen preserves ringStart = 3
    await user.click(screen.getByRole('button', { name: 'Keep limit' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('radial-ratio-menu')).toBeNull();

    fireEvent.pointerDown(noteEl, { button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 220 });
    expect(screen.getByTestId('radial-ratio-menu')).toHaveAttribute('data-ring-start', '3');

    // Step back to 0 so 5/4 is visible, enable Anchor as 1/1, hover 5/4 above G4 (3/2):
    // clock dot sits at 5/4 (~115.9 deg) rather than 15/8 (~326.5 deg), while commit still emits 15/8
    fireEvent.keyDown(window, { code: 'Digit2', key: '@', shiftKey: true });
    expect(screen.getByTestId('radial-ratio-menu')).toHaveAttribute('data-ring-start', '0');
    await user.click(screen.getByRole('button', { name: 'Anchor as 1/1' }));
    expect(screen.getByTestId('radial-ratio-menu')).toHaveAttribute('data-anchor-unison', 'true');
    expect(screen.getByTestId('radial-anchor-pill')).toHaveTextContent('From 1/1 (3/2)');

    const thirdWedge = screen
      .getByTestId('radial-ratio-menu')
      .querySelector('[data-ratio="5/4"]') as Element;
    fireEvent.pointerEnter(thirdWedge);
    const clockDot = screen.getByTestId('radial-clock-dot');
    const cx = Number(clockDot.getAttribute('cx'));
    const cy = Number(clockDot.getAttribute('cy'));
    // Clock dot at ~115.9 deg (5/4 = 386.3c) sits in the lower-right quadrant (x > center, y > center)
    const center = Number(screen.getByTestId('radial-hub').getAttribute('cx'));
    expect(cx).toBeGreaterThan(center);
    expect(cy).toBeGreaterThan(center);

    fireEvent.pointerDown(thirdWedge, { button: 0 });
    const items = desk.dataBlocks[0].payload.packet.items as DataItem<NoteEventValue>[];
    expect(items).toHaveLength(2);
    // True unfolded roll pitch is 3/2 * 5/4 = 15/8
    expect(items[1].value.pitches[0]).toEqual(monzoPitch({ '2': -3, '3': 1, '5': 1 }));
  });
});
