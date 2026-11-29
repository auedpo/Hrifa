export const DISPATCH_LEAD_SECONDS = 0.03;
const MAX_MONO_POOL_PER_KEY = 8;

export interface MonoSynthLike {
  triggerAttack(frequency: number, time?: number, velocity?: number): unknown;
  triggerRelease(time?: number): unknown;
  frequency?: { rampTo?: (frequency: number, rampTime?: number) => unknown; value?: number };
  connect(destination: unknown): unknown;
  dispose(): void;
}

export interface VoiceHandle {
  triggerAttackRelease(
    frequency: number,
    durationSeconds: number,
    time: number,
    velocity: number
  ): void;
  releaseAll(time?: number): void;
  releaseNote?(frequency: number, time?: number): void;
  cancelFuture?(now: number): void;
  dispose(): void;
}

/**
 * Cancels scheduled WebAudio envelope automation on active Tone `PolySynth` voices so future
 * attacks queued inside the short hardware dispatch window cannot sound after Stop or Seek.
 */
export function cancelPolySynthActiveEnvelopes(poly: unknown, now: number): void {
  if (!poly || typeof poly !== 'object') {
    return;
  }
  try {
    const active = (
      poly as {
        _activeVoices?: ReadonlyArray<{
          voice?: { envelope?: { cancel?: (time: number) => void } };
        }>;
      }
    )._activeVoices;
    if (!Array.isArray(active)) {
      return;
    }
    const cancelAt = Number.isFinite(now) ? Math.max(0, now) : 0;
    for (const entry of active) {
      entry?.voice?.envelope?.cancel?.(cancelAt);
    }
  } catch {
    // Ignore internal Tone shape variations on test mocks or future versions.
  }
}

interface PendingScheduledNote {
  key: string;
  busId: string;
  hz: number;
  voice: VoiceHandle;
  dispatched: boolean;
  canceled: boolean;
  attackTimer?: ReturnType<typeof globalThis.setTimeout>;
  cleanupTimer?: ReturnType<typeof globalThis.setTimeout>;
  onCancelDispatched?: () => void;
}

export interface ScheduleNoteOptions {
  busId: string;
  noteId?: string;
  hz: number;
  audioTime: number;
  durationSeconds: number;
  now: number;
  voice: VoiceHandle;
  dispatch: () => void;
  onCancelDispatched?: () => void;
}

/**
 * Defers WebAudio scheduling of lookahead notes until `audioTime - DISPATCH_LEAD_SECONDS` so
 * Stop, Seek, and single-note deletes cancel future notes cleanly with zero ghost attacks and zero
 * collateral voice kills on surviving notes.
 */
export class ScheduledVoiceQueue {
  private entries = new Map<string, PendingScheduledNote>();

  get size(): number {
    return this.entries.size;
  }

  schedule(opts: ScheduleNoteOptions): void {
    const {
      busId,
      noteId,
      hz,
      audioTime,
      durationSeconds,
      now,
      voice,
      dispatch,
      onCancelDispatched,
    } = opts;
    if (noteId === undefined) {
      dispatch();
      return;
    }

    const key = `${busId}\0${noteId}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.clearTimers(existing);
      existing.canceled = true;
      this.entries.delete(key);
    }

    const entry: PendingScheduledNote = {
      key,
      busId,
      hz,
      voice,
      dispatched: false,
      canceled: false,
      onCancelDispatched,
    };
    this.entries.set(key, entry);

    const scheduleCleanup = (currentNow: number) => {
      const endMs = Math.max(10, (audioTime + durationSeconds - currentNow + 0.05) * 1000);
      entry.cleanupTimer = globalThis.setTimeout(() => {
        if (this.entries.get(key) === entry) {
          this.entries.delete(key);
        }
      }, endMs);
    };

    const delaySeconds = audioTime - now - DISPATCH_LEAD_SECONDS;
    if (delaySeconds > 0.002) {
      entry.attackTimer = globalThis.setTimeout(() => {
        entry.attackTimer = undefined;
        if (entry.canceled || this.entries.get(key) !== entry) {
          return;
        }
        entry.dispatched = true;
        dispatch();
        scheduleCleanup(Math.max(now, audioTime - DISPATCH_LEAD_SECONDS));
      }, delaySeconds * 1000);
      return;
    }

    entry.dispatched = true;
    dispatch();
    scheduleCleanup(now);
  }

  cancelNote(busId: string, noteId: string, now: number): boolean {
    const key = `${busId}\0${noteId}`;
    const entry = this.entries.get(key);
    if (!entry) {
      return false;
    }
    this.clearEntry(entry, now);
    return true;
  }

  cancelBus(busId: string, now: number): void {
    for (const entry of Array.from(this.entries.values())) {
      if (entry.busId === busId) {
        this.clearEntry(entry, now);
      }
    }
  }

  cancelAll(now: number): void {
    for (const entry of Array.from(this.entries.values())) {
      this.clearEntry(entry, now);
    }
  }

  private clearTimers(entry: PendingScheduledNote): void {
    if (entry.attackTimer !== undefined) {
      globalThis.clearTimeout(entry.attackTimer);
      entry.attackTimer = undefined;
    }
    if (entry.cleanupTimer !== undefined) {
      globalThis.clearTimeout(entry.cleanupTimer);
      entry.cleanupTimer = undefined;
    }
  }

  private clearEntry(entry: PendingScheduledNote, now: number): void {
    this.clearTimers(entry);
    entry.canceled = true;
    this.entries.delete(entry.key);
    if (entry.dispatched) {
      if (entry.onCancelDispatched) {
        entry.onCancelDispatched();
      } else {
        entry.voice.releaseNote?.(entry.hz, now);
      }
    }
  }
}

/** Per-bus+instrument pool reusing live `MonoSynth` voices instead of recreating on every note. */
export class MonoVoicePool {
  private pools = new Map<string, MonoSynthLike[]>();

  acquire(poolKey: string): MonoSynthLike | undefined {
    const list = this.pools.get(poolKey);
    if (!list || list.length === 0) {
      return undefined;
    }
    const synth = list.pop();
    if (list.length === 0) {
      this.pools.delete(poolKey);
    }
    return synth;
  }

  release(poolKey: string, synth: MonoSynthLike): void {
    let list = this.pools.get(poolKey);
    if (!list) {
      list = [];
      this.pools.set(poolKey, list);
    }
    if (list.length >= MAX_MONO_POOL_PER_KEY) {
      synth.dispose();
      return;
    }
    list.push(synth);
  }

  disposeBus(busId: string): void {
    const prefix = `${busId}\0`;
    for (const [key, list] of Array.from(this.pools.entries())) {
      if (key.startsWith(prefix)) {
        list.forEach((synth) => synth.dispose());
        this.pools.delete(key);
      }
    }
  }

  disposeAll(): void {
    for (const list of this.pools.values()) {
      list.forEach((synth) => synth.dispose());
    }
    this.pools.clear();
  }
}
