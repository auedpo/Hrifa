import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MantineProvider } from '@mantine/core';
import { MuteButton } from './LetterToggle';

describe('MuteButton', () => {
  it('shows M, reports the pressed state and calls back with the next one', async () => {
    const onToggle = vi.fn();
    render(
      <MantineProvider>
        <MuteButton pressed={false} onToggle={onToggle} label="Mute Piano" />
      </MantineProvider>
    );
    const button = screen.getByRole('button', { name: 'Mute Piano' });
    expect(button).toHaveTextContent('M');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('does not let the click reach the row around it, and inherited marks it only while off', async () => {
    const onRow = vi.fn();
    render(
      <MantineProvider>
        <div onClick={onRow}>
          <MuteButton pressed={false} inherited onToggle={() => {}} label="Mute A" />
          <MuteButton pressed inherited onToggle={() => {}} label="Mute B" />
        </div>
      </MantineProvider>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Mute A' }));
    expect(onRow).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Mute A' })).toHaveAttribute(
      'data-inherited',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Mute B' })).not.toHaveAttribute('data-inherited');
  });
});
