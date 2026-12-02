/**
 * Continuous Waveguide / Karplus-Strong AudioWorkletProcessor (`W-117`, `W-150`).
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
import { WorkletVoiceScheduler, type WorkletVoiceMessage } from './workletVoiceScheduler';

export const WAVEGUIDE_SYNTH_PROCESSOR = 'hrifa-waveguide-synth-processor';

type WaveguideWorkletMessage =
  | { type: 'patch'; params: Partial<WaveguidePatchParams> }
  | WorkletVoiceMessage;

class HrifaWaveguideSynthProcessor extends AudioWorkletProcessor {
  private readonly state = createWaveguideBankState(sampleRate);
  private readonly scheduler = new WorkletVoiceScheduler({
    noteOn: (id, freqHz, velocity) => waveguideNoteOn(this.state, id, freqHz, velocity),
    noteOff: (id) => waveguideNoteOff(this.state, id),
    glide: (id, targetHz, glideSeconds) => waveguideGlide(this.state, id, targetHz, glideSeconds),
    stopAll: () => waveguideStopAll(this.state),
    render: (outL, outR) => processWaveguideBlock(this.state, outL, outR),
  });

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<WaveguideWorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') {
        return;
      }
      if (msg.type === 'patch') {
        updateWaveguideParams(this.state, msg.params);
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

registerProcessor(WAVEGUIDE_SYNTH_PROCESSOR, HrifaWaveguideSynthProcessor);
