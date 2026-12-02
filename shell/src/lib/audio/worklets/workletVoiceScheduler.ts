export type WorkletVoiceMessage =
  | { type: 'noteOn'; id: string; freqHz: number; velocity?: number; atTime?: number }
  | { type: 'noteOff'; id: string; atTime?: number }
  | {
      type: 'trigger';
      id: string;
      freqHz: number;
      durationSec: number;
      velocity?: number;
      atTime?: number;
    }
  | { type: 'glide'; id: string; targetHz: number; glideSeconds: number; atTime?: number }
  | { type: 'stopAll' }
  | { type: 'cancelFuture'; afterTime: number };

export type ScheduledVoiceEventKind = 'noteOn' | 'noteOff' | 'glide';

export interface ScheduledVoiceEvent {
  atTime: number;
  kind: ScheduledVoiceEventKind;
  id: string;
  freqHz: number;
  velocity: number;
  glideSeconds: number;
}

export interface WorkletVoiceCallbacks {
  noteOn: (id: string, freqHz: number, velocity: number) => void;
  noteOff: (id: string) => void;
  glide: (id: string, targetHz: number, glideSeconds: number) => void;
  stopAll: () => void;
  render: (outL: Float32Array, outR: Float32Array) => void;
}

export interface WorkletVoiceSchedulerOptions {
  capacity?: number;
  minTriggerDurationSec?: number;
}

const DEFAULT_CAPACITY = 512;
const DEFAULT_MIN_TRIGGER_DURATION_SEC = 0.01;
const DEFAULT_VELOCITY = 0.8;

function copySlot(dst: ScheduledVoiceEvent, src: ScheduledVoiceEvent): void {
  dst.atTime = src.atTime;
  dst.kind = src.kind;
  dst.id = src.id;
  dst.freqHz = src.freqHz;
  dst.velocity = src.velocity;
  dst.glideSeconds = src.glideSeconds;
}

function writeSlot(
  dst: ScheduledVoiceEvent,
  atTime: number,
  kind: ScheduledVoiceEventKind,
  id: string,
  freqHz: number,
  velocity: number,
  glideSeconds: number
): void {
  dst.atTime = atTime;
  dst.kind = kind;
  dst.id = id;
  dst.freqHz = freqHz;
  dst.velocity = velocity;
  dst.glideSeconds = glideSeconds;
}

export class WorkletVoiceScheduler {
  readonly backingQueue: readonly ScheduledVoiceEvent[];

  private readonly callbacks: WorkletVoiceCallbacks;
  private readonly capacity: number;
  private readonly minTriggerDurationSec: number;
  private readonly queue: ScheduledVoiceEvent[];
  private count = 0;

  constructor(callbacks: WorkletVoiceCallbacks, options: WorkletVoiceSchedulerOptions = {}) {
    this.callbacks = callbacks;
    this.capacity = Math.max(1, Math.floor(options.capacity ?? DEFAULT_CAPACITY));
    this.minTriggerDurationSec = Math.max(
      0,
      options.minTriggerDurationSec ?? DEFAULT_MIN_TRIGGER_DURATION_SEC
    );
    this.queue = new Array<ScheduledVoiceEvent>(this.capacity);
    for (let i = 0; i < this.capacity; i += 1) {
      this.queue[i] = {
        atTime: 0,
        kind: 'noteOff',
        id: '',
        freqHz: 0,
        velocity: 0,
        glideSeconds: 0,
      };
    }
    this.backingQueue = this.queue;
  }

  get queuedCount(): number {
    return this.count;
  }

  handleMessage(msg: WorkletVoiceMessage, currentTime: number): void {
    switch (msg.type) {
      case 'noteOn': {
        const velocity = msg.velocity ?? DEFAULT_VELOCITY;
        if (msg.atTime !== undefined && msg.atTime > currentTime) {
          this.enqueue(msg.atTime, 'noteOn', msg.id, msg.freqHz, velocity, 0);
        } else {
          this.callbacks.noteOn(msg.id, msg.freqHz, velocity);
        }
        break;
      }
      case 'noteOff':
        if (msg.atTime !== undefined && msg.atTime > currentTime) {
          this.enqueue(msg.atTime, 'noteOff', msg.id, 0, 0, 0);
        } else {
          this.callbacks.noteOff(msg.id);
        }
        break;
      case 'trigger': {
        const velocity = msg.velocity ?? DEFAULT_VELOCITY;
        const start =
          msg.atTime !== undefined && msg.atTime > currentTime ? msg.atTime : currentTime;
        const dur = Number.isFinite(msg.durationSec)
          ? Math.max(this.minTriggerDurationSec, msg.durationSec)
          : this.minTriggerDurationSec;
        if (start > currentTime) {
          this.enqueue(start, 'noteOn', msg.id, msg.freqHz, velocity, 0);
        } else {
          this.callbacks.noteOn(msg.id, msg.freqHz, velocity);
        }
        this.enqueue(start + dur, 'noteOff', msg.id, 0, 0, 0);
        break;
      }
      case 'glide':
        if (msg.atTime !== undefined && msg.atTime > currentTime) {
          this.enqueue(msg.atTime, 'glide', msg.id, msg.targetHz, 0, msg.glideSeconds);
        } else {
          this.callbacks.glide(msg.id, msg.targetHz, msg.glideSeconds);
        }
        break;
      case 'stopAll':
        this.count = 0;
        this.callbacks.stopAll();
        break;
      case 'cancelFuture': {
        let writeIdx = 0;
        for (let readIdx = 0; readIdx < this.count; readIdx += 1) {
          const src = this.queue[readIdx];
          if (!src) {
            continue;
          }
          if (src.atTime < msg.afterTime) {
            if (writeIdx !== readIdx) {
              const dst = this.queue[writeIdx];
              if (dst) {
                copySlot(dst, src);
              }
            }
            writeIdx += 1;
          }
        }
        this.count = writeIdx;
        break;
      }
    }
  }

  processBlock(
    currentTime: number,
    sampleRate: number,
    outL: Float32Array,
    outR: Float32Array
  ): void {
    const frames = Math.min(outL.length, outR.length);
    if (frames <= 0) {
      return;
    }

    if (this.count === 0) {
      this.callbacks.render(outL, outR);
      return;
    }

    const first = this.queue[0];
    if (!first || Math.round((first.atTime - currentTime) * sampleRate) >= frames) {
      this.callbacks.render(outL, outR);
      return;
    }

    let cursor = 0;
    let consumed = 0;

    while (consumed < this.count) {
      const ev = this.queue[consumed];
      if (!ev) {
        break;
      }
      const rawOffset = Math.round((ev.atTime - currentTime) * sampleRate);
      if (rawOffset >= frames) {
        break;
      }
      const offset = rawOffset < 0 ? 0 : rawOffset;
      if (offset > cursor) {
        this.callbacks.render(outL.subarray(cursor, offset), outR.subarray(cursor, offset));
        cursor = offset;
      }
      this.dispatchSlot(ev);
      consumed += 1;
    }

    if (cursor < frames) {
      this.callbacks.render(outL.subarray(cursor, frames), outR.subarray(cursor, frames));
    }

    if (consumed > 0) {
      const remaining = this.count - consumed;
      for (let i = 0; i < remaining; i += 1) {
        const dst = this.queue[i];
        const src = this.queue[i + consumed];
        if (dst && src) {
          copySlot(dst, src);
        }
      }
      this.count = remaining;
    }
  }

  private enqueue(
    atTime: number,
    kind: ScheduledVoiceEventKind,
    id: string,
    freqHz: number,
    velocity: number,
    glideSeconds: number
  ): void {
    if (this.count >= this.capacity) {
      for (let i = 1; i < this.count; i += 1) {
        const dst = this.queue[i - 1];
        const src = this.queue[i];
        if (dst && src) {
          copySlot(dst, src);
        }
      }
      this.count -= 1;
    }

    let insertIdx = this.count;
    while (insertIdx > 0) {
      const prev = this.queue[insertIdx - 1];
      if (!prev || prev.atTime <= atTime) {
        break;
      }
      const dst = this.queue[insertIdx];
      if (dst) {
        copySlot(dst, prev);
      }
      insertIdx -= 1;
    }

    const target = this.queue[insertIdx];
    if (target) {
      writeSlot(target, atTime, kind, id, freqHz, velocity, glideSeconds);
      this.count += 1;
    }
  }

  private dispatchSlot(ev: ScheduledVoiceEvent): void {
    switch (ev.kind) {
      case 'noteOn':
        this.callbacks.noteOn(ev.id, ev.freqHz, ev.velocity);
        break;
      case 'noteOff':
        this.callbacks.noteOff(ev.id);
        break;
      case 'glide':
        this.callbacks.glide(ev.id, ev.freqHz, ev.glideSeconds);
        break;
    }
  }
}
