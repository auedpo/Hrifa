/**
 * Real-Time Polyphonic Granular Cloud Synth AudioWorkletProcessor (`W-118`, `W-150`).
 */
import {
  createGranularSynthState,
  granularGlide,
  granularNoteOff,
  granularNoteOn,
  granularStopAll,
  processGranularSynthBlock,
  setGranularSynthBuffer,
  updateGranularSynthParams,
  type GranularSynthParams,
} from '../dsp/granularDsp';
import { WorkletVoiceScheduler, type WorkletVoiceMessage } from './workletVoiceScheduler';

export const GRANULAR_SYNTH_PROCESSOR = 'hrifa-granular-synth-processor';

type GranularWorkletMessage =
  | { type: 'patch'; params: Partial<GranularSynthParams> }
  | { type: 'buffer'; left: Float32Array; right?: Float32Array; sampleRate: number }
  | WorkletVoiceMessage;

class HrifaGranularSynthProcessor extends AudioWorkletProcessor {
  private readonly state = createGranularSynthState(sampleRate);
  private readonly scheduler = new WorkletVoiceScheduler(
    {
      noteOn: (id, freqHz, velocity) => granularNoteOn(this.state, id, freqHz, velocity),
      noteOff: (id) => granularNoteOff(this.state, id),
      glide: (id, targetHz, glideSeconds) => granularGlide(this.state, id, targetHz, glideSeconds),
      stopAll: () => granularStopAll(this.state),
      render: (outL, outR) => processGranularSynthBlock(this.state, outL, outR),
    },
    { minTriggerDurationSec: 0.02 }
  );

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<GranularWorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') {
        return;
      }
      if (msg.type === 'patch') {
        updateGranularSynthParams(this.state, msg.params);
        return;
      }
      if (msg.type === 'buffer') {
        if (msg.left instanceof Float32Array) {
          setGranularSynthBuffer(this.state, msg.left, msg.right, msg.sampleRate);
        }
        return;
      }
      this.scheduler.handleMessage(msg, currentTime);
    };
  }

  override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) {
      return true;
    }
    this.scheduler.processBlock(currentTime, sampleRate, out[0], out[1] ?? out[0]);
    return true;
  }
}

registerProcessor(GRANULAR_SYNTH_PROCESSOR, HrifaGranularSynthProcessor);
