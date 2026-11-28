/** Where a live voice sits: a member channel index and a 7-bit note number. */
export interface VoiceSlot {
  channel: number;
  note7: number;
  /** Set when this allocation took the slot of an older voice. */
  stolenVoiceId?: string;
}

export interface VoiceSlotOptions {
  /** Member channels 0..channels-1 (default 15). */
  channels?: number;
  /** One voice per channel (MPE). False keeps only (channel, note7) unique. */
  exclusiveChannels?: boolean;
}

interface LiveVoice {
  channel: number;
  note7: number;
  seq: number;
}

/**
 * Maps voice ids to (channel, note7) so no two live voices share a key.
 * At the limit the oldest voice (earliest allocated) is stolen.
 */
export class DynamicVoiceSlotAllocator {
  private readonly channels: number;
  private readonly exclusive: boolean;
  private readonly voices = new Map<string, LiveVoice>();
  private readonly lastUsed: number[];
  private counter = 0;

  constructor({ channels = 15, exclusiveChannels = false }: VoiceSlotOptions = {}) {
    if (!Number.isInteger(channels) || channels < 1) {
      throw new RangeError(`channels must be a positive integer, got ${channels}`);
    }
    this.channels = channels;
    this.exclusive = exclusiveChannels;
    this.lastUsed = new Array<number>(channels).fill(0);
  }

  allocate(voiceId: string, note7: number): VoiceSlot {
    if (!Number.isInteger(note7) || note7 < 0 || note7 > 127) {
      throw new RangeError(`note7 must be an integer 0..127, got ${note7}`);
    }
    const existing = this.voices.get(voiceId);
    if (existing) {
      return { channel: existing.channel, note7: existing.note7 };
    }

    const live = new Array<number>(this.channels).fill(0);
    const blocked = new Array<boolean>(this.channels).fill(false);
    for (const v of this.voices.values()) {
      live[v.channel] += 1;
      if (this.exclusive || v.note7 === note7) {
        blocked[v.channel] = true;
      }
    }

    let best = -1;
    for (let ch = 0; ch < this.channels; ch += 1) {
      if (blocked[ch]) {
        continue;
      }
      if (
        best < 0 ||
        live[ch] < live[best] ||
        (live[ch] === live[best] && this.lastUsed[ch] < this.lastUsed[best])
      ) {
        best = ch;
      }
    }

    let stolenVoiceId: string | undefined;
    if (best < 0) {
      let oldest: [string, LiveVoice] | undefined;
      for (const entry of this.voices) {
        if (!this.exclusive && entry[1].note7 !== note7) {
          continue;
        }
        if (!oldest || entry[1].seq < oldest[1].seq) {
          oldest = entry;
        }
      }
      if (!oldest) {
        throw new Error('VoiceSlotAllocator: no candidate voice to steal');
      }
      stolenVoiceId = oldest[0];
      best = oldest[1].channel;
      this.voices.delete(stolenVoiceId);
    }

    this.counter += 1;
    this.lastUsed[best] = this.counter;
    this.voices.set(voiceId, { channel: best, note7, seq: this.counter });
    return stolenVoiceId === undefined
      ? { channel: best, note7 }
      : { channel: best, note7, stolenVoiceId };
  }

  release(voiceId: string): void {
    this.voices.delete(voiceId);
  }

  slotOf(voiceId: string): VoiceSlot | undefined {
    const v = this.voices.get(voiceId);
    return v ? { channel: v.channel, note7: v.note7 } : undefined;
  }
}
