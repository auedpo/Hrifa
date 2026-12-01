import { useCallback } from 'react';
import { useCompositionSettingsStore } from '../compositionSettings';
import { pulseSeconds } from '../transport';

/**
 * A stable function that returns the transport's seconds per pulse as it is at the moment of the call. A playhead
 * calls it when its clock starts, so a node never subscribes to the tempo: a tempo change redraws no node view.
 */
export function usePulseSecondsNow(): () => number {
  const store = useCompositionSettingsStore();
  return useCallback(() => pulseSeconds(store.get().transport), [store]);
}
