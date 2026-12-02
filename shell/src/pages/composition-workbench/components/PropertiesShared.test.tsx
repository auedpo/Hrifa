import { render, screen, userEvent } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { CommitField } from './PropertiesShared';

describe('CommitField (W-148)', () => {
  it('a refused entry shows the last valid value again, with no red', async () => {
    const onCommit = vi.fn(() => 'Not a value.');
    render(<CommitField value="4" ariaLabel="Amount" onCommit={onCommit} />);
    const input = screen.getByRole('textbox', { name: 'Amount' });
    await userEvent.clear(input);
    await userEvent.type(input, 'xyz{Enter}');
    expect(onCommit).toHaveBeenCalledWith('xyz');
    expect(input).toHaveValue('4');
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });
});
