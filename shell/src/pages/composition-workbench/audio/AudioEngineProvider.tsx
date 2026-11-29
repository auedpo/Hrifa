import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { SecondsPlaybackProvider } from '../../../components/SecondsPlaybackContext';
import { setWorkletInsertFxErrorHandler } from '../../../lib/audio';
import { recordAudioTelemetryEvent } from './audioTelemetryStore';
import {
  createPlaybackRuntime,
  PlaybackRuntimeContext,
  type PlaybackRuntime,
} from './playbackRuntime';
import { ToneAudioEngine } from './ToneAudioEngine';
import type { AudioEngine } from './types';

const AudioEngineContext = createContext<AudioEngine | null>(null);

export function AudioEngineProvider({
  children,
  engine,
}: {
  children: ReactNode;
  engine?: AudioEngine;
}) {
  const ownsEngineRef = useRef(engine === undefined);
  const engineRef = useRef<AudioEngine | null>(null);
  engineRef.current ??= engine ?? new ToneAudioEngine();
  const runtimeRef = useRef<PlaybackRuntime | null>(null);
  runtimeRef.current ??= createPlaybackRuntime();

  useEffect(() => {
    const ownedEngine = engineRef.current;
    const owns = ownsEngineRef.current;
    const runtime = runtimeRef.current;
    setWorkletInsertFxErrorHandler((type, detail) => {
      recordAudioTelemetryEvent('playback-error', `Worklet FX "${type}" failed`, detail);
    });
    return () => {
      setWorkletInsertFxErrorHandler(undefined);
      runtime?.dispose();
      if (owns) {
        ownedEngine?.dispose();
      }
    };
  }, []);

  return (
    <AudioEngineContext.Provider value={engineRef.current}>
      <PlaybackRuntimeContext.Provider value={runtimeRef.current}>
        <SecondsPlaybackProvider engine={engineRef.current}>{children}</SecondsPlaybackProvider>
      </PlaybackRuntimeContext.Provider>
    </AudioEngineContext.Provider>
  );
}

export function useAudioEngine() {
  const engine = useContext(AudioEngineContext);
  if (!engine) {
    throw new Error('useAudioEngine must be used inside AudioEngineProvider.');
  }
  return engine;
}
