import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../ui';

export interface ErrorBoundaryProps {
  label: string;
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Isolates runtime render errors to a single DockStage panel or workbench root so an unhandled
 * component exception never white-screens the rest of the workspace (`W-102`).
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Deliberately silent in production; fallback UI exposes Retry.
  }

  private handleReset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div
          role="alert"
          data-testid="error-boundary-fallback"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: '0.5rem',
            padding: '0.75rem',
            height: '100%',
            boxSizing: 'border-box',
            background: 'var(--panel)',
            color: 'var(--text)',
            borderLeft: '2px solid var(--mark-orange)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--mantine-font-size-xs)',
              fontWeight: 600,
              color: 'var(--mark-orange)',
            }}
          >
            {this.props.label} paused after an error
          </span>
          <span
            style={{
              fontSize: 'var(--mantine-font-size-xs)',
              color: 'var(--text-muted)',
              wordBreak: 'break-word',
            }}
          >
            {this.state.error.message || 'An unexpected error occurred.'}
          </span>
          <Button size="compact-xs" variant="default" onClick={this.handleReset}>
            Retry
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
