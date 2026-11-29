import { render } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { PianoRoll } from './PianoRoll';
import { computeVisibleRowRange } from './PianoRollLayers';
import type { RollRowDescriptor, RollRows } from './rollRows';

function createLargeTuningRows(count: number): RollRows {
  const rows: RollRowDescriptor[] = Array.from({ length: count }, (_, index) => ({
    id: `edo:${count - 1 - index}`,
    index,
    label: `Step ${count - 1 - index}`,
    tone: index % 2 === 0 ? 'field' : 'root',
    emphasized: index % 12 === 0,
    pitchMidicents: (count - 1 - index) * 50,
  }));
  return {
    kind: 'tuning',
    rowCount: count,
    gutterWidth: 72,
    rowAt: (index) => rows[Math.max(0, Math.min(count - 1, index))]!,
    rowIndexFor: ({ pitchMidicents }) =>
      Math.max(0, Math.min(count - 1, count - 1 - Math.round(pitchMidicents / 50))),
  };
}

describe('M3a: PianoRoll vertical pitch-row culling', () => {
  it('computes bounded visible row windows with clamping', () => {
    expect(computeVisibleRowRange(256, 16, 0, 320, 4)).toEqual({ start: 0, end: 24 });
    expect(computeVisibleRowRange(256, 16, 1600, 320, 4)).toEqual({ start: 96, end: 124 });
    expect(computeVisibleRowRange(256, 16, 5000, 320, 4)).toEqual({ start: 232, end: 255 });
  });

  it('renders only visible rows + overscan on a 256-row tuning roll and updates on scrollTop', () => {
    const rows = createLargeTuningRows(256);
    const notes = [
      { id: 'n-top', label: 'Top', start: 0, duration: 1, pitchMidicents: 255 * 50 },
      { id: 'n-sel-offscreen', label: 'Sel', start: 0, duration: 1, pitchMidicents: 5 * 50 },
      { id: 'n-hidden', label: 'Hidden', start: 0, duration: 1, pitchMidicents: 10 * 50 },
    ];

    const baseProps = {
      notes,
      duration: 8,
      gridLines: [],
      rows,
      height: 360,
      selectedIds: ['n-sel-offscreen'],
      onViewChange: vi.fn(),
    };

    const { rerender } = render(
      <PianoRoll
        {...baseProps}
        view={{
          pixelsPerQuarter: 80,
          pixelsPerSemitone: 16,
          scrollLeft: 0,
          scrollTop: 0,
          followPlayback: false,
          framed: true,
        }}
      />
    );

    const renderedTopKeys = document.querySelectorAll('[data-row-id]');
    expect(renderedTopKeys.length).toBeGreaterThan(20);
    expect(renderedTopKeys.length).toBeLessThan(64);
    expect(document.querySelector('[data-row-id="edo:255"]')).not.toBeNull();
    expect(document.querySelector('[data-row-id="edo:10"]')).toBeNull();

    // Visible top note renders; unselected far-offscreen note is culled; selected offscreen note stays mounted
    expect(document.querySelector('[data-note-id="n-top"]')).not.toBeNull();
    expect(document.querySelector('[data-note-id="n-hidden"]')).toBeNull();
    expect(document.querySelector('[data-note-id="n-sel-offscreen"]')).not.toBeNull();

    // Scroll near the bottom -> top rows unmount, bottom rows mount cleanly
    rerender(
      <PianoRoll
        {...baseProps}
        view={{
          pixelsPerQuarter: 80,
          pixelsPerSemitone: 16,
          scrollLeft: 0,
          scrollTop: 220 * 16,
          followPlayback: false,
          framed: true,
        }}
      />
    );
    expect(document.querySelector('[data-row-id="edo:255"]')).toBeNull();
    expect(document.querySelector('[data-row-id="edo:10"]')).not.toBeNull();
    expect(document.querySelector('[data-note-id="n-hidden"]')).not.toBeNull();
  });
});
