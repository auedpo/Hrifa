/**
 * JI Modal Resonator Bank AudioWorkletProcessor (`W-117`, `W-150`).
 */
import {
  createModalBankState,
  modalGlide,
  modalNoteOff,
  modalNoteOn,
  modalStopAll,
  processModalBlock,
  updateModalParams,
  type ModalPatchParams,
} from '../dsp/modalDsp';
import { WorkletVoiceScheduler, type WorkletVoiceMessage } from './workletVoiceScheduler';

export const MODAL_SYNTH_PROCESSOR = 'hrifa-modal-synth-processor';

type ModalWorkletMessage =
  | { type: 'patch'; params: Partial<ModalPatchParams> }
  | WorkletVoiceMessage;

class HrifaModalSynthProcessor extends AudioWorkletProcessor {
  private readonly state = createModalBankState(sampleRate);
  private readonly scheduler = new WorkletVoiceScheduler({
    noteOn: (id, freqHz, velocity) => modalNoteOn(this.state, id, freqHz, velocity),
    noteOff: (id) => modalNoteOff(this.state, id),
    glide: (id, targetHz, glideSeconds) => modalGlide(this.state, id, targetHz, glideSeconds),
    stopAll: () => modalStopAll(this.state),
    render: (outL, outR) => processModalBlock(this.state, outL, outR),
  });

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<ModalWorkletMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') {
        return;
      }
      if (msg.type === 'patch') {
        updateModalParams(this.state, msg.params);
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

registerProcessor(MODAL_SYNTH_PROCESSOR, HrifaModalSynthProcessor);
