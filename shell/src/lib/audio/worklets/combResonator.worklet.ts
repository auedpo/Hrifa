/**
 * Original Microtonal Tuned Comb / Allpass Resonator AudioWorkletProcessor (`W-116`).
 */
import { createCombResonatorState, processCombResonatorBlock } from '../dsp/combResonatorDsp';

export const COMB_RESONATOR_PROCESSOR = 'hrifa-comb-resonator-processor';

class HrifaCombResonatorProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'freqHz',
        defaultValue: 261.6256,
        minValue: 20,
        maxValue: 4000,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'feedback',
        defaultValue: 0.72,
        minValue: -0.98,
        maxValue: 0.98,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'dampingHz',
        defaultValue: 4800,
        minValue: 200,
        maxValue: 18000,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'allpass',
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mix',
        defaultValue: 0.45,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
    ];
  }

  private state = createCombResonatorState(sampleRate);
  private silent = new Float32Array(128);

  override process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) {
      return true;
    }
    const outL = out[0];
    const outR = out[1] ?? out[0];
    const inp = inputs[0];
    const inL = inp && inp.length > 0 ? inp[0] : this.silent;
    const inR = inp && inp.length > 1 ? inp[1] : inL;

    processCombResonatorBlock(this.state, inL, inR, outL, outR, {
      freqHz: parameters.freqHz[0],
      feedback: parameters.feedback[0],
      dampingHz: parameters.dampingHz[0],
      allpass: parameters.allpass[0],
      mix: parameters.mix[0],
    });
    return true;
  }
}

registerProcessor(COMB_RESONATOR_PROCESSOR, HrifaCombResonatorProcessor);
