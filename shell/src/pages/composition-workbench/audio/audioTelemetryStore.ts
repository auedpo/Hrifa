import { createStore } from '../../../lib/core';

export interface AudioLoadingStatus {
  activeCount: number;
  label: string | null;
  progress: number | null;
}

export type AudioTelemetryEventKind = 'underrun' | 'sync-fault' | 'playback-error' | 'load-error';

export interface AudioTelemetryEvent {
  id: number;
  atMs: number;
  kind: AudioTelemetryEventKind;
  message: string;
  detail?: string;
}

export interface AudioTelemetrySnapshot {
  underrunCount: number;
  lastUnderrunAtMs: number | null;
  loading: AudioLoadingStatus;
  events: readonly AudioTelemetryEvent[];
}

interface ActiveLoadEntry {
  label: string;
  progress: number | null;
}

const MAX_TELEMETRY_EVENTS = 50;

const INITIAL_LOADING: AudioLoadingStatus = {
  activeCount: 0,
  label: null,
  progress: null,
};

const defaultTelemetrySnapshot = (): AudioTelemetrySnapshot => ({
  underrunCount: 0,
  lastUnderrunAtMs: null,
  loading: INITIAL_LOADING,
  events: [],
});

export const audioTelemetryStore = createStore<AudioTelemetrySnapshot>(defaultTelemetrySnapshot);

const activeLoads = new Map<string, ActiveLoadEntry>();
let nextEventSeq = 1;

function prependEvent(
  events: readonly AudioTelemetryEvent[],
  kind: AudioTelemetryEventKind,
  message: string,
  detail?: string,
  atMs = Date.now()
): readonly AudioTelemetryEvent[] {
  const entry: AudioTelemetryEvent = {
    id: nextEventSeq++,
    atMs,
    kind,
    message,
    ...(detail ? { detail } : {}),
  };
  return [entry, ...events].slice(0, MAX_TELEMETRY_EVENTS);
}

function computeLoadingStatus(): AudioLoadingStatus {
  if (activeLoads.size === 0) {
    return INITIAL_LOADING;
  }
  const entries = [...activeLoads.values()];
  const latest = entries[entries.length - 1];
  const numericProgress = entries
    .map((entry) => entry.progress)
    .filter((value): value is number => value !== null && Number.isFinite(value));
  const avgProgress =
    numericProgress.length > 0
      ? Math.max(
          0,
          Math.min(1, numericProgress.reduce((sum, v) => sum + v, 0) / numericProgress.length)
        )
      : null;
  return {
    activeCount: activeLoads.size,
    label: latest.label,
    progress: avgProgress,
  };
}

function syncLoading(): void {
  const nextLoading = computeLoadingStatus();
  audioTelemetryStore.set((prev) => ({
    ...prev,
    loading: nextLoading,
  }));
}

/** Increments the global audio scheduler underrun counter and records a session event. */
export function reportAudioUnderrun(delta = 1, detail?: string): void {
  const step = Number.isFinite(delta) ? Math.max(1, Math.round(delta)) : 1;
  const now = Date.now();
  const message =
    step > 1 ? `${step} scheduler underruns detected` : 'Audio scheduler underrun detected';
  audioTelemetryStore.set((prev) => ({
    ...prev,
    underrunCount: prev.underrunCount + step,
    lastUnderrunAtMs: now,
    events: prependEvent(prev.events, 'underrun', message, detail, now),
  }));
}

/** Appends an audio diagnostic/error entry to the capped session event log. */
export function recordAudioTelemetryEvent(
  kind: AudioTelemetryEventKind,
  message: string,
  detail?: string
): void {
  audioTelemetryStore.set((prev) => ({
    ...prev,
    events: prependEvent(prev.events, kind, message, detail),
  }));
}

/** Clears the session error & event log. */
export function clearAudioTelemetryEvents(): void {
  audioTelemetryStore.set((prev) => (prev.events.length === 0 ? prev : { ...prev, events: [] }));
}

/** Clears the accumulated underrun counter in response to user acknowledgment. */
export function resetAudioUnderruns(): void {
  audioTelemetryStore.set((prev) =>
    prev.underrunCount === 0 && prev.lastUnderrunAtMs === null
      ? prev
      : { ...prev, underrunCount: 0, lastUnderrunAtMs: null }
  );
}

/** Registers an active asynchronous audio load/render task and returns an idempotent cleanup callback. */
export function beginAudioLoad(
  id: string,
  label: string,
  progress: number | null = null
): () => void {
  activeLoads.set(id, { label, progress });
  syncLoading();
  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    endAudioLoad(id);
  };
}

/** Updates the fractional `[0, 1]` progress (or `null` when indeterminate) for an active audio load. */
export function updateAudioLoadProgress(id: string, progress: number | null, label?: string): void {
  const existing = activeLoads.get(id);
  if (!existing) {
    return;
  }
  const normalized =
    progress !== null && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : null;
  activeLoads.set(id, {
    label: label ?? existing.label,
    progress: normalized,
  });
  syncLoading();
}

/** Removes an active load entry by id. */
export function endAudioLoad(id: string): void {
  if (activeLoads.delete(id)) {
    syncLoading();
  }
}

/** Resets all telemetry and active loads (intended for tests). */
export function resetAudioTelemetry(): void {
  activeLoads.clear();
  nextEventSeq = 1;
  audioTelemetryStore.reset();
}
