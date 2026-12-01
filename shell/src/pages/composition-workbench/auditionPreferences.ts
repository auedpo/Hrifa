import { useCallback } from 'react';
import { createPersistedStore } from '../../lib/core';
import { useStore, useStoreSelector } from '../../lib/core/react';
import type { ReadonlyStore } from '../../lib/core/store';
import { defaultAuditionSettings, type AuditionSettings } from './dataBlocks/registry';
import { useGatedStore } from './PanelParkGate';

/**
 * The listener's audition settings (R3, W-64): Play mode, Base octave, Offset and Loop. They are the
 * viewer's, never the data-block's: they live under a key outside the workbench prefix (like the
 * note editor's and New data-block's), so a saved project never captures them and nothing here
 * is recorded in history or written to a data-block. `lengthMismatch` (R4) is not a viewer setting
 * yet and stays at its default.
 */
export const AUDITION_PREFERENCES_KEY = 'hrifa.audition-settings.v1';

export const MIN_BASE_OCTAVE = -1;
export const MAX_BASE_OCTAVE = 9;
export const MAX_OFFSET = 999;

function wholeNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

function sanitizeAuditionSettings(raw: unknown): AuditionSettings {
  if (typeof raw !== 'object' || raw === null) {
    return defaultAuditionSettings;
  }
  const parsed = raw as Record<string, unknown>;
  return {
    ...defaultAuditionSettings,
    mode: parsed.mode === 'together' ? 'together' : 'sequence',
    baseOctave: wholeNumber(
      parsed.baseOctave,
      MIN_BASE_OCTAVE,
      MAX_BASE_OCTAVE,
      defaultAuditionSettings.baseOctave
    ),
    offset: wholeNumber(parsed.offset, -MAX_OFFSET, MAX_OFFSET, defaultAuditionSettings.offset),
    loop: parsed.loop !== false,
  };
}

const auditionStore = createPersistedStore<AuditionSettings>({
  key: AUDITION_PREFERENCES_KEY,
  defaultValue: defaultAuditionSettings,
  parse: sanitizeAuditionSettings,
});

/** The audition settings store, read-only (a derived store reads it synchronously). */
export const auditionSettingsStore: ReadonlyStore<AuditionSettings> = auditionStore;

export function readAuditionSettings(): AuditionSettings {
  return auditionStore.get();
}

export function writeAuditionSettings(patch: Partial<AuditionSettings>) {
  auditionStore.set((prev) => sanitizeAuditionSettings({ ...prev, ...patch }));
}

/** The viewer's audition settings, shared live by every desk card. */
export function useAuditionSettings() {
  const value = useStore(useGatedStore(auditionStore));
  const update = useCallback(
    (patch: Partial<AuditionSettings>) => writeAuditionSettings(patch),
    []
  );
  return [value, update] as const;
}

/** One slice of the audition settings, read through the park gate (a parked panel is not redrawn). */
export function useAuditionSettingsSelector<S>(selector: (settings: AuditionSettings) => S): S {
  return useStoreSelector(useGatedStore(auditionStore), selector);
}
