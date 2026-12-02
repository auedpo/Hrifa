import { createPersistedStore } from '../../../lib/core';
import type { StorageLike } from '../../../lib/core/storage';
import type { PersistedStore } from '../../../lib/core/store';

/**
 * The loop and the playhead, remembered across a reload (fixes-2 M9). They sit under the workbench
 * prefix, so a saved project captures them and opening one restores them, and outside
 * `compositionSettings` on purpose: a write there rebuilds every transport reader and enters undo
 * history, and a playhead is not an undoable edit. Written only on release or stop, never per frame.
 */
export const SAVED_TRANSPORT_POSITION_KEY = 'hrifa.composition-workbench.transport-position.v1';

export interface SavedTransportPosition {
  loop: { enabled: boolean; startQuarters: number; endQuarters: number };
  playheadQuarters: number;
}

export const defaultSavedTransportPosition = (): SavedTransportPosition => ({
  loop: { enabled: false, startQuarters: 0, endQuarters: 4 },
  playheadQuarters: 0,
});

function quarters(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Missing or bad fields read as today's defaults; an end at or before the start reads as the default loop span. */
export function sanitizeSavedTransportPosition(raw: unknown): SavedTransportPosition {
  const fallback = defaultSavedTransportPosition();
  if (typeof raw !== 'object' || raw === null) {
    return fallback;
  }
  const row = raw as Record<string, unknown>;
  const loopRow =
    typeof row.loop === 'object' && row.loop !== null ? (row.loop as Record<string, unknown>) : {};
  const startQuarters = quarters(loopRow.startQuarters, fallback.loop.startQuarters);
  const endQuarters = quarters(loopRow.endQuarters, fallback.loop.endQuarters);
  // Shorter than the smallest loop `setLoop` allows (MIN_LOOP_QUARTERS in transportStore.ts) reads as the default span.
  const validSpan = endQuarters - startQuarters >= 0.0625;
  return {
    loop: {
      enabled: loopRow.enabled === true,
      startQuarters: validSpan ? startQuarters : fallback.loop.startQuarters,
      endQuarters: validSpan ? endQuarters : fallback.loop.endQuarters,
    },
    playheadQuarters: quarters(row.playheadQuarters, 0),
  };
}

export function createSavedTransportPositionStore(
  storage?: StorageLike
): PersistedStore<SavedTransportPosition> {
  return createPersistedStore<SavedTransportPosition>({
    key: SAVED_TRANSPORT_POSITION_KEY,
    defaultValue: defaultSavedTransportPosition,
    parse: sanitizeSavedTransportPosition,
    storage,
  });
}

export const savedTransportPosition = createSavedTransportPositionStore();
