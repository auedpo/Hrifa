/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed Airwindows `Galactic` AudioWorkletProcessor (`W-116`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 */
import { createGalacticState, processGalacticBlock } from '../dsp/galacticDsp';

export const GALACTIC_PROCESSOR = 'hrifa-galactic-processor';

class HrifaGalacticProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'replace',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'brightness',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'detune',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'bigness',
        defaultValue: 0.75,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mix',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
    ];
  }

  private state = createGalacticState(sampleRate);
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

    processGalacticBlock(
      this.state,
      inL,
      inR,
      outL,
      outR,
      {
        replace: parameters.replace[0],
        brightness: parameters.brightness[0],
        detune: parameters.detune[0],
        bigness: parameters.bigness[0],
        mix: parameters.mix[0],
      },
      true
    );
    return true;
  }
}

registerProcessor(GALACTIC_PROCESSOR, HrifaGalacticProcessor);
