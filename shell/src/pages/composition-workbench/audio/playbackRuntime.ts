import { createContext, useContext } from 'react';
import type { RollingScheduler } from './rollingScheduler';
import type { MusicalPerformancePlan } from './types';

/**
 * Per-provider playback runtime state replacing module-level singletons (`W-113`), isolating
 * pending start requests, the active `RollingScheduler`, and `livePlan` per mounted `AudioEngineProvider`.
 */
export class PlaybackRuntime {
  private startingRequests = new Map<string, number>();
  private startingListeners = new Set<() => void>();
  private requestCounter = 0;
  activeScheduler: RollingScheduler | null = null;
  livePlan: MusicalPerformancePlan | null = null;

  subscribeStarting = (listener: () => void): (() => void) => {
    this.startingListeners.add(listener);
    return () => {
      this.startingListeners.delete(listener);
    };
  };

  hasStarting(sceneId: string | null): boolean {
    return sceneId !== null && this.startingRequests.has(sceneId);
  }

  /** Any start still loading (the header Stop then cancels it instead of going to bar 1). */
  hasAnyStarting(): boolean {
    return this.startingRequests.size > 0;
  }

  beginRequest(sceneId: string): number {
    this.requestCounter += 1;
    const request = this.requestCounter;
    this.startingRequests.set(sceneId, request);
    this.notifyStarting();
    return request;
  }

  isCurrentRequest(sceneId: string, request: number): boolean {
    return this.startingRequests.get(sceneId) === request;
  }

  settleRequest(sceneId: string, request: number): void {
    if (this.startingRequests.get(sceneId) === request) {
      this.startingRequests.delete(sceneId);
      this.notifyStarting();
    }
  }

  clearRequest(sceneId: string): void {
    if (this.startingRequests.delete(sceneId)) {
      this.notifyStarting();
    }
  }

  /**
   * Cancels every pending start (the header Stop, beside `engine.stopAll()`): a start that resolves
   * later no longer finds its request and stops itself, so nothing sounds.
   */
  clearAllRequests(): void {
    if (this.startingRequests.size > 0) {
      this.startingRequests.clear();
      this.notifyStarting();
    }
  }

  replaceScheduler(next: RollingScheduler | null): void {
    this.activeScheduler?.dispose();
    this.activeScheduler = next;
  }

  stopActiveScheduler(): void {
    this.activeScheduler?.stop();
  }

  dispose(): void {
    this.activeScheduler?.dispose();
    this.activeScheduler = null;
    this.livePlan = null;
    this.clearAllRequests();
  }

  private notifyStarting(): void {
    this.startingListeners.forEach((listener) => listener());
  }
}

export const PlaybackRuntimeContext = createContext<PlaybackRuntime | null>(null);

export function createPlaybackRuntime(): PlaybackRuntime {
  return new PlaybackRuntime();
}

const fallbackRuntimesByEngine = new WeakMap<object, PlaybackRuntime>();

/**
 * Returns the nearest `AudioEngineProvider`'s `PlaybackRuntime`, or an isolated runtime keyed by
 * `engine` when test harnesses mock only `useAudioEngine` without mounting `AudioEngineProvider`.
 */
export function usePlaybackRuntimeFor(engine: object): PlaybackRuntime {
  const ctxRuntime = useContext(PlaybackRuntimeContext);
  if (ctxRuntime) {
    return ctxRuntime;
  }
  let runtime = fallbackRuntimesByEngine.get(engine);
  if (!runtime) {
    runtime = new PlaybackRuntime();
    fallbackRuntimesByEngine.set(engine, runtime);
  }
  return runtime;
}
