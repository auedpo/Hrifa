import { useSyncExternalStore } from 'react';
import { createStore } from '../../../lib/core';

/**
 * Live gain preview per bus id (dB, null = -inf). Properties writes it while a Gain drag is in
 * progress and clears it on release or cancel; the mixer strip and the Arranger gain pill read it
 * to show the dragged value before the commit. An absent key means "no preview".
 */
const previews = createStore<Readonly<Record<string, number | null>>>({});

export function setGainPreview(busId: string, gainDb: number | null): void {
  previews.set((prev) =>
    prev[busId] === gainDb && busId in prev ? prev : { ...prev, [busId]: gainDb }
  );
}

export function clearGainPreview(busId: string): void {
  previews.set((prev) => {
    if (!(busId in prev)) {
      return prev;
    }
    const { [busId]: _removed, ...rest } = prev;
    return rest;
  });
}

/** The previewed gain for one bus, or `undefined` when nothing is being previewed. */
export function useGainPreview(busId: string): number | null | undefined {
  return useSyncExternalStore(
    previews.subscribeReact,
    () => previews.get()[busId],
    () => undefined
  );
}
