import { fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { MuteButton, SoloButton } from './LetterToggle';

describe('LetterToggle (MuteButton & SoloButton)', () => {
  it('renders M and S toggles, forwards event modifiers, and sets data-inherited when inherited', () => {
    const onMute = vi.fn();
    const onSolo = vi.fn();
    render(
      <>
        <MuteButton pressed={false} inherited label="Mute Track 1" onToggle={onMute} />
        <SoloButton pressed={false} inherited label="Solo Track 1" onToggle={onSolo} />
      </>
    );

    const mute = screen.getByRole('button', { name: 'Mute Track 1' });
    const solo = screen.getByRole('button', { name: 'Solo Track 1' });
    expect(mute).toHaveAttribute('data-inherited', 'true');
    expect(solo).toHaveAttribute('data-inherited', 'true');
    expect(solo).toHaveTextContent('S');

    fireEvent.click(solo, { ctrlKey: true });
    expect(onSolo).toHaveBeenCalledTimes(1);
    expect(onSolo.mock.calls[0][0]).toBe(true);
    expect(onSolo.mock.calls[0][1].ctrlKey).toBe(true);
  });
});
