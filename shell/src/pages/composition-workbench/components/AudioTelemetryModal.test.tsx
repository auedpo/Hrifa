import { act, fireEvent, render, screen } from '@test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioContextHost } from '../../../lib/audio';
import {
  recordAudioTelemetryEvent,
  reportAudioUnderrun,
  resetAudioTelemetry,
} from '../audio/audioTelemetryStore';
import { audioSyncFaultStore } from '../scene/useSceneAudioSync';
import { AudioTelemetryModal } from './AudioTelemetryModal';
import { WorkbenchStatusBar } from './WorkbenchStatusBar';

afterEach(() => {
  resetAudioTelemetry();
  audioSyncFaultStore.set(null);
  vi.restoreAllMocks();
});

describe('WorkbenchStatusBar always-on audio pill & AudioTelemetryModal', () => {
  it('renders an always-on audio status pill when idle and opens diagnostics modal on click', async () => {
    render(
      <WorkbenchStatusBar
        inspectorOpen={false}
        onToggleInspector={() => undefined}
        settingsOpen={false}
        onToggleSettings={() => undefined}
      />
    );

    const statusPill = screen.getByRole('button', { name: /Audio · Standby/i });
    expect(statusPill).toHaveAttribute('data-tone', 'idle');

    fireEvent.click(statusPill);
    expect(await screen.findByText('Audio engine & diagnostics')).toBeInTheDocument();
    expect(screen.getByText('Standby (idle)')).toBeInTheDocument();
    expect(
      screen.getByText('No audio underruns or errors recorded in this session.')
    ).toBeInTheDocument();
  });

  it('tracks underruns and session errors, resetting and clearing cleanly from the modal', async () => {
    render(
      <WorkbenchStatusBar
        inspectorOpen={false}
        onToggleInspector={() => undefined}
        settingsOpen={false}
        onToggleSettings={() => undefined}
      />
    );

    act(() => {
      reportAudioUnderrun(1, 'Stalled 1.2s');
      recordAudioTelemetryEvent('playback-error', 'Transport failed to start');
      audioSyncFaultStore.set('Gain out of range');
      recordAudioTelemetryEvent('sync-fault', 'Gain out of range');
    });

    const pill = screen.getByRole('button', { name: /Audio · Fault/i });
    expect(pill).toHaveAttribute('data-tone', 'fault');

    fireEvent.click(pill);
    expect(await screen.findByText('Active sync fault')).toBeInTheDocument();
    expect(screen.getByText('Events (3)')).toBeInTheDocument();
    expect(screen.getByText(/Transport failed to start/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear log' }));
    expect(
      screen.getByText('No audio underruns or errors recorded in this session.')
    ).toBeInTheDocument();
  });

  it('displays live AudioContext sample rate, latency, and output sink inside AudioTelemetryModal', () => {
    const fakeHost: Pick<
      AudioContextHost,
      'peekContext' | 'resume' | 'supportsSinkId' | 'getSinkId' | 'onStateChange'
    > = {
      peekContext: () =>
        ({
          state: 'running',
          sampleRate: 48000,
          baseLatency: 0.005,
          outputLatency: 0.012,
          currentTime: 4.25,
        }) as unknown as AudioContext,
      resume: vi.fn(async () => undefined),
      supportsSinkId: () => true,
      getSinkId: () => 'usb-dac',
      onStateChange: () => () => undefined,
    };

    render(<AudioTelemetryModal opened onClose={() => undefined} host={fakeHost} />);

    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.getByText('48,000 Hz')).toBeInTheDocument();
    expect(screen.getByText('base 5.0 ms · out 12.0 ms')).toBeInTheDocument();
    expect(screen.getByText('4.25 s')).toBeInTheDocument();
    expect(screen.getByText('usb-dac')).toBeInTheDocument();
  });
});
