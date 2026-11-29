/**
 * Continuous Waveguide / Karplus-Strong AudioWorkletProcessor (`W-117`).
 */
import {
  createWaveguideBankState,
  processWaveguideBlock,
  updateWaveguideParams,
  waveguideGlide,
  waveguideNoteOff,
  waveguideNoteOn,
  waveguideStopAll,
  type WaveguidePatchParams,
} from '../dsp/waveguideDsp';

export const WAVEGUIDE_SYNTH_PROCESSOR = 'hrifa-waveguide-synth-processor';

type WaveguideWorkletMessage =
  | { type: 'patch'; params: Partial<WaveguidePatchParams> }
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

interface ScheduledEvent {
  atTime: number;
  kind: 'noteOn' | 'noteOff' | 'glide';
  id: string;
  freqHz: number;
  velocity: number;
  glideSeconds: number;
}

class HrifaWaveguideSynthProcessor extends AudioWorkletProcessor {
  private state = createWaveguideBankState(sampleRate);
  private queue: ScheduledEvent[] = [];

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<WaveguideWorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') {
        return;
      }
      switch (msg.type) {
        case 'patch':
          updateWaveguideParams(this.state, msg.params);
          break;
        case 'noteOn':
          if (msg.atTime !== undefined && msg.atTime > currentTime) {
            this.enqueue({
              atTime: msg.atTime,
              kind: 'noteOn',
              id: msg.id,
              freqHz: msg.freqHz,
              velocity: msg.velocity ?? 0.8,
              glideSeconds: 0,
            });
          } else {
            waveguideNoteOn(this.state, msg.id, msg.freqHz, msg.velocity ?? 0.8);
          }
          break;
        case 'noteOff':
          if (msg.atTime !== undefined && msg.atTime > currentTime) {
            this.enqueue({
              atTime: msg.atTime,
              kind: 'noteOff',
              id: msg.id,
              freqHz: 0,
              velocity: 0,
              glideSeconds: 0,
            });
          } else {
            waveguideNoteOff(this.state, msg.id);
          }
          break;
        case 'trigger': {
          const start =
            msg.atTime !== undefined && msg.atTime > currentTime ? msg.atTime : currentTime;
          const dur = Math.max(0.01, msg.durationSec);
          if (start > currentTime) {
            this.enqueue({
              atTime: start,
              kind: 'noteOn',
              id: msg.id,
              freqHz: msg.freqHz,
              velocity: msg.velocity ?? 0.8,
              glideSeconds: 0,
            });
          } else {
            waveguideNoteOn(this.state, msg.id, msg.freqHz, msg.velocity ?? 0.8);
          }
          this.enqueue({
            atTime: start + dur,
            kind: 'noteOff',
            id: msg.id,
            freqHz: 0,
            velocity: 0,
            glideSeconds: 0,
          });
          break;
        }
        case 'glide':
          if (msg.atTime !== undefined && msg.atTime > currentTime) {
            this.enqueue({
              atTime: msg.atTime,
              kind: 'glide',
              id: msg.id,
              freqHz: msg.targetHz,
              velocity: 0,
              glideSeconds: msg.glideSeconds,
            });
          } else {
            waveguideGlide(this.state, msg.id, msg.targetHz, msg.glideSeconds);
          }
          break;
        case 'stopAll':
          this.queue.length = 0;
          waveguideStopAll(this.state);
          break;
        case 'cancelFuture':
          this.queue = this.queue.filter((e) => e.atTime < msg.afterTime);
          waveguideStopAll(this.state);
          break;
      }
    };
  }

  private enqueue(ev: ScheduledEvent): void {
    this.queue.push(ev);
    if (this.queue.length > 512) {
      this.queue.shift();
    }
  }

  override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) {
      return true;
    }
    const outL = out[0];
    const outR = out[1] ?? out[0];
    const blockEnd = currentTime + outL.length / sampleRate;

    if (this.queue.length > 0) {
      const remaining: ScheduledEvent[] = [];
      for (const ev of this.queue) {
        if (ev.atTime <= blockEnd) {
          if (ev.kind === 'noteOn') {
            waveguideNoteOn(this.state, ev.id, ev.freqHz, ev.velocity);
          } else if (ev.kind === 'noteOff') {
            waveguideNoteOff(this.state, ev.id);
          } else {
            waveguideGlide(this.state, ev.id, ev.freqHz, ev.glideSeconds);
          }
        } else {
          remaining.push(ev);
        }
      }
      this.queue = remaining;
    }

    processWaveguideBlock(this.state, outL, outR);
    return true;
  }
}

registerProcessor(WAVEGUIDE_SYNTH_PROCESSOR, HrifaWaveguideSynthProcessor);
