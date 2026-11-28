import { useState } from 'react';
import { fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defaultPianoRollView, type PianoRollViewState } from './model';
import { PianoRoll, type PianoRollProps } from './PianoRoll';

function Harness(props: Partial<PianoRollProps>) {
  const [view, setView] = useState<PianoRollViewState>({
    ...defaultPianoRollView,
    pixelsPerQuarter: 40,
    framed: true,
  });
  return (
    <PianoRoll
      notes={[{ id: 'a', start: 2, duration: 2, pitchMidicents: 6000, label: 'C4', velocity: 0.8 }]}
      duration={16}
      gridLines={[]}
      gridUnit={1}
      view={view}
      onViewChange={setView}
      {...props}
    />
  );
}

describe('PianoRoll opt-in ruler seek & loop drag', () => {
  it('calls onSeek on a ruler click and ignores zoom drags', () => {
    const onSeek = vi.fn();
    render(<Harness fluidNavigation onSeek={onSeek} />);
    const ruler = screen.getByTestId('roll-ruler');
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 0, right: 740, bottom: 32, width: 640, height: 32 }) as DOMRect;

    // Click at 120 px from ruler left (at 40 px/quarter -> quarter 3)
    fireEvent.pointerDown(ruler, { button: 0, clientX: 220, clientY: 12, pointerId: 1 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: 220, clientY: 12, pointerId: 1 });
    expect(onSeek).toHaveBeenCalledWith(3);

    // Drag >= 4 px (zoom gesture) does NOT trigger seek
    onSeek.mockClear();
    fireEvent.pointerDown(ruler, { button: 0, clientX: 220, clientY: 12, pointerId: 2 });
    fireEvent.pointerMove(ruler, { button: 0, clientX: 220, clientY: 42, pointerId: 2 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: 220, clientY: 42, pointerId: 2 });
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('drags loop band start, end, and body when onLoopChange is passed', () => {
    const onLoopChange = vi.fn();
    render(<Harness loopBand={{ start: 2, end: 6 }} onLoopChange={onLoopChange} />);
    const band = screen.getByTestId('roll-loop-band');
    // Band spans [80px, 240px], width 160px
    band.getBoundingClientRect = () =>
      ({ left: 180, top: 0, right: 340, bottom: 6, width: 160, height: 6 }) as DOMRect;

    // Drag right edge +40px (+1 quarter)
    fireEvent.pointerDown(band, { button: 0, clientX: 338, clientY: 3, pointerId: 3 });
    fireEvent.pointerMove(band, { button: 0, clientX: 378, clientY: 3, pointerId: 3 });
    fireEvent.pointerUp(band, { button: 0, clientX: 378, clientY: 3, pointerId: 3 });
    expect(onLoopChange).toHaveBeenLastCalledWith({ start: 2, end: 7 });

    // Drag body +80px (+2 quarters)
    onLoopChange.mockClear();
    fireEvent.pointerDown(band, { button: 0, clientX: 260, clientY: 3, pointerId: 4 });
    fireEvent.pointerMove(band, { button: 0, clientX: 340, clientY: 3, pointerId: 4 });
    fireEvent.pointerUp(band, { button: 0, clientX: 340, clientY: 3, pointerId: 4 });
    expect(onLoopChange).toHaveBeenLastCalledWith({ start: 4, end: 8 });
  });

  it('keeps loop band inert when onLoopChange is omitted', () => {
    render(<Harness loopBand={{ start: 2, end: 6 }} />);
    const band = screen.getByTestId('roll-loop-band');
    expect(band).not.toHaveAttribute('data-interactive');
  });
});
