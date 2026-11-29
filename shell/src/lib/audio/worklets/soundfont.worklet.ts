/**
 * Real-time SoundFont 2/3/DLS `AudioWorkletProcessor` powered by `spessasynth_core` (`W-114`).
 * Runs `SpessaSynthProcessor` in 128-sample quanta with per-voice microtonal pitch-bend channel
 * allocation, sample-accurate `atTime` scheduling, and live pitch glides.
 */
import { SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core';
import type { SoundfontPatch } from '../soundfontLibrary';

export const SOUNDFONT_PROCESSOR_NAME = 'hrifa-soundfont-processor';

const BLOCK = 128;
const DRUM_CHANNEL = 9;
const BANK_SELECT_MSB = 0;
const BANK_SELECT_LSB = 32;
const BEND_RANGE_CENTS = 200;
const BEND_CENTER = 8192;
const MAX_MELODIC_CHANNELS = 48;

export type SoundfontWorkletMessage =
  | { type: 'load-bank'; fileId: string; buffer: ArrayBuffer }
  | {
      type: 'note-on';
      voiceKey: string;
      patch: SoundfontPatch;
      hz: number;
      velocity: number;
      atTime?: number;
    }
  | { type: 'note-off'; voiceKey: string; atTime?: number }
  | { type: 'glide'; voiceKey: string; hz: number }
  | { type: 'cancel-future'; afterTime: number }
  | { type: 'release-all' };

interface ActiveVoiceRecord {
  channel: number;
  note: number;
  baseMidi: number;
  isDrum: boolean;
}

interface ChannelSlot {
  channel: number;
  inUse: boolean;
  lastUsedSeq: number;
  patchKey: string;
  lastBend: number;
}

interface QueuedEvent {
  atTime: number;
  msg: Extract<SoundfontWorkletMessage, { type: 'note-on' | 'note-off' }>;
}

function patchKeyOf(patch: SoundfontPatch): string {
  return `${patch.isDrum ? 'd' : 'm'}${patch.bankMSB}.${patch.bankLSB}.${patch.program}`;
}

function hzToMidiAndBend(hz: number): { note: number; bend: number; midi: number } {
  const safeHz = Number.isFinite(hz) && hz > 0 ? hz : 261.6255653005986;
  const midi = 69 + 12 * Math.log2(safeHz / 440);
  const note = Math.max(0, Math.min(127, Math.round(midi)));
  const bendCents = Math.max(-BEND_RANGE_CENTS, Math.min(BEND_RANGE_CENTS, (midi - note) * 100));
  const bend = Math.max(
    0,
    Math.min(16383, BEND_CENTER + Math.round((bendCents / BEND_RANGE_CENTS) * BEND_CENTER))
  );
  return { note, bend, midi };
}

class HrifaSoundfontProcessor extends AudioWorkletProcessor {
  private synth: SpessaSynthProcessor;
  private ready = false;
  private loadedBanks = new Set<string>();
  private pendingBanks: Array<{ fileId: string; buffer: ArrayBuffer }> = [];
  private activeVoices = new Map<string, ActiveVoiceRecord>();
  private channelPool: ChannelSlot[] = [];
  private queue: QueuedEvent[] = [];
  private seq = 0;
  private scratchL = new Float32Array(BLOCK);
  private scratchR = new Float32Array(BLOCK);

  constructor() {
    super();
    this.synth = new SpessaSynthProcessor(sampleRate, {
      maxBufferSize: BLOCK,
      effectsEnabled: true,
      eventsEnabled: false,
      initialTime: 0,
    });
    // Pre-populate standard melodic channels (skipping drum channel 9).
    const initialMelodic = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
    for (const ch of initialMelodic) {
      this.channelPool.push({
        channel: ch,
        inUse: false,
        lastUsedSeq: 0,
        patchKey: '',
        lastBend: BEND_CENTER,
      });
    }
    void this.synth.ready.then(() => {
      this.ready = true;
      for (const item of this.pendingBanks) {
        this.installBank(item.fileId, item.buffer);
      }
      this.pendingBanks.length = 0;
    });

    this.port.onmessage = (event: MessageEvent<SoundfontWorkletMessage>) => {
      this.handleMessage(event.data);
    };
  }

  private installBank(fileId: string, buffer: ArrayBuffer): void {
    if (this.loadedBanks.has(fileId)) {
      this.port.postMessage({ type: 'bank-ready', fileId });
      return;
    }
    try {
      const bank = SoundBankLoader.fromArrayBuffer(buffer);
      this.synth.soundBankManager.addSoundBank(bank, fileId);
      this.loadedBanks.add(fileId);
      this.port.postMessage({ type: 'bank-ready', fileId });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.port.postMessage({ type: 'error', fileId, message });
    }
  }

  private allocateMelodicChannel(patchKey: string): ChannelSlot {
    this.seq += 1;
    // 1. Prefer an idle channel already configured with this patch.
    let best: ChannelSlot | undefined;
    for (let i = 0; i < this.channelPool.length; i += 1) {
      const slot = this.channelPool[i];
      if (!slot.inUse && slot.patchKey === patchKey) {
        slot.inUse = true;
        slot.lastUsedSeq = this.seq;
        return slot;
      }
      if (!slot.inUse && (!best || slot.lastUsedSeq < best.lastUsedSeq)) {
        best = slot;
      }
    }
    if (best) {
      best.inUse = true;
      best.lastUsedSeq = this.seq;
      return best;
    }
    // 2. Grow channel pool up to MAX_MELODIC_CHANNELS.
    if (this.channelPool.length < MAX_MELODIC_CHANNELS) {
      const nextCh = 16 + (this.channelPool.length - 15);
      while (this.synth.midiChannels.length <= nextCh) {
        this.synth.createMIDIChannel();
      }
      const created: ChannelSlot = {
        channel: nextCh,
        inUse: true,
        lastUsedSeq: this.seq,
        patchKey: '',
        lastBend: BEND_CENTER,
      };
      this.channelPool.push(created);
      return created;
    }
    // 3. Steal the oldest active channel.
    let oldest = this.channelPool[0];
    for (let i = 1; i < this.channelPool.length; i += 1) {
      if (this.channelPool[i].lastUsedSeq < oldest.lastUsedSeq) {
        oldest = this.channelPool[i];
      }
    }
    oldest.lastUsedSeq = this.seq;
    return oldest;
  }

  private applyPatchToChannel(channel: number, patch: SoundfontPatch, slot?: ChannelSlot): void {
    const key = patchKeyOf(patch);
    if (slot && slot.patchKey === key) {
      return;
    }
    this.synth.controllerChange(channel, BANK_SELECT_MSB, patch.bankMSB);
    this.synth.controllerChange(channel, BANK_SELECT_LSB, patch.bankLSB);
    this.synth.programChange(channel, patch.program);
    if (slot) {
      slot.patchKey = key;
    }
  }

  private executeNoteOn(msg: Extract<SoundfontWorkletMessage, { type: 'note-on' }>): void {
    if (!this.ready || this.loadedBanks.size === 0) {
      return;
    }
    // Release any prior voice with the same key.
    if (this.activeVoices.has(msg.voiceKey)) {
      this.executeNoteOff(msg.voiceKey);
    }
    const { note, bend, midi } = hzToMidiAndBend(msg.hz);
    const vel = Math.max(1, Math.min(127, Math.round(msg.velocity * 127)));
    if (msg.patch.isDrum) {
      this.applyPatchToChannel(DRUM_CHANNEL, msg.patch);
      this.synth.noteOn(DRUM_CHANNEL, note, vel);
      this.activeVoices.set(msg.voiceKey, {
        channel: DRUM_CHANNEL,
        note,
        baseMidi: note,
        isDrum: true,
      });
      return;
    }
    const slot = this.allocateMelodicChannel(patchKeyOf(msg.patch));
    this.applyPatchToChannel(slot.channel, msg.patch, slot);
    if (slot.lastBend !== bend) {
      this.synth.pitchWheel(slot.channel, bend);
      slot.lastBend = bend;
    }
    this.synth.noteOn(slot.channel, note, vel);
    this.activeVoices.set(msg.voiceKey, {
      channel: slot.channel,
      note,
      baseMidi: note,
      isDrum: false,
    });
    void midi;
  }

  private executeNoteOff(voiceKey: string): void {
    const active = this.activeVoices.get(voiceKey);
    if (!active) {
      return;
    }
    this.activeVoices.delete(voiceKey);
    this.synth.noteOff(active.channel, active.note);
    if (!active.isDrum) {
      for (let i = 0; i < this.channelPool.length; i += 1) {
        if (this.channelPool[i].channel === active.channel) {
          this.channelPool[i].inUse = false;
          break;
        }
      }
    }
  }

  private executeGlide(voiceKey: string, hz: number): void {
    const active = this.activeVoices.get(voiceKey);
    if (!active || active.isDrum || !Number.isFinite(hz) || hz <= 0) {
      return;
    }
    const targetMidi = 69 + 12 * Math.log2(hz / 440);
    const deltaCents = Math.max(
      -BEND_RANGE_CENTS,
      Math.min(BEND_RANGE_CENTS, (targetMidi - active.baseMidi) * 100)
    );
    const bend = Math.max(
      0,
      Math.min(16383, BEND_CENTER + Math.round((deltaCents / BEND_RANGE_CENTS) * BEND_CENTER))
    );
    this.synth.pitchWheel(active.channel, bend);
    for (let i = 0; i < this.channelPool.length; i += 1) {
      if (this.channelPool[i].channel === active.channel) {
        this.channelPool[i].lastBend = bend;
        break;
      }
    }
  }

  private handleMessage(msg: SoundfontWorkletMessage): void {
    switch (msg.type) {
      case 'load-bank':
        if (this.ready) {
          this.installBank(msg.fileId, msg.buffer);
        } else {
          this.pendingBanks.push({ fileId: msg.fileId, buffer: msg.buffer });
        }
        return;
      case 'note-on':
      case 'note-off': {
        const atTime = msg.atTime;
        if (atTime !== undefined && Number.isFinite(atTime) && atTime > currentTime) {
          this.queue.push({ atTime, msg });
          this.queue.sort((a, b) => a.atTime - b.atTime || (a.msg.type === 'note-off' ? -1 : 1));
        } else if (msg.type === 'note-on') {
          this.executeNoteOn(msg);
        } else {
          this.executeNoteOff(msg.voiceKey);
        }
        return;
      }
      case 'glide':
        this.executeGlide(msg.voiceKey, msg.hz);
        return;
      case 'cancel-future': {
        let write = 0;
        for (let i = 0; i < this.queue.length; i += 1) {
          if (this.queue[i].atTime < msg.afterTime) {
            this.queue[write++] = this.queue[i];
          }
        }
        this.queue.length = write;
        return;
      }
      case 'release-all':
        this.queue.length = 0;
        this.activeVoices.clear();
        for (let i = 0; i < this.channelPool.length; i += 1) {
          this.channelPool[i].inUse = false;
        }
        this.synth.stopAll(false);
    }
  }

  override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) {
      return true;
    }
    const left = out[0];
    const right = out[1] ?? out[0];
    const frames = left.length;

    const blockEndTime = currentTime + frames / sampleRate;
    if (this.queue.length > 0) {
      let consumed = 0;
      while (consumed < this.queue.length && this.queue[consumed].atTime <= blockEndTime) {
        const item = this.queue[consumed++].msg;
        if (item.type === 'note-on') {
          this.executeNoteOn(item);
        } else {
          this.executeNoteOff(item.voiceKey);
        }
      }
      if (consumed > 0) {
        this.queue.splice(0, consumed);
      }
    }

    if (!this.ready || this.loadedBanks.size === 0) {
      left.fill(0);
      if (right !== left) {
        right.fill(0);
      }
      return true;
    }

    if (frames === BLOCK) {
      this.scratchL.fill(0);
      this.scratchR.fill(0);
      this.synth.process(this.scratchL, this.scratchR, 0, BLOCK);
      left.set(this.scratchL);
      if (right !== left) {
        right.set(this.scratchR);
      }
    } else {
      const tmpL = new Float32Array(frames);
      const tmpR = new Float32Array(frames);
      this.synth.process(tmpL, tmpR, 0, frames);
      left.set(tmpL);
      if (right !== left) {
        right.set(tmpR);
      }
    }
    return true;
  }
}

registerProcessor(SOUNDFONT_PROCESSOR_NAME, HrifaSoundfontProcessor);
