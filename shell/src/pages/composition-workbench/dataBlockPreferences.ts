import { useCallback } from 'react';
import { createPersistedStore } from '../../lib/core';
import { useStore } from '../../lib/core/react';
import { useGatedStore } from './PanelParkGate';

/**
 * Per-viewer defaults for "New data-block" (type and length in bars). They live under a key outside the
 * workbench prefix (`hrifa.composition-workbench.`), so a saved project never captures them, and
 * they are never recorded in history.
 */
export const DATA_BLOCK_DEFAULTS_KEY = 'hrifa.data-block-defaults.v1';

export const MIN_DATA_BLOCK_BARS = 1;
export const MAX_DATA_BLOCK_BARS = 64;

export interface DataBlockDefaults {
  /** Id of a registered data-block type. */
  typeId: string;
  /** Length of a new data-block, in whole bars of the project meter. */
  bars: number;
}

const defaults: DataBlockDefaults = { typeId: 'notes', bars: 1 };

function sanitizeDataBlockDefaults(raw: unknown): DataBlockDefaults {
  if (typeof raw !== 'object' || raw === null) {
    return defaults;
  }
  const parsed = raw as Record<string, unknown>;
  const bars = parsed.bars;
  return {
    typeId:
      typeof parsed.typeId === 'string' && parsed.typeId !== '' ? parsed.typeId : defaults.typeId,
    bars:
      typeof bars === 'number' &&
      Number.isInteger(bars) &&
      bars >= MIN_DATA_BLOCK_BARS &&
      bars <= MAX_DATA_BLOCK_BARS
        ? bars
        : defaults.bars,
  };
}

const dataBlockDefaultsStore = createPersistedStore<DataBlockDefaults>({
  key: DATA_BLOCK_DEFAULTS_KEY,
  defaultValue: defaults,
  parse: sanitizeDataBlockDefaults,
});

export function readDataBlockDefaults(): DataBlockDefaults {
  return dataBlockDefaultsStore.get();
}

export function writeDataBlockDefaults(patch: Partial<DataBlockDefaults>) {
  dataBlockDefaultsStore.set((prev) => sanitizeDataBlockDefaults({ ...prev, ...patch }));
}

/** The New data-block defaults, shared live between every component that uses them. */
export function useDataBlockDefaults() {
  const value = useStore(useGatedStore(dataBlockDefaultsStore));
  const update = useCallback(
    (patch: Partial<DataBlockDefaults>) => writeDataBlockDefaults(patch),
    []
  );
  return [value, update] as const;
}
