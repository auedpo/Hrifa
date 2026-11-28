import { createContext, useContext, type ReactNode } from 'react';
import type { SecondsPlaybackEngine } from '../lib/audio/playbackTypes';

const SecondsPlaybackContext = createContext<SecondsPlaybackEngine | null>(null);

export function SecondsPlaybackProvider({
  engine,
  children,
}: {
  engine: SecondsPlaybackEngine;
  children: ReactNode;
}) {
  return (
    <SecondsPlaybackContext.Provider value={engine}>{children}</SecondsPlaybackContext.Provider>
  );
}

export function useSecondsPlaybackEngine(): SecondsPlaybackEngine {
  const engine = useContext(SecondsPlaybackContext);
  if (!engine) {
    throw new Error('useSecondsPlaybackEngine must be used inside SecondsPlaybackProvider.');
  }
  return engine;
}
