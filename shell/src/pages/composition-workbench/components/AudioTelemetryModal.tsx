import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Modal, Text } from '@mantine/core';
import { sharedAudioContextHost, type AudioContextHost } from '../../../lib/audio';
import { Button } from '../../../ui';
import {
  audioTelemetryStore,
  clearAudioTelemetryEvents,
  resetAudioUnderruns,
  type AudioTelemetryEventKind,
} from '../audio/audioTelemetryStore';
import { audioSyncFaultStore } from '../scene/useSceneAudioSync';
import classes from './AudioTelemetryModal.module.css';

export interface AudioTelemetryModalProps {
  opened: boolean;
  onClose(): void;
  host?: Pick<
    AudioContextHost,
    'peekContext' | 'resume' | 'supportsSinkId' | 'getSinkId' | 'onStateChange'
  >;
}

interface ContextTelemetrySnapshot {
  state: AudioContextState | 'standby';
  sampleRate: number | null;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  currentTimeSec: number | null;
  sinkId: string;
  sinkSupported: boolean;
}

const CONTEXT_POLL_MS = 1000;

function readContextSnapshot(
  host: NonNullable<AudioTelemetryModalProps['host']>
): ContextTelemetrySnapshot {
  const ctx = host.peekContext() as
    | (AudioContext & { baseLatency?: number; outputLatency?: number })
    | null;
  return {
    state: ctx ? ctx.state : 'standby',
    sampleRate: ctx && Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : null,
    baseLatencyMs:
      ctx && typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency)
        ? ctx.baseLatency * 1000
        : null,
    outputLatencyMs:
      ctx && typeof ctx.outputLatency === 'number' && Number.isFinite(ctx.outputLatency)
        ? ctx.outputLatency * 1000
        : null,
    currentTimeSec:
      ctx && typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime)
        ? ctx.currentTime
        : null,
    sinkId: host.getSinkId(),
    sinkSupported: host.supportsSinkId(),
  };
}

function formatContextState(state: ContextTelemetrySnapshot['state']): string {
  switch (state) {
    case 'running':
      return 'Running';
    case 'suspended':
      return 'Suspended';
    case 'closed':
      return 'Closed';
    default:
      return 'Standby (idle)';
  }
}

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const millis = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${millis}`;
}

function formatEventKind(kind: AudioTelemetryEventKind): string {
  switch (kind) {
    case 'underrun':
      return 'UNDERRUN';
    case 'sync-fault':
      return 'SYNC FAULT';
    case 'playback-error':
      return 'PLAYBACK';
    case 'load-error':
      return 'LOAD';
  }
}

/**
 * Extended audio diagnostics and session error/event modal opened from `WorkbenchStatusBar`'s
 * always-on status pill. Only polls live `AudioContext` timing while open (`1000 ms`).
 */
export function AudioTelemetryModal({
  opened,
  onClose,
  host = sharedAudioContextHost,
}: AudioTelemetryModalProps) {
  const telemetry = useSyncExternalStore(
    audioTelemetryStore.subscribeReact,
    audioTelemetryStore.get
  );
  const audioFault = useSyncExternalStore(
    audioSyncFaultStore.subscribeReact,
    audioSyncFaultStore.get
  );
  const [contextSnap, setContextSnap] = useState<ContextTelemetrySnapshot>(() =>
    readContextSnapshot(host)
  );
  const [copied, setCopied] = useState(false);

  const refreshContext = useCallback(() => {
    setContextSnap(readContextSnapshot(host));
  }, [host]);

  useEffect(() => {
    if (!opened) {
      return undefined;
    }
    refreshContext();
    const unsubState = host.onStateChange(() => refreshContext());
    const timer = globalThis.setInterval(refreshContext, CONTEXT_POLL_MS);
    return () => {
      unsubState();
      globalThis.clearInterval(timer);
    };
  }, [host, opened, refreshContext]);

  const sampleRateLabel =
    contextSnap.sampleRate !== null ? `${contextSnap.sampleRate.toLocaleString('en-US')} Hz` : '—';
  const latencyLabel = (() => {
    const parts: string[] = [];
    if (contextSnap.baseLatencyMs !== null) {
      parts.push(`base ${contextSnap.baseLatencyMs.toFixed(1)} ms`);
    }
    if (contextSnap.outputLatencyMs !== null) {
      parts.push(`out ${contextSnap.outputLatencyMs.toFixed(1)} ms`);
    }
    return parts.length > 0 ? parts.join(' · ') : '—';
  })();
  const clockLabel =
    contextSnap.currentTimeSec !== null ? `${contextSnap.currentTimeSec.toFixed(2)} s` : '—';
  const outputLabel = contextSnap.sinkId || 'System default';
  const loadingLabel =
    telemetry.loading.activeCount > 0
      ? `${telemetry.loading.label ?? 'Loading…'}${
          telemetry.loading.progress !== null
            ? ` ${Math.round(telemetry.loading.progress * 100)}%`
            : ''
        }`
      : 'Idle';

  async function handleCopyReport() {
    const lines = [
      `State: ${formatContextState(contextSnap.state)}`,
      `Sample rate: ${sampleRateLabel}`,
      `Latency: ${latencyLabel}`,
      `Clock: ${clockLabel}`,
      `Output sink: ${outputLabel} (${contextSnap.sinkSupported ? 'setSinkId supported' : 'default only'})`,
      `Underruns: ${telemetry.underrunCount}`,
      `Active fault: ${audioFault ?? 'none'}`,
      `Events (${telemetry.events.length}):`,
      ...telemetry.events.map(
        (ev) =>
          `- [${formatTimestamp(ev.atMs)}] ${formatEventKind(ev.kind)}: ${ev.message}${
            ev.detail ? ` (${ev.detail})` : ''
          }`
      ),
    ];
    try {
      await globalThis.navigator?.clipboard?.writeText(lines.join('\n'));
      setCopied(true);
      globalThis.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Modal opened={opened} onClose={onClose} title="Audio engine & diagnostics" size="md" centered>
      <div className={classes.body}>
        <div className={classes.section}>
          <div className={classes.sectionHeader}>
            <span className={classes.sectionTitle}>Hardware &amp; Engine</span>
            {contextSnap.state === 'suspended' && (
              <Button
                size="compact-xs"
                variant="light"
                onClick={() => {
                  void host.resume().then(refreshContext);
                }}
              >
                Resume context
              </Button>
            )}
          </div>
          <dl className={classes.metricsGrid}>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Context</dt>
              <dd className={classes.metricValue} data-role="telemetry-context-state">
                {formatContextState(contextSnap.state)}
              </dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Sample rate</dt>
              <dd className={classes.metricValue} data-role="telemetry-sample-rate">
                {sampleRateLabel}
              </dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Latency</dt>
              <dd className={classes.metricValue}>{latencyLabel}</dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Audio clock</dt>
              <dd className={classes.metricValue}>{clockLabel}</dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Output</dt>
              <dd className={classes.metricValue} data-role="telemetry-output-sink">
                {outputLabel}
              </dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Asset loads</dt>
              <dd className={classes.metricValue}>{loadingLabel}</dd>
            </div>
            <div className={classes.metricRow}>
              <dt className={classes.metricLabel}>Underruns</dt>
              <dd className={classes.metricValue} data-role="telemetry-underrun-count">
                <span>{telemetry.underrunCount}</span>
                {telemetry.lastUnderrunAtMs !== null && (
                  <span className={classes.mutedNote}>
                    last at {formatTimestamp(telemetry.lastUnderrunAtMs)}
                  </span>
                )}
                {telemetry.underrunCount > 0 && (
                  <Button size="compact-xs" variant="subtle" onClick={() => resetAudioUnderruns()}>
                    Reset
                  </Button>
                )}
              </dd>
            </div>
          </dl>
        </div>

        {audioFault && (
          <div className={classes.faultBox} role="alert" data-role="telemetry-active-fault">
            <div className={classes.faultText}>
              <span className={classes.faultTitle}>Active sync fault</span>
              <span>{audioFault}</span>
            </div>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => audioSyncFaultStore.set(null)}
            >
              Dismiss
            </Button>
          </div>
        )}

        <div className={classes.section}>
          <div className={classes.sectionHeader}>
            <span className={classes.sectionTitle}>Events ({telemetry.events.length})</span>
            <div className={classes.actions}>
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => {
                  void handleCopyReport();
                }}
              >
                {copied ? 'Copied' : 'Copy report'}
              </Button>
              <Button
                size="compact-xs"
                variant="subtle"
                disabled={telemetry.events.length === 0}
                onClick={() => clearAudioTelemetryEvents()}
              >
                Clear log
              </Button>
            </div>
          </div>
          {telemetry.events.length === 0 ? (
            <Text size="xs" c="dimmed" data-role="telemetry-empty-log">
              No audio underruns or errors recorded in this session.
            </Text>
          ) : (
            <ul className={classes.logList} data-role="telemetry-event-log">
              {telemetry.events.map((event) => (
                <li key={event.id} className={classes.logItem}>
                  <span className={classes.logTime}>{formatTimestamp(event.atMs)}</span>
                  <span className={classes.logKind} data-kind={event.kind}>
                    {formatEventKind(event.kind)}
                  </span>
                  <span className={classes.logMessage}>
                    {event.message}
                    {event.detail ? ` — ${event.detail}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
