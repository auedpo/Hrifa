import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Text } from '@mantine/core';
import { sharedAudioContextHost } from '../../../lib/audio';
import { ActionIcon } from '../../../ui';
import { audioTelemetryStore, resetAudioUnderruns } from '../audio/audioTelemetryStore';
import { audioSyncFaultStore } from '../scene/useSceneAudioSync';
import { AudioTelemetryModal } from './AudioTelemetryModal';
import { useHoverInfo } from './hoverInfo';
import classes from './WorkbenchStatusBar.module.css';

/** What the bar says when the pointer is on nothing that has an explanation. */
const idleText = 'Hover over a control, a note or a line for details.';

function readContextStatus(): { state: AudioContextState | 'standby'; sampleRate: number | null } {
  const ctx = sharedAudioContextHost.peekContext();
  return {
    state: ctx ? ctx.state : 'standby',
    sampleRate: ctx && Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : null,
  };
}

function formatSampleRateKhz(sampleRate: number | null): string {
  if (sampleRate === null || sampleRate <= 0) {
    return 'Ready';
  }
  const khz = sampleRate / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

/**
 * The strip along the bottom of the workbench, after Bitwig's: the inspector toggle and the Panels menu at
 * the left, the explanation of whatever the pointer is on in the middle, and the settings toggle at the
 * right. The middle is driven by `data-info` attributes (see `useHoverInfo`), so only this
 * component updates as the pointer moves. The workspace tabs live in the top header (Blender), not here.
 * The two toggles are view toggles: no fill, an accent icon while the panel is open (THEMING.md).
 */
export function WorkbenchStatusBar({
  inspectorOpen,
  onToggleInspector,
  settingsOpen,
  onToggleSettings,
  panelsMenu,
}: {
  inspectorOpen: boolean;
  onToggleInspector(): void;
  settingsOpen: boolean;
  onToggleSettings(): void;
  /** The Panels menu, placed after the inspector toggle at the left. */
  panelsMenu?: ReactNode;
}) {
  const info = useHoverInfo();
  const audioFault = useSyncExternalStore(
    audioSyncFaultStore.subscribeReact,
    audioSyncFaultStore.get
  );
  const telemetry = useSyncExternalStore(
    audioTelemetryStore.subscribeReact,
    audioTelemetryStore.get
  );
  const [contextStatus, setContextStatus] = useState(readContextStatus);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  useEffect(() => {
    setContextStatus(readContextStatus());
    return sharedAudioContextHost.onStateChange(() => {
      setContextStatus(readContextStatus());
    });
  }, []);

  const statusTone =
    audioFault !== null
      ? 'fault'
      : telemetry.underrunCount > 0 || contextStatus.state === 'suspended'
        ? 'warn'
        : contextStatus.state === 'running'
          ? 'active'
          : 'idle';

  const statusLabel =
    audioFault !== null
      ? 'Audio · Fault'
      : telemetry.underrunCount > 0
        ? 'Audio · Warn'
        : contextStatus.state === 'running'
          ? `Audio · ${formatSampleRateKhz(contextStatus.sampleRate)}`
          : contextStatus.state === 'suspended'
            ? 'Audio · Suspended'
            : 'Audio · Standby';

  const loadingPercent =
    telemetry.loading.progress !== null ? ` ${Math.round(telemetry.loading.progress * 100)}%` : '';
  return (
    <div className={classes.bar}>
      <div className={classes.side}>
        <ActionIcon
          variant="subtle"
          color={inspectorOpen ? 'var(--accent)' : undefined}
          size="sm"
          aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
          aria-pressed={inspectorOpen}
          data-info={
            inspectorOpen
              ? 'Hide the inspector: the selected node’s settings and routes.'
              : 'Show the inspector: the selected node’s settings and routes.'
          }
          onClick={onToggleInspector}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </ActionIcon>
        {panelsMenu}
      </div>
      <Text
        className={classes.info}
        size="sm"
        c={info ? undefined : 'dimmed'}
        truncate
        aria-live="polite"
      >
        {info || idleText}
      </Text>
      <div className={classes.side} data-end="true">
        {telemetry.loading.activeCount > 0 && (
          <span
            className={classes.loadPill}
            role="status"
            data-role="audio-loading"
            title={telemetry.loading.label ?? 'Loading audio assets'}
          >
            {telemetry.loading.label ?? 'Loading audio…'}
            {loadingPercent}
          </span>
        )}
        {telemetry.underrunCount > 0 && (
          <button
            type="button"
            className={classes.underrunPill}
            data-role="audio-underrun"
            title="Audio scheduler underruns detected (click to reset)"
            onClick={() => resetAudioUnderruns()}
          >
            Underruns: {telemetry.underrunCount}
          </button>
        )}
        {audioFault && (
          <button
            type="button"
            className={classes.faultPill}
            title={`${audioFault} (click to dismiss)`}
            onClick={() => audioSyncFaultStore.set(null)}
          >
            Audio fault: {audioFault}
          </button>
        )}
        <button
          type="button"
          className={classes.statusPill}
          data-role="audio-status"
          data-tone={statusTone}
          aria-haspopup="dialog"
          aria-expanded={diagnosticsOpen}
          data-info="Audio engine status and diagnostics. Click for sample rate, latency, output device, and error log."
          onClick={() => setDiagnosticsOpen(true)}
        >
          <span className={classes.statusDot} aria-hidden />
          <span>{statusLabel}</span>
        </button>
        <ActionIcon
          variant="subtle"
          color={settingsOpen ? 'var(--accent)' : undefined}
          size="sm"
          aria-label={settingsOpen ? 'Hide settings' : 'Show settings'}
          aria-pressed={settingsOpen}
          data-info={
            settingsOpen
              ? 'Hide the workbench settings panel.'
              : 'Show the workbench settings panel: pitch tuning (EDO) and the rhythm and metronome sounds.'
          }
          onClick={onToggleSettings}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </ActionIcon>
      </div>
      <AudioTelemetryModal opened={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
    </div>
  );
}
