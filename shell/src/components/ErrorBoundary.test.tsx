import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MantineProvider } from '@mantine/core';
import { ErrorBoundary } from './ErrorBoundary';

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Compressor boom');
  }
  return <div data-testid="recovered">Healthy panel</div>;
}

describe('ErrorBoundary', () => {
  it('isolates a throwing panel while keeping sibling panels intact and recovers on Retry', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    function Harness() {
      const [fail, setFail] = useState(true);
      return (
        <MantineProvider>
          <div data-testid="sibling">Sibling stays live</div>
          <ErrorBoundary label="Mixer" onReset={() => setFail(false)}>
            <Boom shouldThrow={fail} />
          </ErrorBoundary>
        </MantineProvider>
      );
    }

    render(<Harness />);

    expect(screen.getByTestId('sibling')).toBeInTheDocument();
    expect(screen.getByTestId('error-boundary-fallback')).toHaveTextContent('Compressor boom');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByTestId('recovered')).toHaveTextContent('Healthy panel');

    spy.mockRestore();
  });
});
