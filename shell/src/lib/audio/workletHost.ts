/**
 * Context-scoped AudioWorklet module registration and node construction (`W-114`).
 * Deduplicates `audioWorklet.addModule(url)` per `BaseAudioContext` (both live `AudioContext` and
 * `OfflineAudioContext`), respects Vite `?worker&url` asset URLs under `base: '/Hrifa/'`, and routes
 * `processorerror` events to caller-supplied telemetry callbacks.
 */

export interface WorkletPortLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

export interface WorkletNodeLike {
  readonly port: WorkletPortLike;
  readonly parameters?: ReadonlyMap<string, AudioParam>;
  onprocessorerror: ((event: Event) => void) | null;
  connect(destination: unknown, output?: number, input?: number): unknown;
  disconnect(): void;
}

export interface WorkletHostDeps {
  addModule?: (ctx: BaseAudioContext, url: string) => Promise<void>;
  createNode?: (
    ctx: BaseAudioContext,
    processorName: string,
    options?: AudioWorkletNodeOptions
  ) => WorkletNodeLike;
}

const registeredModules = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();

/** Returns true when `ctx` supports standard Web Audio `AudioWorklet`. */
export function supportsAudioWorklet(ctx: BaseAudioContext | null | undefined): boolean {
  if (!ctx) {
    return false;
  }
  return (
    typeof globalThis.AudioWorkletNode === 'function' &&
    typeof ctx.audioWorklet?.addModule === 'function'
  );
}

/**
 * Extracts the underlying native `BaseAudioContext` from a Tone.js module or wrapper context,
 * returning `null` if unavailable (e.g., minimal unit-test mocks).
 */
export function resolveRawAudioContext(tone: unknown): BaseAudioContext | null {
  if (!tone || typeof tone !== 'object') {
    return null;
  }
  const getContext = (tone as { getContext?: () => unknown }).getContext;
  if (typeof getContext !== 'function') {
    return null;
  }
  const ctx = getContext() as { rawContext?: unknown } | null | undefined;
  const raw = (ctx?.rawContext ?? ctx) as BaseAudioContext | null | undefined;
  if (raw && typeof raw === 'object' && typeof raw.sampleRate === 'number') {
    return raw;
  }
  return null;
}

/**
 * Registers an `AudioWorklet` module once per `BaseAudioContext`.
 * Concurrent callers share the same promise; a failed load is evicted so retries can succeed.
 */
export function ensureWorkletModule(
  ctx: BaseAudioContext,
  moduleKey: string,
  moduleUrl: string,
  deps?: WorkletHostDeps
): Promise<void> {
  let byKey = registeredModules.get(ctx);
  if (!byKey) {
    byKey = new Map<string, Promise<void>>();
    registeredModules.set(ctx, byKey);
  }
  const existing = byKey.get(moduleKey);
  if (existing) {
    return existing;
  }
  const loader =
    deps?.addModule ??
    (async (targetCtx: BaseAudioContext, url: string) => {
      if (!targetCtx.audioWorklet || typeof targetCtx.audioWorklet.addModule !== 'function') {
        throw new Error('AudioWorklet is not supported on this AudioContext.');
      }
      await targetCtx.audioWorklet.addModule(url);
    });

  const pending = loader(ctx, moduleUrl).catch((error) => {
    byKey?.delete(moduleKey);
    throw error;
  });
  byKey.set(moduleKey, pending);
  return pending;
}

/**
 * Creates an `AudioWorkletNode` on `ctx` and wires `onprocessorerror` so audio-thread faults
 * surface in session telemetry instead of failing silently.
 */
export function createWorkletNode(
  ctx: BaseAudioContext,
  processorName: string,
  options?: AudioWorkletNodeOptions,
  onProcessorError?: (message: string, detail?: string) => void,
  deps?: WorkletHostDeps
): WorkletNodeLike {
  const node: WorkletNodeLike = deps?.createNode
    ? deps.createNode(ctx, processorName, options)
    : (new globalThis.AudioWorkletNode(ctx, processorName, options) as unknown as WorkletNodeLike);

  if (onProcessorError) {
    node.onprocessorerror = (event: Event) => {
      const errEvent = event as Event & { message?: string };
      onProcessorError(
        `AudioWorklet processor error (${processorName})`,
        errEvent.message ?? 'The audio worklet processor threw an unhandled exception.'
      );
    };
  }
  return node;
}

/** Connects a native `AudioNode` / `WorkletNodeLike` to a Tone.js node or native `AudioNode`. */
export function connectWorkletToDestination(
  node: WorkletNodeLike,
  destination: unknown,
  tone?: unknown
): void {
  const toneConnect = (tone as { connect?: (from: unknown, to: unknown) => void } | undefined)
    ?.connect;
  if (typeof toneConnect === 'function') {
    try {
      toneConnect(node, destination);
      return;
    } catch {
      // Fall through to native AudioNode extraction if Tone.connect rejects a mock node.
    }
  }
  const destObj = destination as { input?: unknown; _gainNode?: unknown } | null | undefined;
  const rawDest = destObj?.input ?? destObj?._gainNode ?? destination;
  node.connect(rawDest);
}

/** Clears cached module registrations for a context (intended for tests). */
export function resetWorkletRegistrations(ctx: BaseAudioContext): void {
  registeredModules.delete(ctx);
}
