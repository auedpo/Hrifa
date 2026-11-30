/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed Airwindows `Distortion` AudioWorkletProcessor (`W-116`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 */
import { createAwDistortionState, processAwDistortionBlock } from '../dsp/distortionDsp';

export const AW_DISTORTION_PROCESSOR = 'hrifa-aw-distortion-processor';

class HrifaAwDistortionProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'input',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mode',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'output',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      { name: 'mix', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' as const },
    ];
  }

  private state = createAwDistortionState(sampleRate);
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

    processAwDistortionBlock(
      this.state,
      inL,
      inR,
      outL,
      outR,
      {
        input: parameters.input[0],
        mode: parameters.mode[0],
        output: parameters.output[0],
        mix: parameters.mix[0],
      },
      true
    );
    return true;
  }
}

registerProcessor(AW_DISTORTION_PROCESSOR, HrifaAwDistortionProcessor);
