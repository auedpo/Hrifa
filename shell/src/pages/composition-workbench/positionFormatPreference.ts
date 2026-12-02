import { createPersistedStore } from '../../lib/core';
import { useStore } from '../../lib/core/react';
import type { ReadonlyStore } from '../../lib/core/store';

/**
 * How the bars readout shows the playhead (M12): Bitwig style `bar.beat.sub.percent`, or
 * `bar.beat.tick`. The viewer's choice: it lives under its own key outside the workbench prefix, so a
 * saved project never captures it and nothing here is recorded in history.
 */
export type PositionFormat = 'subdivision' | 'ticks';

export const POSITION_FORMAT_KEY = 'hrifa.position-format.v1';

export function isPositionFormat(value: unknown): value is PositionFormat {
  return value === 'subdivision' || value === 'ticks';
}

const store = createPersistedStore<PositionFormat>({
  key: POSITION_FORMAT_KEY,
  defaultValue: 'subdivision',
  parse: (raw) => (isPositionFormat(raw) ? raw : 'subdivision'),
});

export const positionFormatStore: ReadonlyStore<PositionFormat> = store;

export function writePositionFormat(format: PositionFormat) {
  store.set(format);
}

export function usePositionFormat(): PositionFormat {
  return useStore(store);
}
