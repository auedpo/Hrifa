import { fireEvent, render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commandRouter } from '../../../lib/commands';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { packet as createNotePacket } from '../model';
import { musicalDuration, musicalPosition } from '../musicalTime';
import { startMixerGainDrag, startMixerPanDrag } from './mixerDrag';
import { NOTES_EDITOR_PANEL_ID, useNotesEditorKeyboard } from './useNotesEditorKeyboard';
import { VuGainPill } from './VuGainPill';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

describe('M2b: detents, lostpointercapture cleanup, and CommandRouter migration', () => {
  beforeEach(() => {
    commandRouter.setFocusedPanel(null);
  });

  it('snaps mixer gain/pan detents (bypassable with Shift) and cleans up on lostpointercapture', () => {
    const strip = document.createElement('div');
    strip.dataset.kind = 'track';
    const panRow = document.createElement('div');
    const panTrack = document.createElement('div');
    panRow.appendChild(panTrack);
    strip.appendChild(panRow);
    document.body.appendChild(strip);

    // 1. Gain drag near 0 dB snaps magnetically to 0 and cleans up on lostpointercapture
    const onGainPreview = vi.fn();
    const onGainCommit = vi.fn();
    startMixerGainDrag(
      {
        button: 0,
        clientY: 100,
        pointerId: 5,
        currentTarget: strip,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as never,
      {
        writable: true,
        startGainDb: -1.0,
        onPreview: onGainPreview,
        onCommit: onGainCommit,
      }
    );
    expect(strip.dataset.dragging).toBe('true');
    // +3px up = +0.9 dB -> -0.1 dB (inside +/- 0.45 dB detent -> snaps cleanly to 0)
    fireEvent.pointerMove(strip, { clientY: 97, pointerId: 5 });
    expect(onGainPreview).toHaveBeenLastCalledWith(0);
    strip.dispatchEvent(new Event('lostpointercapture'));
    expect(strip.dataset.dragging).toBeUndefined();
    expect(onGainCommit).toHaveBeenCalledTimes(1);
    expect(onGainCommit).toHaveBeenLastCalledWith(0);

    // 2. Pan Shift+drag bypasses center detent while normal drag snaps to 0
    const onPanPreview = vi.fn();
    const onPanCommit = vi.fn();
    startMixerPanDrag(
      {
        button: 0,
        clientX: 100,
        pointerId: 6,
        currentTarget: panTrack,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as never,
      {
        writable: true,
        initialPan: 0.08,
        onPreview: onPanPreview,
        onCommit: onPanCommit,
      }
    );
    // Normal drag near 0 snaps to 0
    fireEvent.pointerMove(panTrack, { clientX: 98, pointerId: 6 }); // ~0.023 -> 0
    expect(onPanPreview).toHaveBeenLastCalledWith(0);
    // Shift+drag moves finely off zero without snapping back into 0
    fireEvent.pointerMove(panTrack, { clientX: 103, shiftKey: true, pointerId: 6 });
    expect(onPanPreview).not.toHaveBeenLastCalledWith(0);
    panTrack.dispatchEvent(new Event('lostpointercapture'));
    expect(onPanCommit).toHaveBeenCalledTimes(1);

    strip.remove();
  });

  it('applies 0 dB magnetic detent and cleans up on lostpointercapture in VuGainPill', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <VuGainPill busId="t1" label="Bass" gainDb={-1.0} onPreview={onPreview} onChange={onChange} />
    );
    const pill = screen.getByRole('slider', { name: 'Gain Bass' });
    fireEvent.pointerDown(pill, { button: 0, clientY: 100, pointerId: 7 });
    fireEvent.pointerMove(pill, { clientY: 97, pointerId: 7 }); // +0.84 -> -0.16 dB -> snaps to 0
    expect(onPreview).toHaveBeenLastCalledWith(0);
    fireEvent.lostPointerCapture(pill, { pointerId: 7 });
    expect(pill).not.toHaveAttribute('data-dragging');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('registers NotesEditor keyboard shortcuts via commandRouter', () => {
    const commit = vi.fn();
    const note = {
      id: 'n1',
      provenance: [],
      value: {
        onset: musicalPosition(0),
        duration: musicalDuration(1),
        pitches: [edoPitch(12, 0)],
        velocity: 0.8,
      },
    };
    const dataPacket = createNotePacket('events', 'note', [note]);
    const block = {
      id: 'b1',
      name: 'Notes',
      typeId: 'notes',
      payload: { kind: 'packet' as const, packet: dataPacket },
    };

    function Harness() {
      const kb = useNotesEditorKeyboard({
        dataBlock: block as never,
        packet: dataPacket,
        snapUnit: 1,
        picking: false,
        inputScope: { pointerHeld: false },
        selectionRef: { current: { ids: ['n1'], range: null } },
        rhythm: null,
        tuningRows: undefined,
        blockMeter: '4/4',
        activeNotation: 'cents' as never,
        activeNotationRoot: 0 as never,
        commitDataBlockEditById: vi.fn(),
        latestDataBlockById: () => block as never,
        commit,
        setSelection: vi.fn(),
        setAnnouncement: vi.fn(),
        setNotice: vi.fn(),
        onRevealNote: vi.fn(),
      });
      return (
        <div
          data-testid="roll"
          tabIndex={0}
          onFocusCapture={kb.onRollFocusCapture}
          onBlurCapture={kb.onRollBlurCapture}
          onKeyUp={kb.onRollKeyUp}
          onKeyDown={kb.onRollKeyDown}
        />
      );
    }

    render(<Harness />);
    const panelIds = commandRouter
      .listBindings('panel')
      .filter((b) => b.panelId === NOTES_EDITOR_PANEL_ID)
      .map((b) => b.id);
    expect(panelIds).toEqual(
      expect.arrayContaining([
        'notes-editor.arrow-alt-guard',
        'notes-editor.arrow-edit',
        'notes-editor.copy',
        'notes-editor.paste',
      ])
    );

    const roll = screen.getByTestId('roll');
    fireEvent.focus(roll);
    expect(commandRouter.getFocusedPanel()).toBe(NOTES_EDITOR_PANEL_ID);

    fireEvent.keyDown(roll, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
