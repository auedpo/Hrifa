/**
 * In-memory reactive store for user-loaded Granular Cloud source audio buffers (`W-118`).
 * React-free so `src/lib/audio` compiles under `tsconfig.lib.json`.
 */

export interface GranularBufferEntry {
  readonly id: string;
  readonly name: string;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

const buffers = new Map<string, GranularBufferEntry>();
const listeners = new Set<() => void>();
let cachedList: GranularBufferEntry[] = [];

function notify(): void {
  cachedList = Array.from(buffers.values());
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeGranularBuffers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function listGranularBuffers(): readonly GranularBufferEntry[] {
  return cachedList;
}

export function getGranularBuffer(id: string | undefined): GranularBufferEntry | undefined {
  return id ? buffers.get(id) : undefined;
}

export function registerGranularBuffer(
  id: string,
  name: string,
  left: Float32Array,
  right: Float32Array | undefined,
  sampleRate: number
): GranularBufferEntry {
  const sr = sampleRate > 0 ? sampleRate : 48000;
  const entry: GranularBufferEntry = {
    id,
    name,
    sampleRate: sr,
    durationSec: left.length / sr,
    left,
    right: right && right.length === left.length ? right : left,
  };
  buffers.set(id, entry);
  notify();
  return entry;
}

export function unregisterGranularBuffer(id: string): void {
  if (buffers.delete(id)) {
    notify();
  }
}

/**
 * Decodes a browser `File` / `ArrayBuffer` via `BaseAudioContext.decodeAudioData` and registers
 * it for transfer to `granular.worklet.ts`.
 */
export async function loadGranularAudioFile(
  file: { name: string; arrayBuffer(): Promise<ArrayBuffer> },
  ctx: { decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> }
): Promise<GranularBufferEntry> {
  const raw = await file.arrayBuffer();
  const decoded = await ctx.decodeAudioData(raw.slice(0));
  const left = new Float32Array(decoded.getChannelData(0));
  const right = decoded.numberOfChannels > 1 ? new Float32Array(decoded.getChannelData(1)) : left;
  const id = `gran:${file.name}`;
  return registerGranularBuffer(id, file.name, left, right, decoded.sampleRate);
}
